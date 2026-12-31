import type { DatabaseSync } from 'node:sqlite'
import { DEFAULT_ROLE_ID } from '../../../shared/roles'
import type { AgentIconRef, AgentProfile, Bot, ModelRef } from '../../../shared/types'
import type { BotRepository } from '../domain-ports'
import { jsonbText, parseJsonText } from './jsonb'
import { nextPosition } from './sql'

interface BotRow {
  id: string
  name: string
  color: string
  created_at: number
  workspace: string
  role_id: string
  preset_id: string | null
  model_json: string | null
  profile_json: string | null
  appearance_json: string | null
}

interface BotAppearance {
  avatar?: AgentIconRef
  avatarBackground?: string | null
}

const BOT_COLUMNS = `
  id, name, color, created_at, workspace, role_id, preset_id,
  json(model_json) AS model_json,
  json(profile_json) AS profile_json,
  json(appearance_json) AS appearance_json
`

function toBot(row: BotRow): Bot {
  const extra: Partial<AgentProfile> =
    parseJsonText<Omit<AgentProfile, 'roleID'>>(row.profile_json) ?? {}
  const appearance = parseJsonText<BotAppearance>(row.appearance_json)
  const model = parseJsonText<ModelRef>(row.model_json)
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
    workspace: row.workspace,
    profile: { ...extra, roleID: row.role_id, skillIDs: extra.skillIDs ?? [] },
    ...(model !== undefined ? { model } : {}),
    ...(row.preset_id !== null ? { presetID: row.preset_id } : {}),
    ...(appearance?.avatar !== undefined ? { avatar: appearance.avatar } : {}),
    ...(appearance && appearance.avatarBackground !== undefined
      ? { avatarBackground: appearance.avatarBackground }
      : {})
  }
}

function appearanceText(bot: Bot): string | null {
  if (bot.avatar === undefined && bot.avatarBackground === undefined) return null
  const appearance: BotAppearance = {}
  if (bot.avatar !== undefined) appearance.avatar = bot.avatar
  if (bot.avatarBackground !== undefined) appearance.avatarBackground = bot.avatarBackground
  return jsonbText(appearance)
}

/**
 * When to use: SQLite-backed bot storage for the desktop app and tests; JSONB
 * holds model, profile extras and appearance, while identity, name, workspace,
 * role and ordering stay relational.
 */
export class SqliteBotRepository implements BotRepository {
  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<Bot[]> {
    const rows = this.db
      .prepare(`SELECT ${BOT_COLUMNS} FROM bots ORDER BY position ASC`)
      .all() as unknown as BotRow[]
    return rows.map(toBot)
  }

  async save(bot: Bot): Promise<void> {
    this.write(bot)
  }

  /** Insert imported rows in order inside the caller's import transaction. */
  importRows(bots: Bot[]): void {
    for (const bot of bots) this.write(bot)
  }

  private write(bot: Bot): void {
    const { roleID, ...profile } = bot.profile ?? { roleID: DEFAULT_ROLE_ID, skillIDs: [] }
    const position = nextPosition(this.db, 'bots')
    this.db
      .prepare(
        `INSERT INTO bots
           (id, name, color, created_at, workspace, role_id, preset_id,
            model_json, profile_json, appearance_json, position)
         VALUES (?, ?, ?, ?, ?, ?, ?, jsonb(?), jsonb(?), jsonb(?), ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           color = excluded.color,
           created_at = excluded.created_at,
           workspace = excluded.workspace,
           role_id = excluded.role_id,
           preset_id = excluded.preset_id,
           model_json = excluded.model_json,
           profile_json = excluded.profile_json,
           appearance_json = excluded.appearance_json`
      )
      .run(
        bot.id,
        bot.name,
        bot.color,
        bot.createdAt,
        bot.workspace,
        roleID ?? DEFAULT_ROLE_ID,
        bot.presetID ?? null,
        bot.model !== undefined ? jsonbText(bot.model) : null,
        jsonbText(profile),
        appearanceText(bot),
        position
      )
  }
}
