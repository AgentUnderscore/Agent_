import type { Project } from '../../shared/project-types'
import { toProject, type ProjectRow } from '../../main/storage/domain-rows'
import type { ProjectRepository } from '../../main/storage/domain-ports'
import { projectWriteValues } from '../../main/storage/domain-write-values'
import type { PostgresDatabase } from './database'
import { nextPosition } from './sql'

const PROJECT_COLUMNS = `
  id, name, folder, brief, created_at, updated_at,
  teams_json::text AS teams_json,
  agents_json::text AS agents_json,
  participants_json::text AS participants_json
`

/**
 * When to use: the headless server needs project storage on Postgres with the
 * same ordered rows and JSONB documents as the desktop SQLite store.
 */
export class PgProjectRepository implements ProjectRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async list(): Promise<Project[]> {
    const { rows } = await this.db.query<ProjectRow>(
      `SELECT ${PROJECT_COLUMNS} FROM projects ORDER BY position ASC`
    )
    return rows.map(toProject)
  }

  async save(project: Project): Promise<void> {
    await this.db.transaction(async (tx) => {
      const position = await nextPosition(tx, 'projects')
      await tx.query(
        `INSERT INTO projects
           (id, name, folder, brief, teams_json, agents_json, participants_json,
            created_at, updated_at, position)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10)
         ON CONFLICT (id) DO UPDATE SET
           name = excluded.name,
           folder = excluded.folder,
           brief = excluded.brief,
           teams_json = excluded.teams_json,
           agents_json = excluded.agents_json,
           participants_json = excluded.participants_json,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at`,
        projectWriteValues(project, position)
      )
    })
  }

  async remove(id: string): Promise<void> {
    await this.db.query('DELETE FROM projects WHERE id = $1', [id])
  }
}
