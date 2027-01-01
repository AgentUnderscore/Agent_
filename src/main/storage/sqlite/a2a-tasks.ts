import type { ListTasksRequest, ListTasksResponse, Task } from '@a2a-js/sdk'
import type { DatabaseSync } from 'node:sqlite'
import {
  a2aTaskEntries,
  a2aTaskListResponse,
  a2aTaskListWhere,
  a2aTaskSaveValues,
  parseA2aTaskJson,
  type A2aTaskRepository,
  type A2aTaskRow
} from '../a2a-task-repository'

/**
 * When to use: SQLite-backed A2A task persistence for the desktop app; rows
 * stay scoped by exposure id and SDK Task JSON is authoritative.
 */
export class SqliteA2aTaskRepository implements A2aTaskRepository {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number = Date.now
  ) {}

  async save(exposureId: string, task: Task): Promise<void> {
    if (!task.id) throw new Error('A2A task id must not be empty')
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
      .run(...a2aTaskSaveValues(exposureId, task, this.now()))
  }

  async load(exposureId: string, taskId: string): Promise<Task | undefined> {
    const row = this.db
      .prepare('SELECT task_json FROM a2a_tasks WHERE exposure_id = ? AND task_id = ?')
      .get(exposureId, taskId) as { task_json: string } | undefined
    return row ? parseA2aTaskJson(row.task_json) : undefined
  }

  async list(exposureId: string, params: ListTasksRequest): Promise<ListTasksResponse> {
    const { conditions, values } = a2aTaskListWhere(exposureId, params, () => '?')
    const rows = this.db
      .prepare(
        `SELECT task_id, task_json, updated_at FROM a2a_tasks
         WHERE ${conditions.join(' AND ')}
         ORDER BY updated_at DESC, task_id ASC`
      )
      .all(...values) as unknown as A2aTaskRow[]
    return a2aTaskListResponse(a2aTaskEntries(rows), params)
  }

  async listByState(exposureId: string, state: number): Promise<Task[]> {
    const rows = this.db
      .prepare(
        `SELECT task_json FROM a2a_tasks
         WHERE exposure_id = ? AND state = ?
         ORDER BY updated_at DESC, task_id ASC`
      )
      .all(exposureId, state) as unknown as Array<{ task_json: string }>
    return rows.map((row) => parseA2aTaskJson(row.task_json))
  }

  async exposureIds(): Promise<string[]> {
    const rows = this.db
      .prepare('SELECT DISTINCT exposure_id FROM a2a_tasks')
      .all() as unknown as Array<{ exposure_id: string }>
    return rows.map((row) => row.exposure_id)
  }
}
