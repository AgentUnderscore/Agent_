import type { DatabaseSync } from 'node:sqlite'
import type { Chat, ChatParticipant, ChatTeamRef } from '../../../shared/chat-types'
import type { ChatRepository } from '../domain-ports'
import { jsonbText, parseJsonText } from './jsonb'
import { nextPosition } from './sql'

interface ChatRow {
  id: string
  name: string
  workspace: string
  session_id: string
  bot_id: string
  brief: string | null
  teams_json: string | null
  project_id: string | null
  project_team_id: string | null
  project_team_name: string | null
  custom_roster: number | null
  participants_json: string | null
  created_at: number
  updated_at: number
}

const CHAT_COLUMNS = `
  id, name, workspace, session_id, bot_id, brief, project_id, project_team_id,
  project_team_name, custom_roster, created_at, updated_at,
  json(teams_json) AS teams_json,
  json(participants_json) AS participants_json
`

function toChat(row: ChatRow): Chat {
  const teams = parseJsonText<ChatTeamRef[]>(row.teams_json)
  return {
    id: row.id,
    name: row.name,
    workspace: row.workspace,
    sessionID: row.session_id,
    botID: row.bot_id,
    ...(row.brief !== null ? { brief: row.brief } : {}),
    ...(teams !== undefined ? { teams } : {}),
    ...(row.project_id !== null ? { projectID: row.project_id } : {}),
    ...(row.project_team_id !== null ? { projectTeamID: row.project_team_id } : {}),
    ...(row.project_team_name !== null ? { projectTeamName: row.project_team_name } : {}),
    ...(row.custom_roster !== null ? { customRoster: row.custom_roster !== 0 } : {}),
    participants: parseJsonText<ChatParticipant[]>(row.participants_json) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/**
 * When to use: SQLite-backed chat storage; session, bot and project links stay
 * relational and indexed while team provenance and participants are JSONB.
 */
export class SqliteChatRepository implements ChatRepository {
  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<Chat[]> {
    const rows = this.db
      .prepare(`SELECT ${CHAT_COLUMNS} FROM chats ORDER BY position ASC`)
      .all() as unknown as ChatRow[]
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
        chat.id,
        chat.name,
        chat.workspace,
        chat.sessionID,
        chat.botID,
        chat.brief ?? null,
        chat.teams !== undefined ? jsonbText(chat.teams) : null,
        chat.projectID ?? null,
        chat.projectTeamID ?? null,
        chat.projectTeamName ?? null,
        chat.customRoster === undefined ? null : chat.customRoster ? 1 : 0,
        jsonbText(chat.participants ?? []),
        chat.createdAt,
        chat.updatedAt,
        position
      )
  }
}
