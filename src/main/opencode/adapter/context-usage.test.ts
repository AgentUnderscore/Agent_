import { describe, expect, it, vi } from 'vitest'
import type { OpenCodeConnection } from './connection'
import { contextUsage } from './context-usage'

const endpoint = {
  url: 'http://127.0.0.1:1234',
  headers: { authorization: 'Basic abc' }
}

function connection(): OpenCodeConnection {
  return { endpoint: async () => endpoint } as unknown as OpenCodeConnection
}

function payload(): Response {
  return new Response(
    JSON.stringify({
      data: {
        sessionID: 'ses_1',
        compacted: false,
        compactionCount: 0,
        estimatedTotal: 1200,
        window: { measured: 1100, limit: 100_000, lastOutput: 0, lastReasoning: 0 },
        cache: {
          last: { input: 0, cacheRead: 0, cacheWrite: 0 },
          session: { input: 0, cacheRead: 0, cacheWrite: 0 },
          misses: 0
        },
        prompt: { source: 'estimated', system: [], tools: [] },
        buckets: [],
        steps: []
      }
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

describe('contextUsage', () => {
  it('reads the experimental context-usage endpoint with the service headers', async () => {
    const fetcher = vi.fn(async () => payload())

    const usage = await contextUsage(connection(), 'ses_1', fetcher)

    expect(fetcher).toHaveBeenCalledWith(
      'http://127.0.0.1:1234/api/experimental/session/ses_1/context/usage',
      expect.objectContaining({ headers: endpoint.headers })
    )
    expect(usage?.estimatedTotal).toBe(1200)
    expect(usage?.prompt.source).toBe('estimated')
  })

  it('returns null for a session the endpoint does not know', async () => {
    const fetcher = vi.fn(async () => new Response('not found', { status: 404 }))

    await expect(contextUsage(connection(), 'ses_missing', fetcher)).resolves.toBeNull()
  })

  it('throws on other HTTP failures so the store can offer a retry', async () => {
    const fetcher = vi.fn(async () => new Response('boom', { status: 500 }))

    await expect(contextUsage(connection(), 'ses_1', fetcher)).rejects.toThrow('500')
  })
})
