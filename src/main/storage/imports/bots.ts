import { DEFAULT_ROLE_ID } from '../../../shared/roles'
import type { AgentProfile, Bot } from '../../../shared/types'
import { SqliteBotRepository } from '../sqlite/bots'
import { finiteNumberOrZero, isRecord, requireRowId, requireRowPath } from './rows'
import {
  runLegacyJsonImport,
  type LegacyFileImportDeps,
  type LegacyImportResult
} from './legacy-file'

/** Marker stored in `legacy_imports` after the one-time bots JSON import. */
export const BOTS_IMPORT_SOURCE = 'json:bots'

function normalizeBot(value: unknown): Bot {
  const row = requireRowId(value, 'Bot')
  const workspace = requireRowPath(row.workspace, 'Bot', 'workspace')
  const profile = isRecord(row.profile) ? row.profile : {}
  const normalizedProfile = {
    ...profile,
    roleID: typeof profile.roleID === 'string' ? profile.roleID : DEFAULT_ROLE_ID,
    skillIDs: Array.isArray(profile.skillIDs)
      ? profile.skillIDs.filter((item): item is string => typeof item === 'string')
      : []
  } as AgentProfile
  return {
    id: row.id as string,
    name: typeof row.name === 'string' ? row.name : 'Assistant',
    color: typeof row.color === 'string' ? row.color : '#f97316',
    createdAt: finiteNumberOrZero(row.createdAt),
    workspace,
    profile: normalizedProfile,
    ...(isRecord(row.model) ? { model: row.model as unknown as Bot['model'] } : {}),
    ...(isRecord(row.avatar) ? { avatar: row.avatar as unknown as Bot['avatar'] } : {}),
    ...(row.avatarBackground === null || typeof row.avatarBackground === 'string'
      ? { avatarBackground: row.avatarBackground }
      : {}),
    ...(typeof row.presetID === 'string' ? { presetID: row.presetID } : {})
  }
}

function parseBots(value: unknown): Bot[] | null {
  if (!Array.isArray(value)) return null
  return value.map(normalizeBot)
}

/**
 * When to use: startup after opening the app database; imports
 * `bots/bots.json` once and records the marker (absent/malformed files mark
 * imported with zero rows, malformed warns, invalid rows such as a missing id
 * or workspace or I/O errors leave no marker so legacy JSON stays authoritative
 * and retries next startup).
 */
export function importLegacyBots(deps: LegacyFileImportDeps): LegacyImportResult {
  const repository = new SqliteBotRepository(deps.db)
  return runLegacyJsonImport({
    db: deps.db,
    source: BOTS_IMPORT_SOURCE,
    file: deps.file,
    label: 'bots import',
    parse: parseBots,
    write: (rows) => repository.importRows(rows),
    ...(deps.now ? { now: deps.now } : {})
  })
}
