import type { Chat } from '../../../shared/chat-types'
import { SqliteChatRepository } from '../sqlite/chats'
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

/** Marker stored in `legacy_imports` after the one-time chats JSON import. */
export const CHATS_IMPORT_SOURCE = 'json:chats'

function normalizeChat(value: unknown): Chat {
  const row = requireRowId(value, 'Chat')
  const workspace = requireRowPath(row.workspace, 'Chat', 'workspace')
  const teams = normalizeTeamRefs(row.teams)
  return {
    id: row.id as string,
    name: typeof row.name === 'string' ? row.name : '',
    workspace,
    sessionID: typeof row.sessionID === 'string' ? row.sessionID : '',
    botID: typeof row.botID === 'string' ? row.botID : '',
    ...(typeof row.brief === 'string' ? { brief: row.brief } : {}),
    ...(teams !== undefined ? { teams } : {}),
    ...(typeof row.projectID === 'string' ? { projectID: row.projectID } : {}),
    ...(typeof row.projectTeamID === 'string' ? { projectTeamID: row.projectTeamID } : {}),
    ...(typeof row.projectTeamName === 'string'
      ? { projectTeamName: row.projectTeamName }
      : {}),
    ...(typeof row.customRoster === 'boolean' ? { customRoster: row.customRoster } : {}),
    participants: normalizeParticipants(row.participants),
    createdAt: finiteNumberOrZero(row.createdAt),
    updatedAt: finiteNumberOrZero(row.updatedAt)
  }
}

function parseChats(value: unknown): Chat[] | null {
  if (!Array.isArray(value)) return null
  return value.map(normalizeChat)
}

/**
 * When to use: startup after opening the app database; imports
 * `chats/chats.json` once and records the marker (absent/malformed mark
 * imported with zero rows, malformed logs a warning, invalid rows or I/O
 * errors retry with legacy JSON).
 */
export function importLegacyChats(deps: LegacyFileImportDeps): LegacyImportResult {
  const repository = new SqliteChatRepository(deps.db)
  return runLegacyJsonImport({
    db: deps.db,
    source: CHATS_IMPORT_SOURCE,
    file: deps.file,
    label: 'chats import',
    parse: parseChats,
    write: (rows) => repository.importRows(rows),
    ...(deps.now ? { now: deps.now } : {})
  })
}
