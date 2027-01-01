import type { DatabaseSync } from 'node:sqlite'
import type { Bot } from '../../../shared/types'
import { toBot } from '../domain-rows'
import type { BotRepository } from '../domain-ports'
import { botWriteValues } from '../domain-write-values'
import { nextPosition } from './sql'

const BOT_COLUMNS = `
  id, name, color, created_at, workspace, role_id, preset_id,
  json(model_json) AS model_json,
  json(profile_json) AS profile_json,
  json(appearance_json) AS appearance_json
`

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
      .all() as unknown as Parameters<typeof toBot>[0][]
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
      .run(...botWriteValues(bot, position))
  }
}
