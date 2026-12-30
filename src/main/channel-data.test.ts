import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEGACY_DATA_FOLDER, migrateLegacyDataFolder } from './channel-data'

const fsControl = vi.hoisted(() => ({
  failFirstRename: false,
  failCopy: false,
  renameCalls: [] as Array<{ from: string; to: string }>
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    renameSync: vi.fn((from: string, to: string) => {
      fsControl.renameCalls.push({ from, to })
      if (fsControl.failFirstRename) {
        fsControl.failFirstRename = false
        throw new Error('rename failed')
      }
      actual.renameSync(from, to)
    }),
    cpSync: vi.fn((from: string, to: string, options?: Parameters<typeof actual.cpSync>[2]) => {
      actual.cpSync(from, to, options)
      if (fsControl.failCopy) throw new Error('copy failed')
    })
  }
})

const roots: string[] = []

beforeEach(() => {
  fsControl.failFirstRename = false
  fsControl.failCopy = false
  fsControl.renameCalls.length = 0
})

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'channel-data-'))
  roots.push(root)
  return root
}

function stagingPath(target: string): string {
  return `${target}.migrating-${process.pid}`
}

describe('migrateLegacyDataFolder', () => {
  it('moves the legacy folder and its files to the channel data target', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    await mkdir(join(legacy, 'chats'), { recursive: true })
    await writeFile(join(legacy, 'settings.json'), '{"keepRunningInTray":true}', 'utf8')
    await writeFile(join(legacy, 'chats', 'one.json'), '{"id":"one"}', 'utf8')
    const target = join(appData, 'agent-underscore')

    expect(migrateLegacyDataFolder(appData, target)).toBe('migrated')

    expect(existsSync(legacy)).toBe(false)
    expect(await readFile(join(target, 'settings.json'), 'utf8')).toBe('{"keepRunningInTray":true}')
    expect(await readFile(join(target, 'chats', 'one.json'), 'utf8')).toBe('{"id":"one"}')
  })

  it('falls back to a staged copy when renaming the legacy folder fails', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    await mkdir(join(legacy, 'chats'), { recursive: true })
    await writeFile(join(legacy, 'settings.json'), '{"keepRunningInTray":true}', 'utf8')
    await writeFile(join(legacy, 'chats', 'one.json'), '{"id":"one"}', 'utf8')
    const target = join(appData, 'agent-underscore')
    const staging = stagingPath(target)
    fsControl.failFirstRename = true

    expect(migrateLegacyDataFolder(appData, target)).toBe('migrated')

    expect(existsSync(legacy)).toBe(true)
    expect(existsSync(staging)).toBe(false)
    expect(await readFile(join(target, 'settings.json'), 'utf8')).toBe('{"keepRunningInTray":true}')
    expect(await readFile(join(target, 'chats', 'one.json'), 'utf8')).toBe('{"id":"one"}')
    expect(fsControl.renameCalls).toEqual([
      { from: legacy, to: target },
      { from: staging, to: target }
    ])
  })

  it('cleans up staging and leaves the legacy folder when the fallback copy fails', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    await mkdir(legacy, { recursive: true })
    await writeFile(join(legacy, 'settings.json'), '{"keepRunningInTray":true}', 'utf8')
    const target = join(appData, 'agent-underscore')
    const staging = stagingPath(target)
    fsControl.failFirstRename = true
    fsControl.failCopy = true

    expect(migrateLegacyDataFolder(appData, target)).toBe('failed')

    expect(existsSync(target)).toBe(false)
    expect(existsSync(staging)).toBe(false)
    expect(await readFile(join(legacy, 'settings.json'), 'utf8')).toBe('{"keepRunningInTray":true}')
  })

  it('retries migration when an empty target folder already exists', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    await mkdir(legacy, { recursive: true })
    await writeFile(join(legacy, 'settings.json'), '{"keepRunningInTray":true}', 'utf8')
    const target = join(appData, 'agent-underscore')
    await mkdir(target, { recursive: true })

    expect(migrateLegacyDataFolder(appData, target)).toBe('migrated')

    expect(existsSync(legacy)).toBe(false)
    expect(await readFile(join(target, 'settings.json'), 'utf8')).toBe('{"keepRunningInTray":true}')
  })

  it('retries after a failed migration when an empty target exists on the next launch', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    await mkdir(legacy, { recursive: true })
    await writeFile(join(legacy, 'settings.json'), '{"keepRunningInTray":true}', 'utf8')
    const target = join(appData, 'agent-underscore')
    const staging = stagingPath(target)
    fsControl.failFirstRename = true
    fsControl.failCopy = true

    expect(migrateLegacyDataFolder(appData, target)).toBe('failed')
    expect(existsSync(target)).toBe(false)
    expect(existsSync(staging)).toBe(false)

    await mkdir(target, { recursive: true })
    fsControl.failFirstRename = false
    fsControl.failCopy = false

    expect(migrateLegacyDataFolder(appData, target)).toBe('migrated')
    expect(existsSync(legacy)).toBe(false)
    expect(existsSync(staging)).toBe(false)
    expect(await readFile(join(target, 'settings.json'), 'utf8')).toBe('{"keepRunningInTray":true}')
  })

  it('does nothing when the target folder already exists and is non-empty', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    const target = join(appData, 'agent-underscore')
    await mkdir(legacy, { recursive: true })
    await mkdir(target, { recursive: true })
    await writeFile(join(legacy, 'old.txt'), 'old', 'utf8')
    await writeFile(join(target, 'new.txt'), 'new', 'utf8')

    expect(migrateLegacyDataFolder(appData, target)).toBe('skipped')

    expect(await readFile(join(legacy, 'old.txt'), 'utf8')).toBe('old')
    expect(existsSync(join(target, 'old.txt'))).toBe(false)
    expect(await readFile(join(target, 'new.txt'), 'utf8')).toBe('new')
  })

  it('does nothing when the legacy folder is absent', async () => {
    const appData = await tempDir()
    const target = join(appData, 'agent-underscore')

    expect(migrateLegacyDataFolder(appData, target)).toBe('skipped')
    expect(existsSync(target)).toBe(false)
  })
})
