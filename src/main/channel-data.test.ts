import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LEGACY_DATA_FOLDER, migrateLegacyDataFolder } from './channel-data'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function tempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'channel-data-'))
  roots.push(root)
  return root
}

describe('migrateLegacyDataFolder', () => {
  it('moves the legacy folder and its files to the channel data target', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    await mkdir(join(legacy, 'chats'), { recursive: true })
    await writeFile(join(legacy, 'settings.json'), '{"keepRunningInTray":true}', 'utf8')
    await writeFile(join(legacy, 'chats', 'one.json'), '{"id":"one"}', 'utf8')
    const target = join(appData, 'agent-underscore')

    expect(migrateLegacyDataFolder(appData, target)).toBe(true)

    expect(existsSync(legacy)).toBe(false)
    expect(await readFile(join(target, 'settings.json'), 'utf8')).toBe('{"keepRunningInTray":true}')
    expect(await readFile(join(target, 'chats', 'one.json'), 'utf8')).toBe('{"id":"one"}')
  })

  it('does nothing when the target folder already exists', async () => {
    const appData = await tempDir()
    const legacy = join(appData, LEGACY_DATA_FOLDER)
    const target = join(appData, 'agent-underscore')
    await mkdir(legacy, { recursive: true })
    await mkdir(target, { recursive: true })
    await writeFile(join(legacy, 'old.txt'), 'old', 'utf8')
    await writeFile(join(target, 'new.txt'), 'new', 'utf8')

    expect(migrateLegacyDataFolder(appData, target)).toBe(false)

    expect(await readFile(join(legacy, 'old.txt'), 'utf8')).toBe('old')
    expect(existsSync(join(target, 'old.txt'))).toBe(false)
    expect(await readFile(join(target, 'new.txt'), 'utf8')).toBe('new')
  })

  it('does nothing when the legacy folder is absent', async () => {
    const appData = await tempDir()
    const target = join(appData, 'agent-underscore')

    expect(migrateLegacyDataFolder(appData, target)).toBe(false)
    expect(existsSync(target)).toBe(false)
  })
})
