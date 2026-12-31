import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync
} from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { STORAGE_LOCK_FILE } from './storage-lock'

/** Top-level entries and file count created by copying a storage root. */
export interface StorageCopyResult {
  entries: string[]
  files: number
  createdTarget: boolean
}

/**
 * Top-level names under the storage root that Agent_ owns. Storage moves copy
 * only these app-managed entries and leave Electron profile files (Cache,
 * GPUCache, Local Storage, storage.json, ...) in OS userData.
 */
export const STORAGE_APP_ENTRIES = new Set(
  'harness-orchestrator.db harness-orchestrator.db-wal harness-orchestrator.db-shm tools.db tools.db-wal tools.db-shm schedules.db schedules.db-wal schedules.db-shm settings.json credentials.json mcp-refresh.json mcp-proxy-key schedules.json roles.json teams.json projects.json session-forks.json a2ui.json bots chats tools backups harness-workspaces harness-acp'.split(
    ' '
  )
)

function isExcludedSidecar(name: string): boolean {
  return name === STORAGE_LOCK_FILE || name.endsWith('.db-wal') || name.endsWith('.db-shm')
}

function isManagedEntry(name: string): boolean {
  return STORAGE_APP_ENTRIES.has(name) && !isExcludedSidecar(name)
}

function copyPath(source: string, target: string): number {
  const info = statSync(source)
  if (info.isDirectory()) {
    mkdirSync(target, { recursive: true })
    let files = 0
    for (const name of readdirSync(source)) {
      files += copyPath(join(source, name), join(target, name))
    }
    return files
  }
  copyFileSync(source, target)
  return 1
}

function verifyPath(source: string, target: string): void {
  const info = statSync(source)
  if (!existsSync(target)) throw new Error(`Storage move verification failed: missing ${target}`)
  if (info.isDirectory()) {
    if (!statSync(target).isDirectory()) {
      throw new Error(`Storage move verification failed: not a directory ${target}`)
    }
    for (const name of readdirSync(source)) {
      if (isExcludedSidecar(name)) continue
      verifyPath(join(source, name), join(target, name))
    }
    return
  }
  const copied = statSync(target)
  if (!copied.isFile() || copied.size !== info.size) {
    throw new Error(`Storage move verification failed: size mismatch for ${target}`)
  }
}

function removeVerificationSidecars(file: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${file}${suffix}`
    if (!existsSync(sidecar)) continue
    if (suffix === '-shm' || statSync(sidecar).size === 0) unlinkSync(sidecar)
  }
}

/**
 * When to use: adopting or copying a storage root; verifies the app database
 * (when present) passes integrity_check without leaving WAL/SHM sidecars.
 */
export function verifyStorageAppDatabase(root: string): void {
  const file = join(root, 'harness-orchestrator.db')
  if (!existsSync(file)) return
  const database = new DatabaseSync(file, { readOnly: true })
  try {
    const row = database.prepare('PRAGMA integrity_check').get() as
      | { integrity_check?: string }
      | undefined
    if (row?.integrity_check !== 'ok') {
      throw new Error('Storage move verification failed: app database is corrupt')
    }
  } finally {
    database.close()
    removeVerificationSidecars(file)
  }
}

/**
 * When to use: a pending storage move starts; checkpoints WAL on every
 * top-level SQLite database in the source root, failing when another
 * connection prevents the checkpoint so no committed WAL frames are missed.
 */
export function checkpointStorageDatabases(root: string): void {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.db')) continue
    if (!STORAGE_APP_ENTRIES.has(entry.name)) continue
    const database = new DatabaseSync(join(root, entry.name))
    try {
      const row = database.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as
        | { busy?: number }
        | undefined
      if (row?.busy !== 0) {
        throw new Error(`Storage database is busy and could not be checkpointed: ${entry.name}`)
      }
    } finally {
      database.close()
    }
  }
}

/**
 * When to use: a pending move copies the source storage root; copies only
 * top-level app-managed entries (skipping Electron profile files, the live
 * lock and SQLite WAL/SHM sidecars), never overwrites an existing target
 * entry, and cleans partial copies on error.
 */
export function copyStorageTree(sourceRoot: string, targetRoot: string): StorageCopyResult {
  const createdTarget = !existsSync(targetRoot)
  if (createdTarget) mkdirSync(targetRoot, { recursive: true })
  else if (!statSync(targetRoot).isDirectory()) {
    throw new Error(`Storage target is not a directory: ${targetRoot}`)
  }
  const entries: string[] = []
  let files = 0
  try {
    for (const name of readdirSync(sourceRoot).sort()) {
      if (!isManagedEntry(name)) continue
      const source = join(sourceRoot, name)
      const target = join(targetRoot, name)
      if (existsSync(target)) throw new Error(`Storage target already contains ${name}`)
      entries.push(name)
      files += copyPath(source, target)
    }
    return { entries, files, createdTarget }
  } catch (error) {
    for (const name of entries) {
      rmSync(join(targetRoot, name), { recursive: true, force: true })
    }
    if (createdTarget) rmSync(targetRoot, { recursive: true, force: true })
    throw error
  }
}

/**
 * When to use: after copying a storage root, verify every copied entry matches
 * source file sizes and that the copied app database passes integrity_check.
 */
export function verifyStorageCopy(sourceRoot: string, targetRoot: string): void {
  for (const name of readdirSync(sourceRoot)) {
    if (!isManagedEntry(name)) continue
    verifyPath(join(sourceRoot, name), join(targetRoot, name))
  }
  verifyStorageAppDatabase(targetRoot)
}

/** Remove the entries a failed move copied, and the target dir if it was created. */
export function cleanupStorageCopy(targetRoot: string, result: StorageCopyResult): void {
  for (const name of result.entries) {
    rmSync(join(targetRoot, name), { recursive: true, force: true })
  }
  if (result.createdTarget) rmSync(targetRoot, { recursive: true, force: true })
}

/**
 * When to use: a move/fresh request targets an existing app data folder that
 * the user explicitly chose; renames it to a sibling backup path so existing
 * target data is never overwritten or deleted.
 */
export function archiveStorageTarget(targetRoot: string, stamp: string): string | null {
  if (!existsSync(targetRoot)) return null
  if (!statSync(targetRoot).isDirectory()) {
    throw new Error(`Storage target is not a directory: ${targetRoot}`)
  }
  let archived = `${targetRoot}.before-move-${stamp}`
  let suffix = 1
  while (existsSync(archived)) {
    archived = `${targetRoot}.before-move-${stamp}-${suffix}`
    suffix += 1
  }
  renameSync(targetRoot, archived)
  return archived
}

/** Put an archived target directory back after a failed move rolled back. */
export function restoreArchivedTarget(archived: string, targetRoot: string): void {
  if (existsSync(targetRoot)) rmSync(targetRoot, { recursive: true, force: true })
  renameSync(archived, targetRoot)
}
