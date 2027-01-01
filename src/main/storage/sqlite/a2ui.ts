import type { DatabaseSync } from 'node:sqlite'
import { toAction, toSurface } from '../domain-rows'
import type { A2uiFeedRepository, A2uiFeedSnapshot } from '../domain-ports'
import { a2uiActionValues, a2uiSurfaceValues } from '../domain-write-values'
import { inTransaction } from './sql'

const SURFACE_COLUMNS = `
  id, session_id, title, component_count, created_at,
  json(messages_json) AS messages_json,
  json(surface_ids_json) AS surface_ids_json
`

const ACTION_COLUMNS = `
  id, session_id, surface_id, action, source_component_id, timestamp,
  user_message, status, error, prompt_text, message_id, created_at, updated_at,
  json(context_json) AS context_json
`

/**
 * When to use: SQLite-backed A2UI feed storage; session, status and ordering
 * are columns and rendered messages, surface ids and action context are JSONB.
 */
export class SqliteA2uiFeedRepository implements A2uiFeedRepository {
  constructor(private readonly db: DatabaseSync) {}

  async load(): Promise<A2uiFeedSnapshot> {
    const surfaces = (
      this.db
        .prepare(`SELECT ${SURFACE_COLUMNS} FROM a2ui_surfaces ORDER BY seq ASC`)
        .all() as unknown as Parameters<typeof toSurface>[0][]
    ).map(toSurface)
    const actions = (
      this.db
        .prepare(`SELECT ${ACTION_COLUMNS} FROM a2ui_actions ORDER BY seq ASC`)
        .all() as unknown as Parameters<typeof toAction>[0][]
    ).map(toAction)
    return { surfaces, actions }
  }

  async save(feed: A2uiFeedSnapshot): Promise<void> {
    inTransaction(this.db, () => {
      this.db.exec('DELETE FROM a2ui_surfaces; DELETE FROM a2ui_actions;')
      this.importFeed(feed)
    })
  }

  /** Insert one feed inside the caller's transaction (import or full save). */
  importFeed(feed: A2uiFeedSnapshot): void {
    const surface = this.db.prepare(
      `INSERT INTO a2ui_surfaces
         (id, session_id, title, messages_json, surface_ids_json, component_count, created_at)
       VALUES (?, ?, ?, jsonb(?), jsonb(?), ?, ?)`
    )
    for (const record of feed.surfaces) {
      surface.run(...a2uiSurfaceValues(record))
    }
    const action = this.db.prepare(
      `INSERT INTO a2ui_actions
         (id, session_id, surface_id, action, context_json, source_component_id,
          timestamp, user_message, status, error, prompt_text, message_id,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, jsonb(?), ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const record of feed.actions) {
      action.run(...a2uiActionValues(record))
    }
  }
}
