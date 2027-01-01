import type { ListTasksRequest, ListTasksResponse, Task } from '@a2a-js/sdk'
import type { TaskStore } from '@a2a-js/sdk/server'

/** One persisted A2A task row with its ordering timestamp. */
export interface A2aTaskListEntry {
  taskId: string
  updatedAt: number
  task: Task
}

/** Raw row shape shared by both adapters when selecting a2a_tasks rows. */
export interface A2aTaskRow {
  task_id: string
  task_json: string
  updated_at: number
}

/** When to use: both adapters parse the authoritative SDK Task JSON column. */
export function parseA2aTaskJson(text: string): Task {
  return JSON.parse(text) as Task
}

/** When to use: both adapters bind the same ordered a2a_tasks insert values. */
export function a2aTaskSaveValues(
  exposureId: string,
  task: Task,
  at: number
): Array<string | number> {
  return [
    exposureId,
    task.id,
    task.contextId ?? '',
    task.status?.state ?? 0,
    JSON.stringify(task),
    at,
    at
  ]
}

/**
 * When to use: both adapters build the exposure/context/state WHERE clause and
 * bind values using their own placeholder syntax.
 */
export function a2aTaskListWhere(
  exposureId: string,
  params: ListTasksRequest,
  placeholder: (index: number) => string
): { conditions: string[]; values: Array<string | number> } {
  const values: Array<string | number> = [exposureId]
  const conditions = [`exposure_id = ${placeholder(1)}`]
  if (params.contextId) {
    values.push(params.contextId)
    conditions.push(`context_id = ${placeholder(values.length)}`)
  }
  if (params.status !== undefined && params.status !== 0) {
    values.push(params.status)
    conditions.push(`state = ${placeholder(values.length)}`)
  }
  return { conditions, values }
}

/** When to use: both adapters map selected a2a_tasks rows to list entries. */
export function a2aTaskEntries(rows: A2aTaskRow[]): A2aTaskListEntry[] {
  return rows.map((row) => ({
    taskId: row.task_id,
    updatedAt: row.updated_at,
    task: parseA2aTaskJson(row.task_json)
  }))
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
    const parsed = JSON.parse(
      Buffer.from(token, 'base64url').toString('utf8')
    ) as Partial<TaskCursor>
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
 * When to use: an A2A task store adapter has already selected and ordered the
 * exposure's rows and needs the shared SDK page/filter/cursor response.
 */
export function a2aTaskListResponse(
  entries: A2aTaskListEntry[],
  params: ListTasksRequest
): ListTasksResponse {
  const pageSize = Math.min(Math.max(params.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE)
  const after = params.statusTimestampAfter ? Date.parse(params.statusTimestampAfter) : null
  const filtered = entries.filter((entry) => {
    if (after === null) return true
    if (Number.isNaN(after)) return false
    const timestamp = taskTimestamp(entry.task)
    return timestamp !== null && timestamp > after
  })
  const totalSize = filtered.length
  let start = 0
  if (params.pageToken) {
    const cursor = decodeCursor(params.pageToken)
    if (!cursor) {
      start = filtered.length
    } else {
      const index = filtered.findIndex(
        (entry) => entry.updatedAt === cursor.updatedAt && entry.taskId === cursor.taskId
      )
      start = index === -1 ? filtered.length : index + 1
    }
  }
  const page = filtered.slice(start, start + pageSize)
  const includeArtifacts = params.includeArtifacts ?? false
  const tasks = page.map((entry) => {
    const copy = structuredClone(entry.task)
    if (!includeArtifacts) copy.artifacts = []
    return copy
  })
  const last = page[page.length - 1]
  const nextPageToken =
    last && start + page.length < filtered.length
      ? encodeCursor({ updatedAt: last.updatedAt, taskId: last.taskId })
      : ''
  return { tasks, nextPageToken, pageSize, totalSize }
}

/**
 * When to use: the headless or desktop A2A runtime needs exposure-scoped task
 * persistence without knowing whether rows live in SQLite or Postgres.
 */
export interface A2aTaskRepository {
  save(exposureId: string, task: Task): Promise<void>
  load(exposureId: string, taskId: string): Promise<Task | undefined>
  list(exposureId: string, params: ListTasksRequest): Promise<ListTasksResponse>
  listByState(exposureId: string, state: number): Promise<Task[]>
  exposureIds(): Promise<string[]>
}

/**
 * When to use: an A2A runtime or recovery pass needs the SDK TaskStore view
 * bound to one exposure over the shared async repository port.
 */
export function exposureTaskStore(repo: A2aTaskRepository, exposureId: string): TaskStore {
  return {
    save: (task) => repo.save(exposureId, task),
    load: (taskId) => repo.load(exposureId, taskId),
    list: (params) => repo.list(exposureId, params)
  }
}
