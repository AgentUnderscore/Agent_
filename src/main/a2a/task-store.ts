import { TaskState as SdkTaskState } from '@a2a-js/sdk'
import type { ListTasksRequest, ListTasksResponse, Task } from '@a2a-js/sdk'
import { ServerCallContext } from '@a2a-js/sdk/server'
import type { TaskStore } from '@a2a-js/sdk/server'
import type { DatabaseSync } from 'node:sqlite'
import { statusMessage } from './messages'

interface TaskRow {
  task_id: string
  task_json: string
  updated_at: number
}

interface TaskCursor {
  updatedAt: number
  taskId: string
}

const DEFAULT_PAGE_SIZE = 50
const MAX_PAGE_SIZE = 100

function encodeCursor(cursor: TaskCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url')
}

function decodeCursor(token: string): TaskCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as Partial<TaskCursor>
    if (typeof parsed.updatedAt !== 'number' || typeof parsed.taskId !== 'string') return null
    return { updatedAt: parsed.updatedAt, taskId: parsed.taskId }
  } catch {
    return null
  }
}

function taskTimestamp(task: Task): number | null {
  const raw = task.status?.timestamp
  if (!raw) return null
  const parsed = Date.parse(raw)
  return Number.isNaN(parsed) ? null : parsed
}

/**
 * When to use: the A2A server needs one exposure's task history to survive
 * restart, isolated from every other exposure. The instance is bound to one
 * exposure id at construction; SDK Task JSON stays authoritative in `task_json`.
 */
export class A2aTaskStore implements TaskStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly exposureId: string,
    private readonly now: () => number = Date.now
  ) {}

  async save(task: Task): Promise<void> {
    if (!task.id) throw new Error('A2A task id must not be empty')
    const at = this.now()
    this.db
      .prepare(
        `INSERT INTO a2a_tasks
           (exposure_id, task_id, context_id, state, task_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(exposure_id, task_id) DO UPDATE SET
           context_id = excluded.context_id,
           state = excluded.state,
           task_json = excluded.task_json,
           updated_at = excluded.updated_at`
      )
      .run(
        this.exposureId,
        task.id,
        task.contextId ?? '',
        task.status?.state ?? 0,
        JSON.stringify(task),
        at,
        at
      )
  }

  async load(taskId: string): Promise<Task | undefined> {
    const row = this.db
      .prepare('SELECT task_json FROM a2a_tasks WHERE exposure_id = ? AND task_id = ?')
      .get(this.exposureId, taskId) as { task_json: string } | undefined
    return row ? (JSON.parse(row.task_json) as Task) : undefined
  }

  async list(params: ListTasksRequest): Promise<ListTasksResponse> {
    const pageSize = Math.min(Math.max(params.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE)
    const conditions = ['exposure_id = ?']
    const values: Array<string | number> = [this.exposureId]
    if (params.contextId) {
      conditions.push('context_id = ?')
      values.push(params.contextId)
    }
    if (params.status !== undefined && params.status !== 0) {
      conditions.push('state = ?')
      values.push(params.status)
    }
    const rows = this.db
      .prepare(
        `SELECT task_id, task_json, updated_at FROM a2a_tasks
         WHERE ${conditions.join(' AND ')}
         ORDER BY updated_at DESC, task_id ASC`
      )
      .all(...values) as unknown as TaskRow[]

    const after = params.statusTimestampAfter ? Date.parse(params.statusTimestampAfter) : null
    const entries = rows
      .map((row) => ({ row, task: JSON.parse(row.task_json) as Task }))
      .filter((entry) => {
        if (after === null) return true
        if (Number.isNaN(after)) return false
        const timestamp = taskTimestamp(entry.task)
        return timestamp !== null && timestamp > after
      })
    const totalSize = entries.length

    let start = 0
    if (params.pageToken) {
      const cursor = decodeCursor(params.pageToken)
      if (!cursor) {
        start = entries.length
      } else {
        const index = entries.findIndex(
          (entry) =>
            entry.row.updated_at === cursor.updatedAt && entry.row.task_id === cursor.taskId
        )
        start = index === -1 ? entries.length : index + 1
      }
    }
    const page = entries.slice(start, start + pageSize)
    const includeArtifacts = params.includeArtifacts ?? false
    const tasks = page.map((entry) => {
      const copy = structuredClone(entry.task)
      if (!includeArtifacts) copy.artifacts = []
      return copy
    })
    const last = page[page.length - 1]
    const nextPageToken =
      last && start + page.length < entries.length
        ? encodeCursor({ updatedAt: last.row.updated_at, taskId: last.row.task_id })
        : ''
    return { tasks, nextPageToken, pageSize, totalSize }
  }

  /** Every task for this exposure in one state; used to rehydrate suspended tasks. */
  async listByState(state: number): Promise<Task[]> {
    const rows = this.db
      .prepare(
        `SELECT task_json FROM a2a_tasks
         WHERE exposure_id = ? AND state = ?
         ORDER BY updated_at DESC, task_id ASC`
      )
      .all(this.exposureId, state) as unknown as Array<{ task_json: string }>
    return rows.map((row) => JSON.parse(row.task_json) as Task)
  }
}

/** Every exposure id with persisted tasks; used on startup to fail removed exposures. */
export function listTaskExposureIds(db: DatabaseSync): string[] {
  const rows = db.prepare('SELECT DISTINCT exposure_id FROM a2a_tasks').all() as unknown as Array<{
    exposure_id: string
  }>
  return rows.map((row) => row.exposure_id)
}

/**
 * When to use: a runtime must rehydrate suspended tasks without depending on
 * the concrete SQLite store; paginates the SDK store filtered to one state.
 */
export async function listTasksByState(store: TaskStore, state: number): Promise<Task[]> {
  const context = new ServerCallContext()
  const tasks: Task[] = []
  let pageToken = ''
  for (let guard = 0; guard < 100; guard += 1) {
    const page = await store.list(
      {
        tenant: '',
        contextId: '',
        status: state,
        pageSize: 100,
        pageToken,
        statusTimestampAfter: undefined,
        includeArtifacts: true
      },
      context
    )
    tasks.push(...page.tasks)
    if (!page.nextPageToken) break
    pageToken = page.nextPageToken
  }
  return tasks
}

/**
 * When to use: a task must persist as failed with a clear reason and no
 * pending approval/question metadata (stopped, retargeted or unresumable).
 */
export function failedTask(task: Task, reason: string): Task {
  return {
    ...task,
    status: {
      state: SdkTaskState.TASK_STATE_FAILED,
      message: statusMessage({ taskId: task.id, contextId: task.contextId, text: reason }),
      timestamp: new Date().toISOString()
    },
    metadata: { ...(task.metadata ?? {}), a2aPending: null }
  }
}

/**
 * When to use: a configured exposure target disappeared or became unavailable
 * and its suspended A2A tasks must persist as failed with a clear reason.
 */
export async function failTasksInState(
  store: TaskStore,
  state: number,
  reason: string
): Promise<void> {
  const context = new ServerCallContext()
  const tasks = await listTasksByState(store, state)
  for (const task of tasks) {
    await store.save(failedTask(task, reason), context)
  }
}
