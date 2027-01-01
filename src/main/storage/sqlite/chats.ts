import type { DatabaseSync } from 'node:sqlite'
import type { Chat } from '../../../shared/chat-types'
import { toChat } from '../domain-rows'
import type { ChatRepository } from '../domain-ports'
import { chatWriteValues } from '../domain-write-values'
import { nextPosition } from './sql'

const CHAT_COLUMNS = `
  id, name, workspace, session_id, bot_id, brief, project_id, project_team_id,
  project_team_name, custom_roster, created_at, updated_at,
  json(teams_json) AS teams_json,
  json(participants_json) AS participants_json
`

/**
 * When to use: SQLite-backed chat storage; session, bot and project links stay
 * relational and indexed while team provenance and participants are JSONB.
 */
export class SqliteChatRepository implements ChatRepository {
  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<Chat[]> {
    const rows = this.db
      .prepare(`SELECT ${CHAT_COLUMNS} FROM chats ORDER BY position ASC`)
      .all() as unknown as Parameters<typeof toChat>[0][]
    return rows.map(toChat)
  }

  async save(chat: Chat): Promise<void> {
    this.write(chat)
  }

  async remove(id: string): Promise<void> {
    this.db.prepare('DELETE FROM chats WHERE id = ?').run(id)
  }

  /** Insert imported rows in order inside the caller's import transaction. */
  importRows(chats: Chat[]): void {
    for (const chat of chats) this.write(chat)
  }

  private write(chat: Chat): void {
    const position = nextPosition(this.db, 'chats')
    this.db
      .prepare(
        `INSERT INTO chats
           (id, name, workspace, session_id, bot_id, brief, teams_json, project_id,
            project_team_id, project_team_name, custom_roster, participants_json,
            created_at, updated_at, position)
         VALUES (?, ?, ?, ?, ?, ?, jsonb(?), ?, ?, ?, ?, jsonb(?), ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           workspace = excluded.workspace,
           session_id = excluded.session_id,
           bot_id = excluded.bot_id,
           brief = excluded.brief,
           teams_json = excluded.teams_json,
           project_id = excluded.project_id,
           project_team_id = excluded.project_team_id,
           project_team_name = excluded.project_team_name,
           custom_roster = excluded.custom_roster,
           participants_json = excluded.participants_json,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at`
      )
      .run(
        ...chatWriteValues(
          chat,
          position,
          chat.customRoster === undefined ? null : chat.customRoster ? 1 : 0
        )
      )
  }
}
