import type { Team } from '../../shared/team-types'
import { toTeam, type TeamRow } from '../../main/storage/domain-rows'
import type { TeamRepository } from '../../main/storage/domain-ports'
import { teamWriteValues } from '../../main/storage/domain-write-values'
import type { PostgresDatabase } from './database'
import { nextPosition } from './sql'

const TEAM_COLUMNS = `
  id, name, brief, preset_id, created_at, updated_at,
  members_json::text AS members_json
`

/**
 * When to use: the headless server needs reusable team storage on Postgres
 * with the same ordered rows and JSONB documents as the desktop SQLite store.
 */
export class PgTeamRepository implements TeamRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async list(): Promise<Team[]> {
    const { rows } = await this.db.query<TeamRow>(
      `SELECT ${TEAM_COLUMNS} FROM teams ORDER BY position ASC`
    )
    return rows.map(toTeam)
  }

  async save(team: Team): Promise<void> {
    await this.db.transaction(async (tx) => {
      const position = await nextPosition(tx, 'teams')
      await tx.query(
        `INSERT INTO teams
           (id, name, brief, preset_id, members_json, created_at, updated_at, position)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name,
           brief = excluded.brief,
           preset_id = excluded.preset_id,
           members_json = excluded.members_json,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at`,
        teamWriteValues(team, position)
      )
    })
  }

  async remove(id: string): Promise<void> {
    await this.db.query('DELETE FROM teams WHERE id = $1', [id])
  }
}
