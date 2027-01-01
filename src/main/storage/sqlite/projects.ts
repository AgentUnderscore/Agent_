import type { DatabaseSync } from 'node:sqlite'
import type { Project } from '../../../shared/project-types'
import { toProject } from '../domain-rows'
import type { ProjectRepository } from '../domain-ports'
import { projectWriteValues } from '../domain-write-values'
import { nextPosition } from './sql'

const PROJECT_COLUMNS = `
  id, name, folder, brief, created_at, updated_at,
  json(teams_json) AS teams_json,
  json(agents_json) AS agents_json,
  json(participants_json) AS participants_json
`

/**
 * When to use: SQLite-backed project storage; identity, name, folder, brief
 * and timestamps are columns while attached teams, agent ids and the resolved
 * participant roster are JSONB documents.
 */
export class SqliteProjectRepository implements ProjectRepository {
  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<Project[]> {
    const rows = this.db
      .prepare(`SELECT ${PROJECT_COLUMNS} FROM projects ORDER BY position ASC`)
      .all() as unknown as Parameters<typeof toProject>[0][]
    return rows.map(toProject)
  }

  async save(project: Project): Promise<void> {
    this.write(project)
  }

  async remove(id: string): Promise<void> {
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  }

  /** Insert imported rows in order inside the caller's import transaction. */
  importRows(projects: Project[]): void {
    for (const project of projects) this.write(project)
  }

  private write(project: Project): void {
    const position = nextPosition(this.db, 'projects')
    this.db
      .prepare(
        `INSERT INTO projects
           (id, name, folder, brief, teams_json, agents_json, participants_json,
            created_at, updated_at, position)
         VALUES (?, ?, ?, ?, jsonb(?), jsonb(?), jsonb(?), ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           folder = excluded.folder,
           brief = excluded.brief,
           teams_json = excluded.teams_json,
           agents_json = excluded.agents_json,
           participants_json = excluded.participants_json,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at`
      )
      .run(...projectWriteValues(project, position))
  }
}
