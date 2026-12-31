import type { DatabaseSync } from 'node:sqlite'
import type {
  A2uiActionRecord,
  A2uiActionStatus,
  A2uiSurfaceRecord
} from '../../../shared/a2ui-channel'
import type { A2uiFeedRepository, A2uiFeedSnapshot } from '../domain-ports'
import { jsonbText, parseJsonText } from './jsonb'
import { inTransaction } from './sql'

interface SurfaceRow {
  id: string
  session_id: string
  title: string | null
  messages_json: string | null
  surface_ids_json: string | null
  component_count: number
  created_at: number
}

interface ActionRow {
  id: string
  session_id: string
  surface_id: string
  action: string
  context_json: string | null
  source_component_id: string | null
  timestamp: string | null
  user_message: string | null
  status: string
  error: string | null
  prompt_text: string
  message_id: string
  created_at: number
  updated_at: number
}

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

function toSurface(row: SurfaceRow): A2uiSurfaceRecord {
  return {
    id: row.id,
    sessionID: row.session_id,
    ...(row.title !== null ? { title: row.title } : {}),
    messages: parseJsonText<Record<string, unknown>[]>(row.messages_json) ?? [],
    surfaceIds: parseJsonText<string[]>(row.surface_ids_json) ?? [],
    componentCount: row.component_count,
    createdAt: row.created_at
  }
}

function toAction(row: ActionRow): A2uiActionRecord {
  return {
    id: row.id,
    sessionID: row.session_id,
    surfaceId: row.surface_id,
    action: row.action,
    context: parseJsonText<Record<string, unknown>>(row.context_json) ?? {},
    ...(row.source_component_id !== null ? { sourceComponentId: row.source_component_id } : {}),
    ...(row.timestamp !== null ? { timestamp: row.timestamp } : {}),
    ...(row.user_message !== null ? { userMessage: row.user_message } : {}),
    status: row.status as A2uiActionStatus,
    ...(row.error !== null ? { error: row.error } : {}),
    promptText: row.prompt_text,
    messageID: row.message_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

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
        .all() as unknown as SurfaceRow[]
    ).map(toSurface)
    const actions = (
      this.db
        .prepare(`SELECT ${ACTION_COLUMNS} FROM a2ui_actions ORDER BY seq ASC`)
        .all() as unknown as ActionRow[]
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
      surface.run(
        record.id,
        record.sessionID,
        record.title ?? null,
        jsonbText(record.messages ?? []),
        jsonbText(record.surfaceIds ?? []),
        record.componentCount,
        record.createdAt
      )
    }
    const action = this.db.prepare(
      `INSERT INTO a2ui_actions
         (id, session_id, surface_id, action, context_json, source_component_id,
          timestamp, user_message, status, error, prompt_text, message_id,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, jsonb(?), ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const record of feed.actions) {
      action.run(
        record.id,
        record.sessionID,
        record.surfaceId,
        record.action,
        jsonbText(record.context ?? {}),
        record.sourceComponentId ?? null,
        record.timestamp ?? null,
        record.userMessage ?? null,
        record.status,
        record.error ?? null,
        record.promptText,
        record.messageID,
        record.createdAt,
        record.updatedAt
      )
    }
  }
}
