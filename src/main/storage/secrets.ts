import type { DatabaseSync } from 'node:sqlite'
import type { SecretCipher } from './secret-cipher'

/** Named secret keys owned by the app; values never leave the main process. */
export const A2A_TOKEN_SECRET_KEY = 'a2a.token'

interface SecretRow {
  cipher: string
}

/**
 * When to use: main-process features need arbitrary named secrets (A2A token,
 * future MCP env/headers) encrypted with the OS keychain and stored in the app
 * database. When the keychain is unavailable values stay in memory only.
 */
export class SecretStore {
  private readonly memory = new Map<string, string>()

  constructor(
    private readonly db: DatabaseSync,
    private readonly cipher: SecretCipher,
    private readonly now: () => number = Date.now
  ) {}

  /** Whether the OS keychain cipher can persist secrets in this run. */
  async available(): Promise<boolean> {
    try {
      return await this.cipher.available()
    } catch {
      return false
    }
  }

  /** Decrypt one secret on demand; null when absent, unreadable or memory-only. */
  async get(key: string): Promise<string | null> {
    const cached = this.memory.get(key)
    if (cached !== undefined) return cached
    const row = this.db.prepare('SELECT cipher FROM secrets WHERE key = ?').get(key) as
      | SecretRow
      | undefined
    if (!row?.cipher) return null
    try {
      return await this.cipher.decrypt(Buffer.from(row.cipher, 'base64'))
    } catch {
      return null
    }
  }

  /** Store a secret encrypted in the database, or in memory when no keychain exists. */
  async set(key: string, value: string): Promise<void> {
    if (!key.trim()) throw new Error('Secret key must not be empty')
    if (await this.available()) {
      const encrypted = await this.cipher.encrypt(value)
      this.db
        .prepare(
          `INSERT INTO secrets (key, cipher, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET cipher = excluded.cipher, updated_at = excluded.updated_at`
        )
        .run(key, encrypted.toString('base64'), this.now())
      this.memory.delete(key)
      return
    }
    // A memory-only replacement retires any previously persisted ciphertext so
    // reopening with a keychain cannot resurrect the old secret.
    this.db.prepare('DELETE FROM secrets WHERE key = ?').run(key)
    this.memory.set(key, value)
  }

  /** Remove a secret from both the database and the process memory. */
  async delete(key: string): Promise<void> {
    this.db.prepare('DELETE FROM secrets WHERE key = ?').run(key)
    this.memory.delete(key)
  }

  /** Whether the secret exists and is readable in this run. */
  async has(key: string): Promise<boolean> {
    return (await this.get(key)) !== null
  }

  /** Whether the current value has a durable encrypted row (false for memory fallback). */
  async isPersisted(key: string): Promise<boolean> {
    if (this.memory.has(key)) return false
    const row = this.db.prepare('SELECT 1 AS present FROM secrets WHERE key = ?').get(key)
    return row !== undefined
  }

  /** Secret names only, never values; includes memory-only entries. */
  async listKeys(): Promise<string[]> {
    const rows = this.db.prepare('SELECT key FROM secrets').all() as unknown as Array<{ key: string }>
    return [...new Set([...rows.map((row) => row.key), ...this.memory.keys()])].sort()
  }
}
