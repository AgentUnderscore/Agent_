import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import type { DatabaseSync } from 'node:sqlite'
import { dirname } from 'node:path'
import { A2A_TOKEN_SECRET_KEY, type SecretStore } from './secrets'

/** Marker stored in `legacy_imports` after the one-time settings token migration. */
export const A2A_TOKEN_MIGRATION_SOURCE = 'settings:a2aServer.token'

/** Inputs for moving the legacy plaintext A2A token out of settings.json. */
export interface MigrateA2aTokenDeps {
  settingsFile: string
  secrets: Pick<SecretStore, 'set'>
  db: Pick<DatabaseSync, 'prepare'>
  now?: () => number
}

function recordMarker(deps: MigrateA2aTokenDeps): void {
  deps.db
    .prepare('INSERT OR REPLACE INTO legacy_imports (source, imported_at) VALUES (?, ?)')
    .run(A2A_TOKEN_MIGRATION_SOURCE, (deps.now ?? Date.now)())
}

function hasMarker(deps: MigrateA2aTokenDeps): boolean {
  return (
    deps.db.prepare('SELECT 1 AS present FROM legacy_imports WHERE source = ?').get(
      A2A_TOKEN_MIGRATION_SOURCE
    ) !== undefined
  )
}

async function writeSettings(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}

/**
 * When to use: app startup after opening the app database and SecretStore.
 * Moves a legacy plaintext `a2aServer.token` into encrypted secret storage
 * (or memory when no keychain exists), strips it from settings.json and records
 * a marker so the migration runs once. Returns whether a token was migrated.
 */
export async function migrateLegacyA2aToken(deps: MigrateA2aTokenDeps): Promise<boolean> {
  if (hasMarker(deps)) return false
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(deps.settingsFile, 'utf8'))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      recordMarker(deps)
      return false
    }
    // A malformed settings file cannot hold a trustworthy token; do not rewrite it.
    console.warn('[storage] skipping legacy A2A token migration; settings.json is unreadable')
    return false
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    recordMarker(deps)
    return false
  }
  const record = raw as Record<string, unknown>
  const a2a = record.a2aServer
  if (!a2a || typeof a2a !== 'object' || Array.isArray(a2a)) {
    recordMarker(deps)
    return false
  }
  const a2aRecord = a2a as Record<string, unknown>
  const legacyToken = typeof a2aRecord.token === 'string' ? a2aRecord.token.trim() : ''
  if (!('token' in a2aRecord)) {
    recordMarker(deps)
    return false
  }
  if (legacyToken) await deps.secrets.set(A2A_TOKEN_SECRET_KEY, legacyToken)
  delete a2aRecord.token
  await writeSettings(deps.settingsFile, record)
  recordMarker(deps)
  return legacyToken.length > 0
}
