import type { ListTasksRequest, ListTasksResponse, Task } from '@a2a-js/sdk'
import {
  a2aTaskEntries,
  a2aTaskListResponse,
  a2aTaskListWhere,
  a2aTaskSaveValues,
  parseA2aTaskJson,
  type A2aTaskRepository,
  type A2aTaskRow
} from '../../main/storage/a2a-task-repository'
import type { PostgresDatabase } from './database'

/**
 * When to use: the headless server needs exposure-scoped A2A task persistence
 * on Postgres with the same SDK Task JSON and listing semantics as desktop.
 */
export class PgA2aTaskRepository implements A2aTaskRepository {
  constructor(
    private readonly db: PostgresDatabase,
    private readonly now: () => number = Date.now
  ) {}

  async save(exposureId: string, task: Task): Promise<void> {
    if (!task.id) throw new Error('A2A task id must not be empty')
    await this.db.query(
      `INSERT INTO a2a_tasks
         (exposure_id, task_id, context_id, state, task_json, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
       ON CONFLICT (exposure_id, task_id) DO UPDATE SET
         context_id = excluded.context_id,
         state = excluded.state,
         task_json = excluded.task_json,
         updated_at = excluded.updated_at`,
      a2aTaskSaveValues(exposureId, task, this.now())
    )
  }

  async load(exposureId: string, taskId: string): Promise<Task | undefined> {
    const { rows } = await this.db.query<{ task_json: string }>(
      'SELECT task_json::text AS task_json FROM a2a_tasks WHERE exposure_id = $1 AND task_id = $2',
      [exposureId, taskId]
    )
    return rows[0] ? parseA2aTaskJson(rows[0].task_json) : undefined
  }

  async list(exposureId: string, params: ListTasksRequest): Promise<ListTasksResponse> {
    const { conditions, values } = a2aTaskListWhere(exposureId, params, (index) => `$${index}`)
    const { rows } = await this.db.query<A2aTaskRow>(
      `SELECT task_id, task_json::text AS task_json, updated_at FROM a2a_tasks
       WHERE ${conditions.join(' AND ')}
       ORDER BY updated_at DESC, task_id ASC`,
      values
    )
    return a2aTaskListResponse(a2aTaskEntries(rows), params)
  }

  async listByState(exposureId: string, state: number): Promise<Task[]> {
    const { rows } = await this.db.query<{ task_json: string }>(
      `SELECT task_json::text AS task_json FROM a2a_tasks
       WHERE exposure_id = $1 AND state = $2
       ORDER BY updated_at DESC, task_id ASC`,
      [exposureId, state]
    )
    return rows.map((row) => parseA2aTaskJson(row.task_json))
  }

  async exposureIds(): Promise<string[]> {
    const { rows } = await this.db.query<{ exposure_id: string }>(
      'SELECT DISTINCT exposure_id FROM a2a_tasks'
    )
    return rows.map((row) => row.exposure_id)
  }
}
