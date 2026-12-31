import type { DatabaseSync } from 'node:sqlite'
import type { ChatParticipant } from '../../../shared/chat-types'
import type { Project, ProjectTeamRef } from '../../../shared/project-types'
import type { ProjectRepository } from '../domain-ports'
import { jsonbText, parseJsonText } from './jsonb'
import { nextPosition } from './sql'

interface ProjectRow {
  id: string
  name: string
  folder: string
  brief: string
  teams_json: string | null
  agents_json: string | null
  participants_json: string | null
  created_at: number
  updated_at: number
}

const PROJECT_COLUMNS = `
  id, name, folder, brief, created_at, updated_at,
  json(teams_json) AS teams_json,
  json(agents_json) AS agents_json,
  json(participants_json) AS participants_json
`

function toProject(row: ProjectRow): Project {
  const teams = parseJsonText<ProjectTeamRef[]>(row.teams_json)
  const agents = parseJsonText<string[]>(row.agents_json)
  return {
    id: row.id,
    name: row.name,
    folder: row.folder,
    brief: row.brief,
    ...(teams !== undefined ? { teams } : {}),
    ...(agents !== undefined ? { agents } : {}),
    participants: parseJsonText<ChatParticipant[]>(row.participants_json) ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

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
      .all() as unknown as ProjectRow[]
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
      .run(
        project.id,
        project.name,
        project.folder,
        project.brief,
        project.teams !== undefined ? jsonbText(project.teams) : null,
        project.agents !== undefined ? jsonbText(project.agents) : null,
        jsonbText(project.participants ?? []),
        project.createdAt,
        project.updatedAt,
        position
      )
  }
}
