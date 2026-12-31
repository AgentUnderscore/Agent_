import type { Team, TeamMember } from '../../../shared/team-types'
import { SqliteTeamRepository } from '../sqlite/teams'
import { finiteNumberOrZero, normalizeMemberBase, requireRowId } from './rows'
import {
  runLegacyJsonImport,
  type LegacyFileImportDeps,
  type LegacyImportResult
} from './legacy-file'

/** Marker stored in `legacy_imports` after the one-time teams JSON import. */
export const TEAMS_IMPORT_SOURCE = 'json:teams'

function normalizeMembers(value: unknown): TeamMember[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('Expected a team member list')
  return value.map((item) => {
    const member = normalizeMemberBase(item)
    if (!member) throw new Error('Invalid team member row')
    return member
  })
}

function normalizeTeam(value: unknown): Team {
  const row = requireRowId(value, 'Team')
  return {
    id: row.id as string,
    name: typeof row.name === 'string' ? row.name : '',
    brief: typeof row.brief === 'string' ? row.brief : '',
    members: normalizeMembers(row.members),
    ...(typeof row.presetID === 'string' ? { presetID: row.presetID } : {}),
    createdAt: finiteNumberOrZero(row.createdAt),
    updatedAt: finiteNumberOrZero(row.updatedAt)
  }
}

function parseTeams(value: unknown): Team[] | null {
  if (!Array.isArray(value)) return null
  return value.map(normalizeTeam)
}

/**
 * When to use: startup after opening the app database; imports `teams.json`
 * once and records the marker (absent/malformed mark imported with zero rows,
 * malformed logs a warning, invalid rows or I/O errors retry with legacy JSON).
 */
export function importLegacyTeams(deps: LegacyFileImportDeps): LegacyImportResult {
  const repository = new SqliteTeamRepository(deps.db)
  return runLegacyJsonImport({
    db: deps.db,
    source: TEAMS_IMPORT_SOURCE,
    file: deps.file,
    label: 'teams import',
    parse: parseTeams,
    write: (rows) => repository.importRows(rows),
    ...(deps.now ? { now: deps.now } : {})
  })
}
