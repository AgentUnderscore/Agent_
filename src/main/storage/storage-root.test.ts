import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  readStorageBootstrap,
  resolveStorageRoot,
  STORAGE_ROOT_ENV,
  storageBootstrapPath,
  StorageLocationError,
  writeStorageBootstrap
} from './storage-root'

const dirs: string[] = []

function tempDir(label = 'storage-root-'): string {
  const dir = mkdtempSync(join(tmpdir(), label))
  dirs.push(dir)
  return dir
}

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...sourceFiles(path))
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) files.push(path)
  }
  return files
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('resolveStorageRoot', () => {
  it('defaults to the channel userData folder when no bootstrap or env exists', () => {
    const userData = tempDir()
    const resolved = resolveStorageRoot({ userData, env: {} })
    expect(resolved).toEqual({
      root: resolve(userData),
      source: 'default',
      bootstrapPath: storageBootstrapPath(userData)
    })
    expect(existsSync(storageBootstrapPath(userData))).toBe(false)
    expect(readdirSync(userData)).toEqual([])
  })

  it('reads a configured root from storage.json', () => {
    const userData = tempDir()
    const custom = join(tempDir('custom-root-'), 'nested', 'data')
    writeStorageBootstrap(userData, { version: 1, storageRoot: custom })
    const resolved = resolveStorageRoot({ userData, env: {} })
    expect(resolved.root).toBe(resolve(custom))
    expect(resolved.source).toBe('bootstrap')
  })

  it('prefers the environment override over the bootstrap file', () => {
    const userData = tempDir()
    const fromBootstrap = tempDir('bootstrap-root-')
    const fromEnv = tempDir('env-root-')
    writeStorageBootstrap(userData, { version: 1, storageRoot: fromBootstrap })
    const resolved = resolveStorageRoot({
      userData,
      env: { [STORAGE_ROOT_ENV]: fromEnv }
    })
    expect(resolved.root).toBe(resolve(fromEnv))
    expect(resolved.source).toBe('env')
  })

  it('ignores an empty environment override and falls back to bootstrap', () => {
    const userData = tempDir()
    const fromBootstrap = tempDir('bootstrap-root-')
    writeStorageBootstrap(userData, { version: 1, storageRoot: fromBootstrap })
    const resolved = resolveStorageRoot({
      userData,
      env: { [STORAGE_ROOT_ENV]: '   ' }
    })
    expect(resolved.root).toBe(resolve(fromBootstrap))
    expect(resolved.source).toBe('bootstrap')
  })

  it('lets the environment override win even when the bootstrap file is malformed', () => {
    const userData = tempDir()
    const fromEnv = tempDir('env-root-')
    writeFileSync(storageBootstrapPath(userData), '{not json', 'utf8')
    const resolved = resolveStorageRoot({ userData, env: { [STORAGE_ROOT_ENV]: fromEnv } })
    expect(resolved.root).toBe(resolve(fromEnv))
    expect(resolved.source).toBe('env')
  })

  it('expands a leading tilde against the injected home directory', () => {
    const userData = tempDir()
    const home = tempDir('home-')
    const resolved = resolveStorageRoot({
      userData,
      env: { [STORAGE_ROOT_ENV]: '~/agent-data' },
      homeDir: home
    })
    const expected = resolve(join(home, 'agent-data'))
    expect(resolved.root).toBe(expected)
    expect(statSync(expected).isDirectory()).toBe(true)
  })

  it('fails closed for malformed or invalid bootstrap files', () => {
    const userData = tempDir()
    writeFileSync(storageBootstrapPath(userData), '{not json', 'utf8')
    expect(() => resolveStorageRoot({ userData, env: {} })).toThrow(StorageLocationError)
    writeFileSync(storageBootstrapPath(userData), JSON.stringify({ version: 2 }), 'utf8')
    expect(() => resolveStorageRoot({ userData, env: {} })).toThrow(StorageLocationError)
  })

  it('fails closed when the configured path cannot be created', () => {
    const userData = tempDir()
    const blocker = join(userData, 'blocker')
    writeFileSync(blocker, 'x', 'utf8')
    expect(() =>
      resolveStorageRoot({
        userData,
        env: { [STORAGE_ROOT_ENV]: join(blocker, 'child') }
      })
    ).toThrow(StorageLocationError)
  })

  it('fails closed for relative or non-directory storage locations', () => {
    const userData = tempDir()
    expect(() =>
      resolveStorageRoot({ userData, env: { [STORAGE_ROOT_ENV]: 'relative/path' } })
    ).toThrow(StorageLocationError)
    const file = join(userData, 'not-a-dir')
    writeFileSync(file, 'x', 'utf8')
    expect(() =>
      resolveStorageRoot({ userData, env: { [STORAGE_ROOT_ENV]: file } })
    ).toThrow(StorageLocationError)
  })

  it('writes and reads the bootstrap pointer atomically', () => {
    const userData = tempDir()
    const root = tempDir('tilde-root-')
    const nested = join(root, 'x')
    writeStorageBootstrap(userData, { version: 1, storageRoot: nested })
    expect(JSON.parse(readFileSync(storageBootstrapPath(userData), 'utf8'))).toEqual({
      version: 1,
      storageRoot: nested
    })
    expect(readStorageBootstrap(userData)).toEqual({ version: 1, storageRoot: nested })
  })
})

describe('storage-root routing', () => {
  it('keeps main-process code free of hard-coded userData paths', () => {
    const mainDir = fileURLToPath(new URL('..', import.meta.url))
    const offenders = sourceFiles(mainDir).filter((file) =>
      /getPath\(\s*['"]userData['"]\s*\)/.test(readFileSync(file, 'utf8'))
    )
    expect(offenders).toEqual([])
  })
})
