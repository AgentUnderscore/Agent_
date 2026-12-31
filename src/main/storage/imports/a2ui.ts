import type {
  A2uiActionRecord,
  A2uiActionStatus,
  A2uiSurfaceRecord
} from '../../../shared/a2ui-channel'
import type { A2uiFeedSnapshot } from '../domain-ports'
import { SqliteA2uiFeedRepository } from '../sqlite/a2ui'
import { isRecord } from './rows'
import {
  runLegacyJsonImport,
  type LegacyFileImportDeps,
  type LegacyImportResult
} from './legacy-file'

/** Marker stored in `legacy_imports` after the one-time A2UI feed import. */
export const A2UI_IMPORT_SOURCE = 'json:a2ui'

function normalizeSurface(value: unknown): A2uiSurfaceRecord {
  if (!isRecord(value)) throw new Error('A2UI surface row is not an object')
  if (
    typeof value.id !== 'string' ||
    typeof value.sessionID !== 'string' ||
    !Array.isArray(value.messages) ||
    !Array.isArray(value.surfaceIds) ||
    typeof value.componentCount !== 'number' ||
    typeof value.createdAt !== 'number'
  ) {
    throw new Error('Invalid A2UI surface row')
  }
  return {
    id: value.id,
    sessionID: value.sessionID,
    ...(typeof value.title === 'string' ? { title: value.title } : {}),
    messages: value.messages.filter(isRecord),
    surfaceIds: value.surfaceIds.filter((item): item is string => typeof item === 'string'),
    componentCount: value.componentCount,
    createdAt: value.createdAt
  }
}

function normalizeStatus(value: unknown): A2uiActionStatus {
  if (value === 'pending' || value === 'sent' || value === 'failed') return value
  throw new Error('Invalid A2UI action status')
}

function normalizeAction(value: unknown): A2uiActionRecord {
  if (!isRecord(value)) throw new Error('A2UI action row is not an object')
  if (
    typeof value.id !== 'string' ||
    typeof value.sessionID !== 'string' ||
    typeof value.surfaceId !== 'string' ||
    typeof value.action !== 'string' ||
    !isRecord(value.context) ||
    typeof value.promptText !== 'string' ||
    typeof value.messageID !== 'string' ||
    typeof value.createdAt !== 'number' ||
    typeof value.updatedAt !== 'number'
  ) {
    throw new Error('Invalid A2UI action row')
  }
  return {
    id: value.id,
    sessionID: value.sessionID,
    surfaceId: value.surfaceId,
    action: value.action,
    context: value.context,
    ...(typeof value.sourceComponentId === 'string'
      ? { sourceComponentId: value.sourceComponentId }
      : {}),
    ...(typeof value.timestamp === 'string' ? { timestamp: value.timestamp } : {}),
    ...(typeof value.userMessage === 'string' ? { userMessage: value.userMessage } : {}),
    status: normalizeStatus(value.status),
    ...(typeof value.error === 'string' ? { error: value.error } : {}),
    promptText: value.promptText,
    messageID: value.messageID,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt
  }
}

function parseFeed(value: unknown): A2uiFeedSnapshot | null {
  if (!isRecord(value) || !Array.isArray(value.surfaces) || !Array.isArray(value.actions)) {
    return null
  }
  return {
    surfaces: value.surfaces.map(normalizeSurface),
    actions: value.actions.map(normalizeAction)
  }
}

/**
 * When to use: startup after opening the app database; imports the legacy A2UI
 * feed file once and records the marker (absent/malformed mark imported with
 * zero rows, malformed warns, invalid rows or I/O errors retry with legacy).
 */
export function importLegacyA2ui(deps: LegacyFileImportDeps): LegacyImportResult {
  const repository = new SqliteA2uiFeedRepository(deps.db)
  return runLegacyJsonImport({
    db: deps.db,
    source: A2UI_IMPORT_SOURCE,
    file: deps.file,
    label: 'a2ui feed import',
    parse: parseFeed,
    write: (feed) => repository.importFeed(feed),
    count: (feed) => feed.surfaces.length + feed.actions.length,
    ...(deps.now ? { now: deps.now } : {})
  })
}
