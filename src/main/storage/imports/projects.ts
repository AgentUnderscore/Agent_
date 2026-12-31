import type { Project } from '../../../shared/project-types'
import { SqliteProjectRepository } from '../sqlite/projects'
import {
  finiteNumberOrZero,
  normalizeParticipants,
  normalizeTeamRefs,
  requireRowId,
  requireRowPath
} from './rows'
import {
  runLegacyJsonImport,
  type LegacyFileImportDeps,
  type LegacyImportResult
} from './legacy-file'

/** Marker stored in `legacy_imports` after the one-time projects JSON import. */
export const PROJECTS_IMPORT_SOURCE = 'json:projects'

function normalizeAgents(value: unknown): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error('Expected an agent id list')
  return value.map((item) => {
    if (typeof item !== 'string') throw new Error('Invalid project agent row')
    return item
  })
}

function normalizeProject(value: unknown): Project {
  const row = requireRowId(value, 'Project')
  const folder = requireRowPath(row.folder, 'Project', 'folder')
  const teams = normalizeTeamRefs(row.teams)
  const agents = normalizeAgents(row.agents)
  return {
    id: row.id as string,
    name: typeof row.name === 'string' ? row.name : '',
    folder,
    brief: typeof row.brief === 'string' ? row.brief : '',
    ...(teams !== undefined ? { teams } : {}),
    ...(agents !== undefined ? { agents } : {}),
    participants: normalizeParticipants(row.participants),
    createdAt: finiteNumberOrZero(row.createdAt),
    updatedAt: finiteNumberOrZero(row.updatedAt)
  }
}

function parseProjects(value: unknown): Project[] | null {
  if (!Array.isArray(value)) return null
  return value.map(normalizeProject)
}

/**
 * When to use: startup after opening the app database; imports `projects.json`
 * once and records the marker (absent/malformed mark imported with zero rows,
 * malformed logs a warning, invalid rows or I/O errors retry with legacy JSON).
 */
export function importLegacyProjects(deps: LegacyFileImportDeps): LegacyImportResult {
  const repository = new SqliteProjectRepository(deps.db)
  return runLegacyJsonImport({
    db: deps.db,
    source: PROJECTS_IMPORT_SOURCE,
    file: deps.file,
    label: 'projects import',
    parse: parseProjects,
    write: (rows) => repository.importRows(rows),
    ...(deps.now ? { now: deps.now } : {})
  })
}
