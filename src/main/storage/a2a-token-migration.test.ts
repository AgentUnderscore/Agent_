import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openAppDatabase } from './database'
import {
  A2A_TOKEN_MIGRATION_SOURCE,
  migrateLegacyA2aToken
} from './a2a-token-migration'
import type { SecretCipher } from './secret-cipher'
import { A2A_TOKEN_SECRET_KEY, SecretStore } from './secrets'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'a2a-token-migration-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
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

function marker(database: ReturnType<typeof openAppDatabase>): boolean {
  return (
    database.db
      .prepare('SELECT 1 AS present FROM legacy_imports WHERE source = ?')
      .get(A2A_TOKEN_MIGRATION_SOURCE) !== undefined
  )
}

describe('migrateLegacyA2aToken', () => {
  it('moves the legacy plaintext token into encrypted secrets and strips settings.json', async () => {
    const dir = tempDir()
    const settingsFile = join(dir, 'settings.json')
    writeFileSync(
      settingsFile,
      JSON.stringify({
        version: 1,
        modules: { chat: true },
        a2aServer: { enabled: true, mode: 'lan', token: '  legacy-token-value  ', exposures: [] }
      }),
      'utf8'
    )
    const database = openAppDatabase(join(dir, 'app.db'))
    const secrets = new SecretStore(database.db, new FakeCipher(), () => 10)

    await expect(
      migrateLegacyA2aToken({ settingsFile, secrets, db: database.db, now: () => 20 })
    ).resolves.toBe(true)

    expect(await secrets.get(A2A_TOKEN_SECRET_KEY)).toBe('legacy-token-value')
    expect(await secrets.isPersisted(A2A_TOKEN_SECRET_KEY)).toBe(true)
    expect(marker(database)).toBe(true)
    const rewritten = readFileSync(settingsFile, 'utf8')
    expect(rewritten).not.toContain('legacy-token-value')
    expect(JSON.parse(rewritten)).toEqual({
      version: 1,
      modules: { chat: true },
      a2aServer: { enabled: true, mode: 'lan', exposures: [] }
    })
    const row = database.db.prepare('SELECT cipher FROM secrets').get() as { cipher: string }
    expect(row.cipher).not.toContain('legacy-token-value')

    await secrets.set(A2A_TOKEN_SECRET_KEY, 'newer-token')
    await expect(
      migrateLegacyA2aToken({ settingsFile, secrets, db: database.db })
    ).resolves.toBe(false)
    expect(await secrets.get(A2A_TOKEN_SECRET_KEY)).toBe('newer-token')
    database.close()
  })

  it('strips the token but keeps it in memory only when no keychain is available', async () => {
    const dir = tempDir()
    const settingsFile = join(dir, 'settings.json')
    writeFileSync(
      settingsFile,
      JSON.stringify({ version: 1, a2aServer: { enabled: true, mode: 'lan', token: 'memory-token' } }),
      'utf8'
    )
    const database = openAppDatabase(join(dir, 'app.db'))
    const secrets = new SecretStore(database.db, new FakeCipher(false))

    await expect(migrateLegacyA2aToken({ settingsFile, secrets, db: database.db })).resolves.toBe(
      true
    )
    expect(await secrets.get(A2A_TOKEN_SECRET_KEY)).toBe('memory-token')
    expect(await secrets.isPersisted(A2A_TOKEN_SECRET_KEY)).toBe(false)
    expect(readFileSync(settingsFile, 'utf8')).not.toContain('memory-token')
    expect(
      database.db.prepare('SELECT COUNT(*) AS count FROM secrets').get()
    ).toEqual({ count: 0 })

    const afterRestart = new SecretStore(database.db, new FakeCipher(false))
    expect(await afterRestart.get(A2A_TOKEN_SECRET_KEY)).toBeNull()
    database.close()
  })

  it('records the marker for an absent or token-free settings file', async () => {
    const dir = tempDir()
    const settingsFile = join(dir, 'settings.json')
    const database = openAppDatabase(join(dir, 'app.db'))
    const secrets = new SecretStore(database.db, new FakeCipher())

    await expect(
      migrateLegacyA2aToken({ settingsFile, secrets, db: database.db })
    ).resolves.toBe(false)
    expect(marker(database)).toBe(true)

    const other = openAppDatabase(join(dir, 'other.db'))
    writeFileSync(settingsFile, JSON.stringify({ version: 1, a2aServer: { enabled: false } }), 'utf8')
    await expect(
      migrateLegacyA2aToken({ settingsFile, secrets, db: other.db })
    ).resolves.toBe(false)
    expect(marker(other)).toBe(true)
    expect(await secrets.listKeys()).toEqual([])
    database.close()
    other.close()
  })

  it('leaves a malformed settings file untouched and does not mark it', async () => {
    const dir = tempDir()
    const settingsFile = join(dir, 'settings.json')
    writeFileSync(settingsFile, '{not json', 'utf8')
    const database = openAppDatabase(join(dir, 'app.db'))
    const secrets = new SecretStore(database.db, new FakeCipher())

    await expect(migrateLegacyA2aToken({ settingsFile, secrets, db: database.db })).resolves.toBe(
      false
    )
    expect(readFileSync(settingsFile, 'utf8')).toBe('{not json')
    expect(marker(database)).toBe(false)
    database.close()
  })
})
