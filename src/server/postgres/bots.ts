import type { Bot } from '../../shared/types'
import { toBot, type BotRow } from '../../main/storage/domain-rows'
import type { BotRepository } from '../../main/storage/domain-ports'
import { botWriteValues } from '../../main/storage/domain-write-values'
import type { PostgresDatabase } from './database'
import { nextPosition } from './sql'

const BOT_COLUMNS = `
  id, name, color, created_at, workspace, role_id, preset_id,
  model_json::text AS model_json,
  profile_json::text AS profile_json,
  appearance_json::text AS appearance_json
`

/**
 * When to use: the headless server needs bot registry storage on Postgres
 * with the same ordered rows and JSONB documents as the desktop SQLite store.
 */
export class PgBotRepository implements BotRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async list(): Promise<Bot[]> {
    const { rows } = await this.db.query<BotRow>(
      `SELECT ${BOT_COLUMNS} FROM bots ORDER BY position ASC`
    )
    return rows.map(toBot)
  }

  async save(bot: Bot): Promise<void> {
    await this.db.transaction(async (tx) => {
      const position = await nextPosition(tx, 'bots')
      await tx.query(
        `INSERT INTO bots
           (id, name, color, created_at, workspace, role_id, preset_id,
            model_json, profile_json, appearance_json, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name,
           color = excluded.color,
           created_at = excluded.created_at,
           workspace = excluded.workspace,
           role_id = excluded.role_id,
           preset_id = excluded.preset_id,
           model_json = excluded.model_json,
           profile_json = excluded.profile_json,
           appearance_json = excluded.appearance_json`,
        botWriteValues(bot, position)
      )
    })
  }
}
