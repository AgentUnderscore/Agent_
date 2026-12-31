import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { backupAppDatabase, createDatabaseBackup, StorageBackupError } from './backup'
import { openAppDatabase, type AppDatabase } from './database'

const dirs: string[] = []
const databases: AppDatabase[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'storage-backup-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('database backups', () => {
  it('creates a consistent VACUUM INTO snapshot with the current rows', () => {
    const dir = tempDir()
    const database = openAppDatabase(join(dir, 'app.db'))
    databases.push(database)
    database.db
      .prepare(
        `INSERT INTO harness_rooms (id, name, created_at, updated_at, room_json)
         VALUES ('r1', 'Room', 1, 2, '{}')`
      )
      .run()
    const target = join(dir, 'nested', 'backup.db')

    expect(createDatabaseBackup(database.db, target)).toBe(target)
    expect(existsSync(target)).toBe(true)
    const backup = new DatabaseSync(target, { readOnly: true })
    try {
      expect(backup.prepare('SELECT id, name FROM harness_rooms').all()).toEqual([
        { id: 'r1', name: 'Room' }
      ])
    } finally {
      backup.close()
    }
    database.db
      .prepare('INSERT INTO harness_rooms (id, name, created_at, updated_at, room_json) VALUES (?, ?, 3, 4, ?)')
      .run('r2', 'Later', '{}')
    expect(
      database.db.prepare('SELECT COUNT(*) AS count FROM harness_rooms').get()
    ).toEqual({ count: 2 })
  })

  it('refuses to overwrite an existing destination and keeps it intact', () => {
    const dir = tempDir()
    const database = openAppDatabase(join(dir, 'app.db'))
    databases.push(database)
    const target = join(dir, 'existing.db')
    writeFileSync(target, 'keep-me', 'utf8')

    expect(() => createDatabaseBackup(database.db, target)).toThrow(StorageBackupError)
    expect(readFileSync(target, 'utf8')).toBe('keep-me')
  })

  it('cleans a partial snapshot when the source database is closed', () => {
    const dir = tempDir()
    const database = openAppDatabase(join(dir, 'app.db'))
    database.close()
    const target = join(dir, 'failed.db')
    expect(() => createDatabaseBackup(database.db, target)).toThrow(StorageBackupError)
    expect(existsSync(target)).toBe(false)
  })

  it('writes unique timestamped files under storageRoot/backups', () => {
    const dir = tempDir()
    const database = openAppDatabase(join(dir, 'app.db'))
    databases.push(database)
    const first = backupAppDatabase(database.db, dir, () => 1_700_000_000_000)
    const second = backupAppDatabase(database.db, dir, () => 1_700_000_000_000)

    expect(first).toContain(join('backups'))
    expect(first).toContain('harness-orchestrator-2023-11-14T22-13-20-000Z.db')
    expect(second).not.toBe(first)
    expect(existsSync(first)).toBe(true)
    expect(existsSync(second)).toBe(true)
  })
})
