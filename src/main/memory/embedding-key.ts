import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { EmbeddingKeySource } from '../../shared/memory-settings'

const execFileAsync = promisify(execFile)

/** SecretStore key holding the optional app-configured embedding API key. */
export const EMBEDDING_SECRET_KEY = 'embedding.apiKey'

/** Resolved key plus its source label; never log or return the key itself. */
export interface ResolvedEmbeddingKey {
  key: string | null
  source: EmbeddingKeySource
}

/** Inputs for resolving an embedding API key without tying tests to the CLI. */
export interface EmbeddingKeyResolverDeps {
  secrets: { get(key: string): Promise<string | null> }
  env?: Record<string, string | undefined>
  readSessionKey?: () => Promise<string | undefined>
  now?: () => number
  /** Cache TTL for a successful OpenCode session key lookup. */
  ttlMs?: number
  /** Backoff before retrying a missing/failed session key lookup. */
  negativeTtlMs?: number
}

/**
 * When to use: tests or the key resolver need the OpenCode CLI session token
 * shape from `opencode auth export`; expired or malformed exports yield
 * undefined and the token never leaves this module.
 */
export function parseOpenCodeAuthExport(raw: string, now: number = Date.now()): string | undefined {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return undefined
  }
  const entries = Array.isArray(data) ? data : []
  const entry = entries.find(
    (candidate) =>
      typeof candidate === 'object' &&
      candidate !== null &&
      (candidate as { integrationID?: unknown }).integrationID === 'opencode' &&
      (candidate as { active?: unknown }).active !== false
  ) as { value?: { access?: unknown; key?: unknown; expires?: unknown } } | undefined
  const value = entry?.value ?? {}
  const token = value.access ?? value.key
  if (typeof token !== 'string' || token.length === 0) return undefined
  if (value.expires !== undefined && value.expires !== null) {
    const expiry =
      typeof value.expires === 'number' ? value.expires : Date.parse(String(value.expires))
    if (Number.isFinite(expiry) && expiry <= now) return undefined
  }
  return token
}

async function readCliSessionKey(): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('opencode', ['auth', 'export'], {
      encoding: 'utf8',
      timeout: 5_000,
      maxBuffer: 1024 * 1024,
      shell: process.platform === 'win32',
      windowsHide: true
    })
    return parseOpenCodeAuthExport(stdout)
  } catch {
    return undefined
  }
}

/**
 * When to use: provider calls resolve the embedding credential in order:
 * SecretStore (`embedding.apiKey`), `OPENCODE_API_KEY`, then the OpenCode CLI
 * session. Session lookups are cached with success TTL/negative backoff and
 * invalidated when the key or settings change.
 */
export class EmbeddingKeyResolver {
  private sessionCache: { key: string | undefined; expiresAt: number } | null = null

  constructor(private readonly deps: EmbeddingKeyResolverDeps) {}

  async resolve(): Promise<ResolvedEmbeddingKey> {
    const stored = (await this.deps.secrets.get(EMBEDDING_SECRET_KEY))?.trim()
    if (stored) return { key: stored, source: 'stored' }
    const env = this.deps.env ?? process.env
    const fromEnv = env.OPENCODE_API_KEY?.trim()
    if (fromEnv) return { key: fromEnv, source: 'env' }
    const session = await this.sessionKey()
    return session ? { key: session, source: 'opencode-session' } : { key: null, source: 'none' }
  }

  /** Forget any cached session key (after key/settings changes). */
  invalidate(): void {
    this.sessionCache = null
  }

  private async sessionKey(): Promise<string | undefined> {
    const now = (this.deps.now ?? Date.now)()
    if (this.sessionCache && this.sessionCache.expiresAt > now) return this.sessionCache.key
    let key: string | undefined
    try {
      key = await (this.deps.readSessionKey ?? readCliSessionKey)()
    } catch {
      key = undefined
    }
    const ttl = key
      ? (this.deps.ttlMs ?? 5 * 60 * 1000)
      : (this.deps.negativeTtlMs ?? 30 * 1000)
    this.sessionCache = { key, expiresAt: now + ttl }
    return key
  }
}
