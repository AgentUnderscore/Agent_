import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openAppDatabase } from './database'
import type { SecretCipher } from './secret-cipher'
import { A2A_TOKEN_SECRET_KEY, SecretStore } from './secrets'

const dirs: string[] = []

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'app-secrets-'))
  dirs.push(dir)
  return join(dir, 'app.db')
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

describe('SecretStore', () => {
  it('persists ciphertext in the app DB and decrypts it across reopen', async () => {
    const file = tempFile()
    const firstDb = openAppDatabase(file)
    const first = new SecretStore(firstDb.db, new FakeCipher(), () => 123)
    await first.set(A2A_TOKEN_SECRET_KEY, 'super-secret-token')

    expect(await first.get(A2A_TOKEN_SECRET_KEY)).toBe('super-secret-token')
    expect(await first.has(A2A_TOKEN_SECRET_KEY)).toBe(true)
    expect(await first.isPersisted(A2A_TOKEN_SECRET_KEY)).toBe(true)
    expect(await first.listKeys()).toEqual([A2A_TOKEN_SECRET_KEY])
    const row = firstDb.db.prepare('SELECT cipher, updated_at FROM secrets').get() as {
      cipher: string
      updated_at: number
    }
    expect(row.cipher).not.toContain('super-secret-token')
    expect(row.updated_at).toBe(123)
    firstDb.close()

    const reopenedDb = openAppDatabase(file)
    const reopened = new SecretStore(reopenedDb.db, new FakeCipher())
    expect(await reopened.get(A2A_TOKEN_SECRET_KEY)).toBe('super-secret-token')
    reopenedDb.close()
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        expect(readFileSync(`${file}${suffix}`).toString('utf8')).not.toContain(
          'super-secret-token'
        )
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  })

  it('keeps secrets in memory only when the keychain is unavailable', async () => {
    const database = openAppDatabase(':memory:')
    const store = new SecretStore(database.db, new FakeCipher(false))
    expect(await store.available()).toBe(false)
    await store.set('memory.key', 'value')
    expect(await store.get('memory.key')).toBe('value')
    expect(await store.has('memory.key')).toBe(true)
    expect(await store.isPersisted('memory.key')).toBe(false)
    expect(await store.listKeys()).toEqual(['memory.key'])

    const other = new SecretStore(database.db, new FakeCipher(false))
    expect(await other.get('memory.key')).toBeNull()
    database.close()
  })

  it('reports a memory replacement over an old encrypted row as not persisted', async () => {
    const database = openAppDatabase(':memory:')
    const stored = new SecretStore(database.db, new FakeCipher())
    await stored.set('key', 'old-encrypted')
    const fallback = new SecretStore(database.db, new FakeCipher(false))
    await fallback.set('key', 'session-only')
    expect(await fallback.get('key')).toBe('session-only')
    expect(await fallback.isPersisted('key')).toBe(false)

    const reopened = new SecretStore(database.db, new FakeCipher())
    expect(await reopened.get('key')).toBeNull()
    expect(await reopened.isPersisted('key')).toBe(false)
    database.close()
  })

  it('replaces and deletes encrypted values', async () => {
    const database = openAppDatabase(':memory:')
    const store = new SecretStore(database.db, new FakeCipher(), () => 7)
    await store.set('a', 'one')
    await store.set('b', 'two')
    await store.set('a', 'three')
    expect(await store.get('a')).toBe('three')
    expect(await store.listKeys()).toEqual(['a', 'b'])
    await store.delete('a')
    expect(await store.get('a')).toBeNull()
    expect(await store.isPersisted('a')).toBe(false)
    expect(await store.listKeys()).toEqual(['b'])
    await expect(store.set('   ', 'x')).rejects.toThrow(/key/)
    database.close()
  })
})
