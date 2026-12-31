import { describe, expect, it, vi } from 'vitest'
import {
  EMBEDDING_SECRET_KEY,
  EmbeddingKeyResolver,
  parseOpenCodeAuthExport
} from './embedding-key'

function secretsWith(value: string | null = null): {
  get(key: string): Promise<string | null>
  calls: string[]
} {
  const calls: string[] = []
  return {
    calls,
    get: async (key: string) => {
      calls.push(key)
      return value
    }
  }
}

describe('parseOpenCodeAuthExport', () => {
  it('reads an active opencode session token and rejects expired or malformed entries', () => {
    const active = JSON.stringify([
      { integrationID: 'other', value: { access: 'other-token' } },
      { integrationID: 'opencode', active: true, value: { access: 'session-token' } }
    ])
    expect(parseOpenCodeAuthExport(active, 1000)).toBe('session-token')
    const keyShape = JSON.stringify([
      { integrationID: 'opencode', value: { key: 'key-token' } }
    ])
    expect(parseOpenCodeAuthExport(keyShape, 1000)).toBe('key-token')
    const expired = JSON.stringify([
      { integrationID: 'opencode', value: { access: 'old', expires: 999 } }
    ])
    expect(parseOpenCodeAuthExport(expired, 1000)).toBeUndefined()
    expect(parseOpenCodeAuthExport('not json', 1000)).toBeUndefined()
    expect(parseOpenCodeAuthExport('[]', 1000)).toBeUndefined()
    const inactive = JSON.stringify([
      { integrationID: 'opencode', active: false, value: { access: 'inactive' } }
    ])
    expect(parseOpenCodeAuthExport(inactive, 1000)).toBeUndefined()
  })
})

describe('EmbeddingKeyResolver', () => {
  it('prefers stored secret, then env, then the OpenCode session', async () => {
    const session = vi.fn(async () => 'session-key')
    const stored = new EmbeddingKeyResolver({
      secrets: secretsWith('stored-key'),
      env: { OPENCODE_API_KEY: 'env-key' },
      readSessionKey: session
    })
    expect(await stored.resolve()).toEqual({ key: 'stored-key', source: 'stored' })
    expect(session).not.toHaveBeenCalled()

    const fromEnv = new EmbeddingKeyResolver({
      secrets: secretsWith(null),
      env: { OPENCODE_API_KEY: ' env-key ' },
      readSessionKey: session
    })
    expect(await fromEnv.resolve()).toEqual({ key: 'env-key', source: 'env' })

    const fromSession = new EmbeddingKeyResolver({
      secrets: secretsWith(null),
      env: {},
      readSessionKey: session
    })
    expect(await fromSession.resolve()).toEqual({
      key: 'session-key',
      source: 'opencode-session'
    })
    expect(session).toHaveBeenCalledTimes(1)
  })

  it('caches session lookups with TTL and negative backoff, and invalidates on demand', async () => {
    let now = 1_000
    const readSessionKey = vi
      .fn<() => Promise<string | undefined>>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce('later-key')
    const resolver = new EmbeddingKeyResolver({
      secrets: secretsWith(null),
      env: {},
      readSessionKey,
      now: () => now,
      ttlMs: 100,
      negativeTtlMs: 10
    })
    expect(await resolver.resolve()).toEqual({ key: null, source: 'none' })
    expect(await resolver.resolve()).toEqual({ key: null, source: 'none' })
    expect(readSessionKey).toHaveBeenCalledTimes(1)
    now += 11
    expect(await resolver.resolve()).toEqual({ key: 'later-key', source: 'opencode-session' })
    expect(await resolver.resolve()).toEqual({ key: 'later-key', source: 'opencode-session' })
    expect(readSessionKey).toHaveBeenCalledTimes(2)
    now += 101
    resolver.invalidate()
    await resolver.resolve()
    expect(readSessionKey).toHaveBeenCalledTimes(3)
  })

  it('treats a failing session reader as missing credentials without throwing', async () => {
    const resolver = new EmbeddingKeyResolver({
      secrets: secretsWith(null),
      env: {},
      readSessionKey: async () => {
        throw new Error('cli missing')
      }
    })
    expect(await resolver.resolve()).toEqual({ key: null, source: 'none' })
  })

  it('reads the SecretStore key name used by settings saves', async () => {
    const secrets = secretsWith('value')
    const resolver = new EmbeddingKeyResolver({ secrets, env: {} })
    await resolver.resolve()
    expect(secrets.calls).toEqual([EMBEDDING_SECRET_KEY])
    expect(EMBEDDING_SECRET_KEY).toBe('embedding.apiKey')
  })
})
