import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { openAppDatabase, type AppDatabase } from './database'
import { acquireStorageLock } from './storage-lock'
import {
  cancelPendingStorageMove,
  completePendingStorageMove,
  inspectStorageTarget,
  requestStorageMove,
  StorageMoveError
} from './storage-move'
import { copyStorageTree } from './storage-move-fs'
import { readStorageBootstrap, resolveStorageRoot, writeStorageBootstrap } from './storage-root'

const dirs: string[] = []
const databases: AppDatabase[] = []
const ENV = {}

function tempDir(label = 'storage-move-'): string {
  // Resolve symlinked temp roots (e.g. /var -> /private/var) so assertions match canonical paths.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), label)))
  dirs.push(dir)
  return dir
}

function openDb(file: string): AppDatabase {
  const database = openAppDatabase(file)
  databases.push(database)
  return database
}

function writeFile(file: string, text: string): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text, 'utf8')
}

afterEach(() => {
  for (const database of databases.splice(0)) {
    try {
      database.close()
    } catch {
      // Already closed by a test.
    }
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeSource(): string {
  const userData = tempDir('source-')
  writeFile(join(userData, 'settings.json'), '{"version":1}')
  writeFile(join(userData, 'bots', 'bots.json'), '[]')
  writeFile(join(userData, '.agent-storage.lock'), 'lock')
  const database = openDb(join(userData, 'harness-orchestrator.db'))
  database.db
    .prepare(
      `INSERT INTO harness_rooms (id, name, created_at, updated_at, room_json)
       VALUES ('r1', 'Source room', 1, 2, '{}')`
    )
    .run()
  database.close()
  const tools = new DatabaseSync(join(userData, 'tools.db'))
  tools.exec("CREATE TABLE tools (id TEXT PRIMARY KEY); INSERT INTO tools VALUES ('t1');")
  tools.close()
  return userData
}

describe('storage target inspection', () => {
  it('distinguishes missing, empty and existing app-data folders', () => {
    const root = tempDir()
    expect(inspectStorageTarget(join(root, 'missing'), root)).toEqual({
      target: join(root, 'missing'),
      exists: false,
      hasAppData: false,
      entries: []
    })
    const empty = join(root, 'empty')
    mkdirSync(empty)
    expect(inspectStorageTarget(empty, root)).toMatchObject({ exists: true, hasAppData: false })
    mkdirSync(join(root, 'existing'))
    writeFile(join(root, 'existing', 'settings.json'), '{}')
    writeFile(join(root, 'existing', 'notes.txt'), 'hi')
    expect(inspectStorageTarget(join(root, 'existing'), root)).toEqual({
      target: join(root, 'existing'),
      exists: true,
      hasAppData: true,
      entries: ['settings.json']
    })
  })

  it('rejects relative paths and files as targets', () => {
    const root = tempDir()
    expect(() => inspectStorageTarget('relative/folder', root)).toThrow(StorageMoveError)
    const file = join(root, 'file')
    writeFile(file, 'x')
    expect(() => inspectStorageTarget(file, root)).toThrow(StorageMoveError)
  })
})

describe('requestStorageMove', () => {
  it('records a pending move without touching the pointer and validates overlap', () => {
    const userData = tempDir()
    const target = join(tempDir('target-'), 'nested', 'data')
    const next = requestStorageMove({
      userData,
      target,
      env: ENV,
      now: () => 1234
    })
    expect(next).toEqual({
      version: 1,
      pendingMove: {
        from: resolveStorageRoot({ userData, env: ENV }).root,
        to: target,
        kind: 'move',
        archiveTarget: false,
        requestedAt: 1234
      }
    })
    expect(readStorageBootstrap(userData)).toEqual(next)
    expect(resolveStorageRoot({ userData, env: ENV }).root).toBe(userData)
    expect(() =>
      requestStorageMove({ userData, target: join(userData, 'nested'), env: ENV })
    ).toThrow(StorageMoveError)
    expect(() => requestStorageMove({ userData, target, env: ENV })).toThrow(/already pending/)
  })

  it('requires an explicit choice for an existing app-data target', () => {
    const userData = tempDir()
    const target = tempDir('existing-')
    writeFile(join(target, 'settings.json'), '{"existing":true}')
    expect(() => requestStorageMove({ userData, target, env: ENV })).toThrow(/choose use/)
    expect(
      requestStorageMove({ userData, target, existingChoice: 'use', env: ENV }).pendingMove
    ).toMatchObject({ kind: 'adopt', archiveTarget: false })
    cancelPendingStorageMove(userData)
    expect(
      requestStorageMove({ userData, target, existingChoice: 'start-fresh', env: ENV }).pendingMove
    ).toMatchObject({ kind: 'fresh', archiveTarget: true })
    cancelPendingStorageMove(userData)
    expect(
      requestStorageMove({ userData, target, existingChoice: 'move', env: ENV }).pendingMove
    ).toMatchObject({ kind: 'move', archiveTarget: true })
    const empty = join(tempDir('empty-parent-'), 'empty')
    cancelPendingStorageMove(userData)
    expect(() =>
      requestStorageMove({ userData, target: empty, existingChoice: 'use', env: ENV })
    ).toThrow(/does not contain/)
  })

  it('rejects targets inside a junctioned or symlinked current root', () => {
    const userData = tempDir()
    const realRoot = tempDir('real-root-')
    mkdirSync(join(realRoot, 'sub'))
    const link = join(tempDir('link-parent-'), 'storage-link')
    symlinkSync(realRoot, link, process.platform === 'win32' ? 'junction' : 'dir')
    writeStorageBootstrap(userData, { version: 1, storageRoot: link })

    expect(() =>
      requestStorageMove({ userData, target: join(link, 'sub'), env: ENV })
    ).toThrow(StorageMoveError)
    expect(() =>
      requestStorageMove({ userData, target: join(link, 'new-sub'), env: ENV })
    ).toThrow(/overlap/)
  })

  it('refuses a move while the environment overrides the storage root', () => {
    const userData = tempDir()
    const target = tempDir('target-')
    expect(() =>
      requestStorageMove({
        userData,
        target,
        env: { AGENT_STORAGE_ROOT: tempDir('env-root-') }
      })
    ).toThrow(/AGENT_STORAGE_ROOT/)
  })

  it('cancels a pending move and keeps the configured root', () => {
    const userData = tempDir()
    const configured = tempDir('configured-')
    writeStorageBootstrap(userData, { version: 1, storageRoot: configured })
    const target = tempDir('target-')
    requestStorageMove({ userData, target, env: ENV })
    const cancelled = cancelPendingStorageMove(userData)
    expect(cancelled).toEqual({ version: 1, storageRoot: configured })
    expect(readStorageBootstrap(userData)).toEqual({ version: 1, storageRoot: configured })
  })
})

describe('completePendingStorageMove', () => {
  it('returns none when there is no pending move', () => {
    expect(completePendingStorageMove({ userData: tempDir(), env: ENV })).toEqual({
      status: 'none'
    })
  })

  it('copies app data to a new target, verifies it, switches the pointer and keeps the source', () => {
    const userData = makeSource()
    const target = join(tempDir('target-parent-'), 'nested', 'data')
    requestStorageMove({ userData, target, env: ENV, now: () => 1 })
    const outcome = completePendingStorageMove({ userData, env: ENV, now: () => 1000 })

    expect(outcome).toMatchObject({ status: 'moved', from: userData, to: target })
    expect(readStorageBootstrap(userData)).toEqual({ version: 1, storageRoot: target })
    expect(resolveStorageRoot({ userData, env: ENV }).root).toBe(target)
    expect(readFileSync(join(target, 'settings.json'), 'utf8')).toBe('{"version":1}')
    expect(readFileSync(join(target, 'bots', 'bots.json'), 'utf8')).toBe('[]')
    expect(existsSync(join(target, '.agent-storage.lock'))).toBe(false)
    expect(existsSync(join(target, 'harness-orchestrator.db-wal'))).toBe(false)
    expect(existsSync(join(target, 'harness-orchestrator.db-shm'))).toBe(false)
    const copied = new DatabaseSync(join(target, 'harness-orchestrator.db'), { readOnly: true })
    try {
      expect(copied.prepare('SELECT name FROM harness_rooms WHERE id = ?').get('r1')).toEqual({
        name: 'Source room'
      })
    } finally {
      copied.close()
    }
    const copiedTools = new DatabaseSync(join(target, 'tools.db'), { readOnly: true })
    try {
      expect(copiedTools.prepare('SELECT id FROM tools').get()).toEqual({ id: 't1' })
    } finally {
      copiedTools.close()
    }
    expect(existsSync(join(userData, 'settings.json'))).toBe(true)
  })

  it('adopts existing target data without copying current files', () => {
    const userData = makeSource()
    const target = tempDir('adopt-target-')
    writeFile(join(target, 'settings.json'), '{"target":true}')
    requestStorageMove({ userData, target, existingChoice: 'use', env: ENV })
    const outcome = completePendingStorageMove({ userData, env: ENV })

    expect(outcome).toEqual({ status: 'adopted', from: userData, to: target })
    expect(readStorageBootstrap(userData)).toEqual({ version: 1, storageRoot: target })
    expect(readFileSync(join(target, 'settings.json'), 'utf8')).toBe('{"target":true}')
    expect(existsSync(join(target, 'bots', 'bots.json'))).toBe(false)
    expect(readFileSync(join(userData, 'settings.json'), 'utf8')).toBe('{"version":1}')
  })

  it('starts fresh at a new target and archives existing target data when chosen', () => {
    const userData = makeSource()
    const freshTarget = join(tempDir('fresh-parent-'), 'fresh')
    requestStorageMove({ userData, target: freshTarget, existingChoice: 'start-fresh', env: ENV })
    const freshOutcome = completePendingStorageMove({ userData, env: ENV })
    expect(freshOutcome).toEqual({ status: 'fresh', from: userData, to: freshTarget })
    expect(readStorageBootstrap(userData)).toEqual({ version: 1, storageRoot: freshTarget })
    expect(readdirSync(freshTarget)).toEqual([])
    expect(existsSync(join(userData, 'settings.json'))).toBe(true)

    const secondUser = tempDir('second-user-')
    const existing = tempDir('existing-target-')
    writeFile(join(existing, 'settings.json'), '{"old":true}')
    requestStorageMove({
      userData: secondUser,
      target: existing,
      existingChoice: 'start-fresh',
      env: ENV
    })
    const outcome = completePendingStorageMove({ userData: secondUser, env: ENV, now: () => 2000 })
    expect(outcome.status).toBe('fresh')
    if (outcome.status !== 'fresh') return
    expect(outcome.archivedTarget).toBeDefined()
    expect(readFileSync(join(outcome.archivedTarget!, 'settings.json'), 'utf8')).toBe(
      '{"old":true}'
    )
    expect(existsSync(existing)).toBe(true)
    expect(readdirSync(existing)).toEqual([])
    expect(readStorageBootstrap(secondUser)).toEqual({ version: 1, storageRoot: existing })
  })

  it('moves into an existing target by archiving its data first', () => {
    const userData = makeSource()
    const target = tempDir('move-existing-')
    writeFile(join(target, 'settings.json'), '{"old":true}')
    writeFile(join(target, 'keep-notes.txt'), 'old target note')
    requestStorageMove({ userData, target, existingChoice: 'move', env: ENV })
    const outcome = completePendingStorageMove({ userData, env: ENV, now: () => 3000 })

    expect(outcome.status).toBe('moved')
    if (outcome.status !== 'moved') return
    expect(outcome.to).toBe(target)
    expect(outcome.archivedTarget).toContain('.before-move-')
    expect(readFileSync(join(outcome.archivedTarget!, 'settings.json'), 'utf8')).toBe(
      '{"old":true}'
    )
    expect(readFileSync(join(outcome.archivedTarget!, 'keep-notes.txt'), 'utf8')).toBe(
      'old target note'
    )
    expect(readFileSync(join(target, 'settings.json'), 'utf8')).toBe('{"version":1}')
    expect(existsSync(join(target, 'keep-notes.txt'))).toBe(false)
  })

  it('leaves the pointer/auth source intact when a target gains app data before the copy', () => {
    const userData = tempDir()
    writeFile(join(userData, 'bots', 'bots.json'), '[]')
    const target = tempDir('conflict-target-')
    requestStorageMove({ userData, target, env: ENV })
    writeFile(join(target, 'settings.json'), 'target-owned')
    const outcome = completePendingStorageMove({ userData, env: ENV })

    expect(outcome.status).toBe('failed')
    if (outcome.status === 'failed') expect(outcome.error).toContain('refusing to overwrite')
    expect(readFileSync(join(target, 'settings.json'), 'utf8')).toBe('target-owned')
    expect(existsSync(join(target, 'bots', 'bots.json'))).toBe(false)
    expect(readFileSync(join(userData, 'bots', 'bots.json'), 'utf8')).toBe('[]')
    expect(readStorageBootstrap(userData)?.storageRoot).toBeUndefined()
    expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
    expect(resolveStorageRoot({ userData, env: ENV }).root).toBe(userData)
  })

  it('copies only app-managed entries and leaves Electron profile files behind', () => {
    const userData = makeSource()
    writeFile(join(userData, 'Cache', 'data_0'), 'cache')
    writeFile(join(userData, 'Local Storage', 'leveldb', 'x'), 'x')
    writeFile(join(userData, 'storage.json'), '{"version":1}')
    const target = join(tempDir('profile-target-'), 'data')
    requestStorageMove({ userData, target, env: ENV })
    const outcome = completePendingStorageMove({ userData, env: ENV })

    expect(outcome.status).toBe('moved')
    expect(readFileSync(join(target, 'settings.json'), 'utf8')).toBe('{"version":1}')
    expect(existsSync(join(target, 'Cache'))).toBe(false)
    expect(existsSync(join(target, 'Local Storage'))).toBe(false)
    expect(existsSync(join(target, 'storage.json'))).toBe(false)
  })

  it('cleans partial copies when a managed entry conflicts with the target', () => {
    const source = tempDir('copy-source-')
    writeFile(join(source, 'bots', 'bots.json'), '[]')
    writeFile(join(source, 'settings.json'), '{"version":1}')
    writeFile(join(source, 'Cache', 'data_0'), 'cache')
    writeFile(join(source, 'storage.json'), '{"version":1}')
    const target = tempDir('copy-target-')
    writeFile(join(target, 'settings.json'), 'existing')

    expect(() => copyStorageTree(source, target)).toThrow(/already contains settings\.json/)
    expect(readdirSync(target)).toEqual(['settings.json'])
  })

  it('leaves the pointer intact when a source database is corrupt', () => {
    const userData = tempDir()
    writeFile(join(userData, 'settings.json'), '{"version":1}')
    writeFile(join(userData, 'harness-orchestrator.db'), 'not a database')
    const target = tempDir('unused-target-')
    requestStorageMove({ userData, target, env: ENV })
    const outcome = completePendingStorageMove({ userData, env: ENV })

    expect(outcome.status).toBe('failed')
    expect(readStorageBootstrap(userData)?.storageRoot).toBeUndefined()
    expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
    expect(resolveStorageRoot({ userData, env: ENV }).root).toBe(userData)
    expect(readFileSync(join(userData, 'settings.json'), 'utf8')).toBe('{"version":1}')
    expect(readdirSync(target)).toEqual([])
  })

  it('fails when the source folder disappeared before relaunch', () => {
    const userData = tempDir()
    const source = tempDir('missing-source-')
    writeFile(join(source, 'settings.json'), '{}')
    writeStorageBootstrap(userData, { version: 1, storageRoot: source })
    const target = join(tempDir('missing-target-'), 'new')
    requestStorageMove({ userData, target, env: ENV })
    rmSync(source, { recursive: true, force: true })

    const outcome = completePendingStorageMove({ userData, env: ENV })
    expect(outcome.status).toBe('failed')
    if (outcome.status === 'failed') expect(outcome.error).toContain('does not exist')
    expect(readStorageBootstrap(userData)?.storageRoot).toBe(source)
    expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
    expect(existsSync(target)).toBe(false)
  })

  it('adopts target data even when the old source folder is gone', () => {
    const userData = tempDir()
    const source = tempDir('gone-source-')
    writeStorageBootstrap(userData, { version: 1, storageRoot: source })
    const target = tempDir('adopt-gone-')
    writeFile(join(target, 'settings.json'), '{"target":true}')
    requestStorageMove({ userData, target, existingChoice: 'use', env: ENV })
    rmSync(source, { recursive: true, force: true })

    const outcome = completePendingStorageMove({ userData, env: ENV })
    expect(outcome).toEqual({ status: 'adopted', from: source, to: target })
    expect(readStorageBootstrap(userData)).toEqual({ version: 1, storageRoot: target })
    expect(existsSync(source)).toBe(false)
  })

  it('restores an archived existing target when the move fails', () => {
    const userData = tempDir()
    writeFile(join(userData, 'settings.json'), '{"version":1}')
    writeFile(join(userData, 'harness-orchestrator.db'), 'not a database')
    const parent = tempDir('archive-rollback-')
    const target = join(parent, 'existing')
    writeFile(join(target, 'settings.json'), '{"target":true}')
    requestStorageMove({ userData, target, existingChoice: 'move', env: ENV })
    const outcome = completePendingStorageMove({ userData, env: ENV })

    expect(outcome.status).toBe('failed')
    expect(readFileSync(join(target, 'settings.json'), 'utf8')).toBe('{"target":true}')
    expect(readdirSync(parent)).toEqual(['existing'])
    expect(readStorageBootstrap(userData)?.storageRoot).toBeUndefined()
    expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
  })

  it('refuses to adopt a target whose app database fails verification', () => {
    const userData = makeSource()
    const target = tempDir('corrupt-adopt-')
    writeFile(join(target, 'settings.json'), '{"target":true}')
    writeFile(join(target, 'harness-orchestrator.db'), 'not a database')
    requestStorageMove({ userData, target, existingChoice: 'use', env: ENV })
    const outcome = completePendingStorageMove({ userData, env: ENV })

    expect(outcome.status).toBe('failed')
    expect(readStorageBootstrap(userData)?.storageRoot).toBeUndefined()
    expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
    expect(readFileSync(join(target, 'settings.json'), 'utf8')).toBe('{"target":true}')
    expect(resolveStorageRoot({ userData, env: ENV }).root).toBe(userData)
  })

  it('refuses a fresh target that cannot be created without switching the pointer', () => {
    const userData = tempDir()
    const blocker = join(tempDir('blocker-parent-'), 'blocker')
    writeFile(blocker, 'file')
    const target = join(blocker, 'child')
    requestStorageMove({ userData, target, existingChoice: 'start-fresh', env: ENV })
    const outcome = completePendingStorageMove({ userData, env: ENV })

    expect(outcome.status).toBe('failed')
    expect(readStorageBootstrap(userData)?.storageRoot).toBeUndefined()
    expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
  })

  it('refuses to copy a source root owned by another live process', () => {
    const userData = makeSource()
    const target = tempDir('locked-target-')
    requestStorageMove({ userData, target, env: ENV })
    const release = acquireStorageLock(userData)
    try {
      const outcome = completePendingStorageMove({ userData, env: ENV })
      expect(outcome.status).toBe('failed')
      if (outcome.status === 'failed') expect(outcome.error).toMatch(/already in use/)
      expect(readStorageBootstrap(userData)?.storageRoot).toBeUndefined()
      expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
    } finally {
      release()
    }
  })

  it('refuses to adopt or move onto a target owned by another live process', () => {
    const userData = makeSource()
    const target = tempDir('busy-target-')
    const release = acquireStorageLock(target)
    try {
      requestStorageMove({ userData, target, env: ENV })
      const outcome = completePendingStorageMove({ userData, env: ENV })
      expect(outcome.status).toBe('failed')
      if (outcome.status === 'failed') expect(outcome.error).toMatch(/already in use/)
      expect(readStorageBootstrap(userData)?.storageRoot).toBeUndefined()
      expect(readStorageBootstrap(userData)?.pendingMove).toBeDefined()
      expect(existsSync(join(target, '.agent-storage.lock'))).toBe(true)
    } finally {
      release()
    }
  })
})
