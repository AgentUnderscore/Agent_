import type { Chat } from '../../shared/chat-types'
import { toChat, type ChatRow } from '../../main/storage/domain-rows'
import type { ChatRepository } from '../../main/storage/domain-ports'
import { chatWriteValues } from '../../main/storage/domain-write-values'
import type { PostgresDatabase } from './database'
import { nextPosition } from './sql'

const CHAT_COLUMNS = `
  id, name, workspace, session_id, bot_id, brief, project_id, project_team_id,
  project_team_name, custom_roster::int AS custom_roster, created_at, updated_at,
  teams_json::text AS teams_json,
  participants_json::text AS participants_json
`

/**
 * When to use: the headless server needs chat storage on Postgres with the
 * same ordered rows, indexed links and JSONB documents as the desktop store.
 */
export class PgChatRepository implements ChatRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async list(): Promise<Chat[]> {
    const { rows } = await this.db.query<ChatRow>(
      `SELECT ${CHAT_COLUMNS} FROM chats ORDER BY position ASC`
    )
    return rows.map(toChat)
  }

  async save(chat: Chat): Promise<void> {
    await this.db.transaction(async (tx) => {
      const position = await nextPosition(tx, 'chats')
      await tx.query(
        `INSERT INTO chats
           (id, name, workspace, session_id, bot_id, brief, teams_json, project_id,
            project_team_id, project_team_name, custom_roster, participants_json,
            created_at, updated_at, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12::jsonb,
                 $13, $14, $15)
         ON CONFLICT (id) DO UPDATE SET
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
           updated_at = excluded.updated_at`,
        chatWriteValues(chat, position, chat.customRoster ?? null)
      )
    })
  }

  async remove(id: string): Promise<void> {
    await this.db.query('DELETE FROM chats WHERE id = $1', [id])
  }
}
