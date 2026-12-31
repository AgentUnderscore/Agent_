import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { StorageService } from './storage-service'
import { writeStorageBootstrap } from './storage-root'

const dirs: string[] = []
const ENV = {}

function tempDir(label = 'storage-service-'): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), label)))
  dirs.push(dir)
  return dir
}

function writeFile(file: string, text: string): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text, 'utf8')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('StorageService', () => {
  it('reports the default location and no pending move', () => {
    const userData = tempDir('userdata-')
    const service = new StorageService({ storageRoot: userData, userData, env: ENV })
    expect(service.info()).toEqual({
      current: userData,
      defaultRoot: userData,
      source: 'default',
      pendingMove: null
    })
  })

  it('reports a custom bootstrap root and its pending move', () => {
    const userData = tempDir('userdata-')
    const custom = tempDir('custom-')
    const target = tempDir('target-')
    writeStorageBootstrap(userData, {
      version: 1,
      storageRoot: custom,
      pendingMove: {
        from: custom,
        to: target,
        kind: 'move',
        archiveTarget: false,
        requestedAt: 7
      }
    })
    const service = new StorageService({ storageRoot: custom, userData, env: ENV })
    expect(service.info()).toMatchObject({
      current: custom,
      defaultRoot: userData,
      source: 'bootstrap',
      pendingMove: { from: custom, to: target, kind: 'move', requestedAt: 7 }
    })
  })

  it('reports the environment override and refuses to request a move under it', () => {
    const userData = tempDir('userdata-')
    const envRoot = tempDir('env-root-')
    const target = tempDir('target-')
    const service = new StorageService({
      storageRoot: envRoot,
      userData,
      env: { AGENT_STORAGE_ROOT: envRoot }
    })
    expect(service.info()).toMatchObject({ current: envRoot, source: 'env' })
    expect(() => service.requestMove({ target })).toThrow(/AGENT_STORAGE_ROOT/)
  })

  it('inspects a candidate folder for existing app data', () => {
    const userData = tempDir('userdata-')
    const target = tempDir('existing-')
    writeFile(join(target, 'settings.json'), '{}')
    const service = new StorageService({ storageRoot: userData, userData, env: ENV })
    expect(service.inspectTarget(target)).toEqual({
      target,
      exists: true,
      hasAppData: true,
      entries: ['settings.json']
    })
    expect(service.inspectTarget(join(target, 'missing'))).toMatchObject({
      exists: false,
      hasAppData: false
    })
  })

  it('records a pending move into an empty folder and reflects it in info', () => {
    const userData = tempDir('userdata-')
    const target = join(tempDir('parent-'), 'nested')
    const service = new StorageService({
      storageRoot: userData,
      userData,
      env: ENV,
      now: () => 42
    })
    const info = service.requestMove({ target })
    expect(info.pendingMove).toEqual({
      from: userData,
      to: target,
      kind: 'move',
      archiveTarget: false,
      requestedAt: 42
    })
    expect(info.current).toBe(userData)
    expect(() => service.requestMove({ target: tempDir('other-') })).toThrow(/already pending/)
  })

  it('requires an explicit choice for a target with app data and maps each choice', () => {
    const userData = tempDir('userdata-')
    const target = tempDir('occupied-')
    writeFile(join(target, 'settings.json'), '{}')
    const service = new StorageService({ storageRoot: userData, userData, env: ENV })
    expect(() => service.requestMove({ target })).toThrow(/choose use, start-fresh, or move/)

    expect(service.requestMove({ target, existingChoice: 'use' }).pendingMove).toMatchObject({
      kind: 'adopt',
      archiveTarget: false
    })
    expect(service.cancelMove().pendingMove).toBeNull()
    expect(
      service.requestMove({ target, existingChoice: 'start-fresh' }).pendingMove
    ).toMatchObject({ kind: 'fresh', archiveTarget: true })
    expect(service.cancelMove().pendingMove).toBeNull()
    expect(service.requestMove({ target, existingChoice: 'move' }).pendingMove).toMatchObject({
      kind: 'move',
      archiveTarget: true
    })
  })

  it('rejects overlapping targets and clears a pending move on cancel', () => {
    const userData = tempDir('userdata-')
    const service = new StorageService({ storageRoot: userData, userData, env: ENV })
    expect(() =>
      service.requestMove({ target: join(userData, 'nested') })
    ).toThrow(/overlap/)
    const target = tempDir('target-')
    service.requestMove({ target })
    const cancelled = service.cancelMove()
    expect(cancelled.pendingMove).toBeNull()
    expect(cancelled.current).toBe(userData)
    expect(service.cancelMove().pendingMove).toBeNull()
  })
})
