import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAppDatabase, type AppDatabase } from './database'
import {
  MCP_SECRETS_MIGRATION_SOURCE,
  migrateLegacyMcpSecrets
} from './mcp-secrets-migration'
import type { SecretCipher } from './secret-cipher'
import { SecretStore } from './secrets'

const dirs: string[] = []
const dbs: AppDatabase[] = []

afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

class FakeCipher implements SecretCipher {
  constructor(private readonly enabled = true) {}

  async available(): Promise<boolean> {
    return this.enabled
  }

  async encrypt(text: string): Promise<Buffer> {
    return Buffer.from(`enc:${Buffer.from(text, 'utf8').toString('base64')}`, 'utf8')
  }

  async decrypt(data: Buffer): Promise<string> {
    const value = data.toString('utf8')
    if (!value.startsWith('enc:')) throw new Error('not ciphertext')
    return Buffer.from(value.slice(4), 'base64').toString('utf8')
  }
}

function setup(settings?: unknown): {
  file: string
  db: AppDatabase
  secrets: SecretStore
} {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-secrets-migration-'))
  dirs.push(dir)
  const file = join(dir, 'settings.json')
  if (settings !== undefined) writeFileSync(file, JSON.stringify(settings), 'utf8')
  const db = openAppDatabase(':memory:')
  dbs.push(db)
  return { file, db, secrets: new SecretStore(db.db, new FakeCipher()) }
}

function legacySettings(): unknown {
  return {
    version: 1,
    modules: { browser: false },
    mcpServers: [
      {
        name: 'files',
        transport: 'local',
        command: 'files-mcp',
        environment: { FILES_TOKEN: 'secret-env', EMPTY_VALUE: '' },
        enabled: true
      },
      {
        name: 'api',
        transport: 'remote',
        url: 'https://api.example/mcp',
        headers: { 'X-API-Key': 'secret-header' },
        enabled: true
      },
      {
        name: 'clean',
        transport: 'remote',
        url: 'https://clean.example/mcp',
        environment: ['ALREADY_NAME'],
        enabled: true
      }
    ]
  }
}

describe('migrateLegacyMcpSecrets', () => {
  it('moves plaintext env and headers into SecretStore and strips settings.json', async () => {
    const { file, db, secrets } = setup(legacySettings())
    const spies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
    ]

    const migrated = await migrateLegacyMcpSecrets({
      settingsFile: file,
      secrets,
      db: db.db,
      now: () => 42
    })
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
      spy.mockRestore()
    }

    expect(migrated).toBe(true)
    const written = JSON.parse(readFileSync(file, 'utf8')) as {
      modules: Record<string, boolean>
      mcpServers: Array<Record<string, unknown>>
    }
    expect(written.modules).toEqual({ browser: false })
    expect(written.mcpServers[0]).toMatchObject({
      name: 'files',
      environment: ['FILES_TOKEN', 'EMPTY_VALUE']
    })
    expect(written.mcpServers[1]).toMatchObject({
      name: 'api',
      headers: ['X-API-Key']
    })
    expect(written.mcpServers[2]).toMatchObject({ environment: ['ALREADY_NAME'] })
    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain('secret-env')
    expect(text).not.toContain('secret-header')
    expect(await secrets.get('mcp:files:env:FILES_TOKEN')).toBe('secret-env')
    expect(await secrets.get('mcp:files:env:EMPTY_VALUE')).toBe('')
    expect(await secrets.get('mcp:api:header:X-API-Key')).toBe('secret-header')
    expect(
      db.db
        .prepare('SELECT imported_at FROM legacy_imports WHERE source = ?')
        .get(MCP_SECRETS_MIGRATION_SOURCE)
    ).toEqual({ imported_at: 42 })
  })

  it('is idempotent after the marker is recorded', async () => {
    const { file, db, secrets } = setup(legacySettings())
    const set = vi.spyOn(secrets, 'set')
    await migrateLegacyMcpSecrets({ settingsFile: file, secrets, db: db.db })
    const content = readFileSync(file, 'utf8')
    set.mockClear()

    const again = await migrateLegacyMcpSecrets({ settingsFile: file, secrets, db: db.db })

    expect(again).toBe(false)
    expect(set).not.toHaveBeenCalled()
    expect(readFileSync(file, 'utf8')).toBe(content)
  })

  it('strips plaintext even when no keychain is available, keeping memory-only values', async () => {
    const { file, db } = setup(legacySettings())
    const fallback = new SecretStore(db.db, new FakeCipher(false))

    await migrateLegacyMcpSecrets({ settingsFile: file, secrets: fallback, db: db.db })

    expect(readFileSync(file, 'utf8')).not.toContain('secret-env')
    expect(await fallback.get('mcp:files:env:FILES_TOKEN')).toBe('secret-env')
    const reopened = new SecretStore(db.db, new FakeCipher())
    expect(await reopened.get('mcp:files:env:FILES_TOKEN')).toBeNull()
  })

  it('strips plaintext from a malformed nameless server entry', async () => {
    const { file, db, secrets } = setup({
      version: 1,
      modules: {},
      mcpServers: [
        {
          transport: 'local',
          command: 'files-mcp',
          environment: { FILES_TOKEN: 'nameless-secret' },
          enabled: true
        }
      ]
    })

    await migrateLegacyMcpSecrets({ settingsFile: file, secrets, db: db.db })

    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain('nameless-secret')
    const written = JSON.parse(text) as { mcpServers: Array<Record<string, unknown>> }
    expect(written.mcpServers[0]).not.toHaveProperty('environment')
  })

  it('records the marker for a missing file without creating one', async () => {
    const { file, db, secrets } = setup()

    const migrated = await migrateLegacyMcpSecrets({ settingsFile: file, secrets, db: db.db })

    expect(migrated).toBe(false)
    expect(existsSync(file)).toBe(false)
    expect(
      db.db
        .prepare('SELECT 1 AS present FROM legacy_imports WHERE source = ?')
        .get(MCP_SECRETS_MIGRATION_SOURCE)
    ).toEqual({ present: 1 })
  })

  it('skips an unreadable file without recording the marker so it retries', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcp-secrets-migration-'))
    dirs.push(dir)
    const file = join(dir, 'settings.json')
    writeFileSync(file, '{ not json', 'utf8')
    const db = openAppDatabase(':memory:')
    dbs.push(db)
    const secrets = new SecretStore(db.db, new FakeCipher())
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const migrated = await migrateLegacyMcpSecrets({ settingsFile: file, secrets, db: db.db })

    expect(migrated).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(
      db.db
        .prepare('SELECT 1 AS present FROM legacy_imports WHERE source = ?')
        .get(MCP_SECRETS_MIGRATION_SOURCE)
    ).toBeUndefined()
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
    warn.mockRestore()
  })
})
