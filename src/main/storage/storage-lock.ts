import { existsSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Lock file written inside the resolved storage root by the running app. */
export const STORAGE_LOCK_FILE = '.agent-storage.lock'

/** Injectable process identity/liveness hooks for lock tests. */
export interface StorageLockOptions {
  pid?: number
  now?: () => number
  isAlive?: (pid: number) => boolean
}

interface LockRecord {
  pid: number
  createdAt: number
}

/** Another process (or channel) already owns the same storage root. */
export class StorageLockError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageLockError'
  }
}

function defaultIsAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function readLock(path: string): LockRecord | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<LockRecord>
    if (typeof parsed.pid !== 'number' || !Number.isInteger(parsed.pid)) return null
    return {
      pid: parsed.pid,
      createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : 0
    }
  } catch {
    return null
  }
}

function writeLock(path: string, record: LockRecord): boolean {
  const body = JSON.stringify(record)
  const temporary = `${path}.${record.pid}.${record.createdAt}.tmp`
  writeFileSync(temporary, body, { encoding: 'utf8', flag: 'wx' })
  try {
    // Publish a fully written record atomically; link fails on an existing lock.
    linkSync(temporary, path)
    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EEXIST') return false
    try {
      writeFileSync(path, body, { encoding: 'utf8', flag: 'wx' })
      return true
    } catch (fallback) {
      if ((fallback as NodeJS.ErrnoException).code === 'EEXIST') return false
      throw new StorageLockError(
        `Cannot create storage lock ${path}: ${fallback instanceof Error ? fallback.message : String(fallback)}`
      )
    }
  } finally {
    try {
      unlinkSync(temporary)
    } catch {
      // Temp cleanup is best-effort; the lock itself was published or refused.
    }
  }
}

/**
 * When to use: a storage move/adopt/fresh must refuse a target root that
 * another live process currently owns, before switching the pointer to it.
 */
export function storageLockOwner(root: string): number | null {
  const path = join(root, STORAGE_LOCK_FILE)
  if (!existsSync(path)) return null
  const existing = readLock(path)
  return existing && defaultIsAlive(existing.pid) ? existing.pid : null
}

/**
 * When to use: main startup after resolving the storage root, before opening
 * any database or JSON store, so two channels/processes cannot share one root.
 * Returns an idempotent release function; stale locks from dead processes are
 * reclaimed, a live owner fails closed. Known limitation: stale reclaim checks
 * only PID liveness, so a recycled PID owned by an unrelated process keeps the
 * lock until that process exits (delete `.agent-storage.lock` to recover).
 */
export function acquireStorageLock(root: string, options: StorageLockOptions = {}): () => void {
  mkdirSync(root, { recursive: true })
  const path = join(root, STORAGE_LOCK_FILE)
  const pid = options.pid ?? process.pid
  const now = options.now ?? Date.now
  const isAlive = options.isAlive ?? defaultIsAlive
  const record: LockRecord = { pid, createdAt: now() }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (writeLock(path, record)) {
      let released = false
      return () => {
        if (released) return
        released = true
        try {
          const current = existsSync(path) ? readLock(path) : null
          if (!current || current.pid === pid) unlinkSync(path)
        } catch {
          // Best-effort release; a stale lock is reclaimed on the next start.
        }
      }
    }
    const existing = existsSync(path) ? readLock(path) : null
    if (existing && isAlive(existing.pid)) {
      throw new StorageLockError(
        `Storage location is already in use by another Agent_ process (pid ${existing.pid}): ${root}`
      )
    }
    try {
      unlinkSync(path)
    } catch (error) {
      throw new StorageLockError(
        `Cannot reclaim stale storage lock ${path}: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  throw new StorageLockError(`Storage location is already in use: ${root}`)
}
