import type { DatabaseSync } from 'node:sqlite'
import type { Team, TeamMember } from '../../../shared/team-types'
import type { TeamRepository } from '../domain-ports'
import { jsonbText, parseJsonText } from './jsonb'
import { nextPosition } from './sql'

interface TeamRow {
  id: string
  name: string
  brief: string
  preset_id: string | null
  members_json: string | null
  created_at: number
  updated_at: number
}

const TEAM_COLUMNS = `
  id, name, brief, preset_id, created_at, updated_at,
  json(members_json) AS members_json
`

function toTeam(row: TeamRow): Team {
  return {
    id: row.id,
    name: row.name,
    brief: row.brief,
    members: parseJsonText<TeamMember[]>(row.members_json) ?? [],
    ...(row.preset_id !== null ? { presetID: row.preset_id } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/**
 * When to use: SQLite-backed team storage; identity, name, brief, preset and
 * timestamps are columns while the member roster is one JSONB document.
 */
export class SqliteTeamRepository implements TeamRepository {
  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<Team[]> {
    const rows = this.db
      .prepare(`SELECT ${TEAM_COLUMNS} FROM teams ORDER BY position ASC`)
      .all() as unknown as TeamRow[]
    return rows.map(toTeam)
  }

  async save(team: Team): Promise<void> {
    this.write(team)
  }

  async remove(id: string): Promise<void> {
    this.db.prepare('DELETE FROM teams WHERE id = ?').run(id)
  }

  /** Insert imported rows in order inside the caller's import transaction. */
  importRows(teams: Team[]): void {
    for (const team of teams) this.write(team)
  }

  private write(team: Team): void {
    const position = nextPosition(this.db, 'teams')
    this.db
      .prepare(
        `INSERT INTO teams
           (id, name, brief, preset_id, members_json, created_at, updated_at, position)
         VALUES (?, ?, ?, ?, jsonb(?), ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           brief = excluded.brief,
           preset_id = excluded.preset_id,
           members_json = excluded.members_json,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at`
      )
      .run(
        team.id,
        team.name,
        team.brief,
        team.presetID ?? null,
        jsonbText(team.members ?? []),
        team.createdAt,
        team.updatedAt,
        position
      )
  }
}
