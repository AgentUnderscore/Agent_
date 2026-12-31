import type { DatabaseSync } from 'node:sqlite'
import { readSettingsFileObject } from './settings-file'

/**
 * When to use: a one-time startup migration must know whether its
 * `legacy_imports` source marker was already recorded.
 */
export function hasLegacyImport(db: Pick<DatabaseSync, 'prepare'>, source: string): boolean {
  return (
    db.prepare('SELECT 1 AS present FROM legacy_imports WHERE source = ?').get(source) !== undefined
  )
}

/**
 * When to use: a one-time startup migration finished successfully and must
 * record its `legacy_imports` source marker.
 */
export function recordLegacyImport(
  db: Pick<DatabaseSync, 'prepare'>,
  source: string,
  importedAt: number = Date.now()
): void {
  db.prepare('INSERT OR REPLACE INTO legacy_imports (source, imported_at) VALUES (?, ?)').run(
    source,
    importedAt
  )
}

/** Inputs for the shared one-time legacy settings.json preamble. */
export interface LoadLegacySettingsDeps {
  settingsFile: string
  db: Pick<DatabaseSync, 'prepare'>
  source: string
  /** Label used in the unreadable-file warning, e.g. `legacy MCP secret migration`. */
  unreadableLabel: string
  now?: () => number
}

/**
 * When to use: a one-time legacy settings migration starts; returns the raw
 * object, or null when already marked, absent, or unreadable (logging only the
 * fixed warning, never file content).
 */
export async function loadLegacySettingsForMigration(
  deps: LoadLegacySettingsDeps
): Promise<Record<string, unknown> | null> {
  if (hasLegacyImport(deps.db, deps.source)) return null
  const read = await readSettingsFileObject(deps.settingsFile)
  if (read.kind === 'unreadable') {
    console.warn(`[storage] skipping ${deps.unreadableLabel}; settings.json is unreadable`)
    return null
  }
  if (read.kind === 'empty') {
    recordLegacyImport(deps.db, deps.source, (deps.now ?? Date.now)())
    return null
  }
  return read.value
}
