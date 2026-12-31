import type { DatabaseSync } from 'node:sqlite'
import { loadLegacySettingsForMigration, recordLegacyImport } from './legacy-imports'
import { A2A_TOKEN_SECRET_KEY, type SecretStore } from './secrets'
import { writeSettingsFile } from './settings-file'

/** Marker stored in `legacy_imports` after the one-time settings token migration. */
export const A2A_TOKEN_MIGRATION_SOURCE = 'settings:a2aServer.token'

/** Inputs for moving the legacy plaintext A2A token out of settings.json. */
export interface MigrateA2aTokenDeps {
  settingsFile: string
  secrets: Pick<SecretStore, 'set'>
  db: Pick<DatabaseSync, 'prepare'>
  now?: () => number
}

/**
 * When to use: app startup after opening the app database and SecretStore.
 * Moves a legacy plaintext `a2aServer.token` into encrypted secret storage
 * (or memory when no keychain exists), strips it from settings.json and records
 * a marker so the migration runs once. Returns whether a token was migrated.
 */
export async function migrateLegacyA2aToken(deps: MigrateA2aTokenDeps): Promise<boolean> {
  const record = await loadLegacySettingsForMigration({
    settingsFile: deps.settingsFile,
    db: deps.db,
    source: A2A_TOKEN_MIGRATION_SOURCE,
    unreadableLabel: 'legacy A2A token migration',
    ...(deps.now ? { now: deps.now } : {})
  })
  if (!record) return false
  const a2a = record.a2aServer
  if (!a2a || typeof a2a !== 'object' || Array.isArray(a2a)) {
    recordLegacyImport(deps.db, A2A_TOKEN_MIGRATION_SOURCE, (deps.now ?? Date.now)())
    return false
  }
  const a2aRecord = a2a as Record<string, unknown>
  const legacyToken = typeof a2aRecord.token === 'string' ? a2aRecord.token.trim() : ''
  if (!('token' in a2aRecord)) {
    recordLegacyImport(deps.db, A2A_TOKEN_MIGRATION_SOURCE, (deps.now ?? Date.now)())
    return false
  }
  if (legacyToken) await deps.secrets.set(A2A_TOKEN_SECRET_KEY, legacyToken)
  delete a2aRecord.token
  await writeSettingsFile(deps.settingsFile, record)
  recordLegacyImport(deps.db, A2A_TOKEN_MIGRATION_SOURCE, (deps.now ?? Date.now)())
  return legacyToken.length > 0
}
