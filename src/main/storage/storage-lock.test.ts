import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { acquireStorageLock, STORAGE_LOCK_FILE, StorageLockError } from './storage-lock'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'storage-lock-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('acquireStorageLock', () => {
  it('blocks a second owner and releases the lock idempotently', () => {
    const root = tempDir()
    const release = acquireStorageLock(root, { pid: 1001, now: () => 55 })
    expect(existsSync(join(root, STORAGE_LOCK_FILE))).toBe(true)
    expect(JSON.parse(readFileSync(join(root, STORAGE_LOCK_FILE), 'utf8'))).toEqual({
      pid: 1001,
      createdAt: 55
    })
    expect(readdirSync(root)).toEqual([STORAGE_LOCK_FILE])
    expect(() => acquireStorageLock(root, { pid: 1002, isAlive: () => true })).toThrow(
      StorageLockError
    )
    release()
    release()
    expect(existsSync(join(root, STORAGE_LOCK_FILE))).toBe(false)
    expect(readdirSync(root)).toEqual([])
    const second = acquireStorageLock(root, { pid: 1002 })
    second()
  })

  it('reclaims a stale lock whose pid is no longer alive', () => {
    const root = tempDir()
    writeFileSync(
      join(root, STORAGE_LOCK_FILE),
      JSON.stringify({ pid: 999999, createdAt: 1 }),
      'utf8'
    )
    const release = acquireStorageLock(root, { pid: 2001, isAlive: () => false })
    expect(JSON.parse(readFileSync(join(root, STORAGE_LOCK_FILE), 'utf8')).pid).toBe(2001)
    release()
  })

  it('reclaims a corrupt lock file but refuses a live owner with no liveness hook', () => {
    const root = tempDir()
    writeFileSync(join(root, STORAGE_LOCK_FILE), 'garbage', 'utf8')
    const release = acquireStorageLock(root, { pid: 3001, isAlive: () => false })
    release()
    const live = acquireStorageLock(root, { pid: 3002, isAlive: () => true })
    expect(() => acquireStorageLock(root, { pid: 3003, isAlive: () => true })).toThrow(
      StorageLockError
    )
    live()
  })
})
