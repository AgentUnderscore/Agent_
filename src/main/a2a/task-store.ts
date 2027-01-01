import { TaskState as SdkTaskState } from '@a2a-js/sdk'
import type { ListTasksRequest, ListTasksResponse, Task } from '@a2a-js/sdk'
import { ServerCallContext } from '@a2a-js/sdk/server'
import type { TaskStore } from '@a2a-js/sdk/server'
import type { DatabaseSync } from 'node:sqlite'
import { SqliteA2aTaskRepository } from '../storage/sqlite/a2a-tasks'
import { statusMessage } from './messages'

/**
 * When to use: desktop A2A runtime code and tests need the SQLite-backed SDK
 * task store bound to one exposure; the shared repository port holds the SQL.
 */
export class A2aTaskStore implements TaskStore {
  private readonly repo: SqliteA2aTaskRepository

  constructor(
    db: DatabaseSync,
    private readonly exposureId: string,
    now: () => number = Date.now
  ) {
    this.repo = new SqliteA2aTaskRepository(db, now)
  }

  async save(task: Task): Promise<void> {
    await this.repo.save(this.exposureId, task)
  }

  async load(taskId: string): Promise<Task | undefined> {
    return this.repo.load(this.exposureId, taskId)
  }

  async list(params: ListTasksRequest): Promise<ListTasksResponse> {
    return this.repo.list(this.exposureId, params)
  }

  /** Every task for this exposure in one state; used to rehydrate suspended tasks. */
  async listByState(state: number): Promise<Task[]> {
    return this.repo.listByState(this.exposureId, state)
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
