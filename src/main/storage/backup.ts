import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** Backup creation failure that must be shown without overwriting the target. */
export class StorageBackupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageBackupError'
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function verifyBackup(file: string): void {
  const backup = new DatabaseSync(file, { readOnly: true })
  try {
    const row = backup.prepare('PRAGMA integrity_check').get() as
      | { integrity_check?: string }
      | undefined
    if (row?.integrity_check !== 'ok') {
      throw new StorageBackupError(`Backup failed integrity check: ${file}`)
    }
  } finally {
    backup.close()
  }
}

/**
 * When to use: a local backup/export of the app database is requested; writes
 * a consistent `VACUUM INTO` snapshot to a new file, verifies its integrity and
 * never overwrites an existing destination. Removes a failed partial snapshot.
 */
export function createDatabaseBackup(db: DatabaseSync, targetFile: string): string {
  const target = targetFile.trim()
  if (!target) throw new StorageBackupError('Backup destination is required')
  if (existsSync(target)) {
    throw new StorageBackupError(`Backup destination already exists: ${target}`)
  }
  try {
    mkdirSync(dirname(target), { recursive: true })
    db.prepare('VACUUM INTO ?').run(target)
    verifyBackup(target)
    return target
  } catch (error) {
    try {
      if (existsSync(target)) rmSync(target, { force: true })
    } catch {
      // Cleanup is best-effort; the original failure is reported.
    }
    if (error instanceof StorageBackupError) throw error
    throw new StorageBackupError(`Could not create database backup: ${messageOf(error)}`)
  }
}

function uniqueBackupFile(root: string, stamp: string): string {
  let candidate = join(root, 'backups', `harness-orchestrator-${stamp}.db`)
  let suffix = 1
  while (existsSync(candidate)) {
    candidate = join(root, 'backups', `harness-orchestrator-${stamp}-${suffix}.db`)
    suffix += 1
  }
  return candidate
}

/**
 * When to use: main or a future Settings action needs a timestamped app
 * database backup under `<storageRoot>/backups/` without choosing a filename.
 */
export function backupAppDatabase(
  db: DatabaseSync,
  storageRoot: string,
  now: () => number = Date.now
): string {
  const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-')
  return createDatabaseBackup(db, uniqueBackupFile(storageRoot, stamp))
}
