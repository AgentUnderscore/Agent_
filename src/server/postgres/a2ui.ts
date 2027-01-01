import {
  toAction,
  toSurface,
  type ActionRow,
  type SurfaceRow
} from '../../main/storage/domain-rows'
import type { A2uiFeedRepository, A2uiFeedSnapshot } from '../../main/storage/domain-ports'
import { a2uiActionValues, a2uiSurfaceValues } from '../../main/storage/domain-write-values'
import type { PostgresDatabase } from './database'

const SURFACE_COLUMNS = `
  id, session_id, title, component_count, created_at,
  messages_json::text AS messages_json,
  surface_ids_json::text AS surface_ids_json
`

const ACTION_COLUMNS = `
  id, session_id, surface_id, action, source_component_id, timestamp,
  user_message, status, error, prompt_text, message_id, created_at, updated_at,
  context_json::text AS context_json
`

/**
 * When to use: the headless server needs the bounded A2UI feed on Postgres
 * with the same whole-snapshot replacement semantics as the desktop store.
 */
export class PgA2uiFeedRepository implements A2uiFeedRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async load(): Promise<A2uiFeedSnapshot> {
    const surfaces = (
      await this.db.query<SurfaceRow>(
        `SELECT ${SURFACE_COLUMNS} FROM a2ui_surfaces ORDER BY seq ASC`
      )
    ).rows.map(toSurface)
    const actions = (
      await this.db.query<ActionRow>(`SELECT ${ACTION_COLUMNS} FROM a2ui_actions ORDER BY seq ASC`)
    ).rows.map(toAction)
    return { surfaces, actions }
  }

  async save(feed: A2uiFeedSnapshot): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query('DELETE FROM a2ui_surfaces')
      await tx.query('DELETE FROM a2ui_actions')
      for (const record of feed.surfaces) {
        await tx.query(
          `INSERT INTO a2ui_surfaces
             (id, session_id, title, messages_json, surface_ids_json, component_count, created_at)
           VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)`,
          a2uiSurfaceValues(record)
        )
      }
      for (const record of feed.actions) {
        await tx.query(
          `INSERT INTO a2ui_actions
             (id, session_id, surface_id, action, context_json, source_component_id,
              timestamp, user_message, status, error, prompt_text, message_id,
              created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          a2uiActionValues(record)
        )
      }
    })
  }
}
