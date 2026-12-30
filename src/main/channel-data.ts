import { cpSync, existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/** Legacy data folder name used before the Agent_ rename. */
export const LEGACY_DATA_FOLDER = 'bot-factory'

/** Outcome of attempting to move the legacy bot-factory data folder. */
export type MigrationResult = 'migrated' | 'skipped' | 'failed'

function cleanup(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    // Best-effort cleanup; the caller still reports migration failure.
  }
}

function isEmptyDirectory(path: string): boolean {
  try {
    return readdirSync(path).length === 0
  } catch {
    return false
  }
}

/**
 * When to use: stable startup before the single-instance lock. Moves the old
 * bot-factory data folder to agent-underscore once, when the new folder is
 * absent or empty, so existing bots, chats, settings and sessions keep loading.
 */
export function migrateLegacyDataFolder(appData: string, target: string): MigrationResult {
  const legacy = join(appData, LEGACY_DATA_FOLDER)
  if (!existsSync(legacy)) return 'skipped'
  if (existsSync(target)) {
    // An empty target can be left by an earlier failed startup; retry migration.
    if (!isEmptyDirectory(target)) return 'skipped'
    cleanup(target)
  }
  try {
    renameSync(legacy, target)
    return 'migrated'
  } catch {
    // Copy into a sibling staging folder and rename it into place so a failed
    // copy never leaves a partial target that blocks the next migration.
    const staging = `${target}.migrating-${process.pid}`
    cleanup(staging)
    try {
      cpSync(legacy, staging, { recursive: true })
      renameSync(staging, target)
      return 'migrated'
    } catch {
      cleanup(staging)
      return 'failed'
    }
  }
}
