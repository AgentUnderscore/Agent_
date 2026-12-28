import { describe, expect, it } from 'vitest'
import { toContextUsage } from './context-usage'

const sample = {
  sessionID: 'ses_1',
  throughSeq: 10,
  compacted: true,
  compactionCount: 1,
  estimatedTotal: 52312,
  window: {
    measured: 50892,
    limit: 1_000_000,
    compactionTrigger: 449_000,
    reserve: 551_000,
    lastOutput: 316,
    lastReasoning: 615,
    model: { providerID: 'opencode-go', id: 'deepseek-v4.1-flash' }
  },
  cache: {
    last: { input: 972, cacheRead: 49_920, cacheWrite: 0 },
    session: { input: 49_409, cacheRead: 579_584, cacheWrite: 0 },
    misses: 2
  },
  media: { count: 0, bytes: 0 },
  prompt: {
    source: 'live',
    system: [{ label: 'Base harness prompt', source: 'core/system', chars: 1808, tokens: 452 }],
    tools: [{ label: 'edit', source: 'tool/edit', chars: 1505, tokens: 430 }]
  },
  buckets: [
    {
      id: 'codemode',
      tokens: 12_634,
      count: 13,
      items: [{ id: 'item_1', label: 'execute', tokens: 5000, chars: 1400 }]
    }
  ],
  steps: [
    {
      seq: 9,
      messageID: 'msg_9',
      prompt: 50_892,
      input: 972,
      output: 316,
      reasoning: 615,
      cacheRead: 49_920,
      cacheWrite: 0,
      delta: 1276,
      label: 'execute (navigate)'
    }
  ]
}

describe('toContextUsage', () => {
  it('projects the context-usage payload into the shared shape', () => {
    expect(toContextUsage(sample)).toEqual({
      sessionID: 'ses_1',
      compacted: true,
      compactionCount: 1,
      estimatedTotal: 52312,
      window: {
        measured: 50892,
        limit: 1_000_000,
        compactionTrigger: 449_000,
        reserve: 551_000,
        lastOutput: 316,
        lastReasoning: 615,
        model: { providerID: 'opencode-go', id: 'deepseek-v4.1-flash' }
      },
      cache: {
        last: { input: 972, cacheRead: 49_920, cacheWrite: 0 },
        session: { input: 49_409, cacheRead: 579_584, cacheWrite: 0 },
        misses: 2
      },
      prompt: {
        source: 'live',
        system: [{ label: 'Base harness prompt', source: 'core/system', chars: 1808, tokens: 452 }],
        tools: [{ label: 'edit', source: 'tool/edit', chars: 1505, tokens: 430 }]
      },
      buckets: [
        {
          id: 'codemode',
          tokens: 12_634,
          count: 13,
          items: [{ id: 'item_1', label: 'execute', tokens: 5000, chars: 1400 }]
        }
      ],
      steps: [
        {
          seq: 9,
          messageID: 'msg_9',
          prompt: 50_892,
          input: 972,
          output: 316,
          reasoning: 615,
          cacheRead: 49_920,
          cacheWrite: 0,
          delta: 1276,
          label: 'execute (navigate)'
        }
      ]
    })
  })

  it('returns null when the session id is missing', () => {
    expect(toContextUsage({ ...sample, sessionID: undefined })).toBeNull()
    expect(toContextUsage(null)).toBeNull()
  })

  it('drops malformed entries and optional window fields instead of guessing', () => {
    const usage = toContextUsage({
      sessionID: 's',
      window: { measured: 5, limit: 100, compactionTrigger: null },
      buckets: [{ id: '', tokens: 1 }, null, { id: 'chat', tokens: 3, items: 'bad' }],
      steps: [{ messageID: '' }, { messageID: 'm', seq: 1 }]
    })
    expect(usage?.window).toEqual({
      measured: 5,
      limit: 100,
      lastOutput: 0,
      lastReasoning: 0
    })
    expect(usage?.buckets).toEqual([{ id: 'chat', tokens: 3, count: 0, items: [] }])
    expect(usage?.steps).toHaveLength(1)
    expect(usage?.prompt.source).toBe('live')
  })
})
