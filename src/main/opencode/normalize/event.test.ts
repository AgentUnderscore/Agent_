import { describe, expect, it } from 'vitest'
import { normalizeEvent } from './event'

describe('normalizeEvent', () => {
  it('maps a text delta into an app event', () => {
    expect(
      normalizeEvent({
        type: 'session.text.delta',
        data: { sessionID: 's', assistantMessageID: 'm', ordinal: 3, delta: 'hi' }
      })
    ).toEqual({
      type: 'text.delta',
      sessionID: 's',
      messageID: 'm',
      ordinal: 3,
      delta: 'hi'
    })
  })

  it('maps tool success content into output text', () => {
    const event = normalizeEvent({
      type: 'session.tool.success',
      data: {
        sessionID: 's',
        assistantMessageID: 'm',
        id: 't',
        content: [{ type: 'text', text: 'ok\n' }]
      }
    })
    expect(event).toMatchObject({
      type: 'tool.update',
      sessionID: 's',
      messageID: 'm',
      part: { id: 't', status: 'completed', output: 'ok' }
    })
  })

  it('maps a permission request with its resources', () => {
    const event = normalizeEvent({
      type: 'permission.asked',
      data: {
        id: 'p',
        sessionID: 's',
        action: 'shell',
        resources: ['echo hi'],
        message: 'Run this?'
      }
    })
    expect(event).toMatchObject({
      type: 'approval.requested',
      approval: {
        id: 'p',
        sessionID: 's',
        action: 'shell',
        resources: ['echo hi'],
        message: 'Run this?'
      }
    })
  })

  it('maps execution success as the completion signal', () => {
    expect(
      normalizeEvent({ type: 'session.execution.succeeded', data: { sessionID: 's' } })
    ).toEqual({ type: 'run.status', sessionID: 's', status: 'succeeded' })
  })

  it('carries the failure detail on a failed execution', () => {
    expect(
      normalizeEvent({
        type: 'session.execution.failed',
        data: {
          sessionID: 's',
          error: {
            type: 'ProviderError',
            message: 'Rate limit exceeded',
            status: 429,
            retryAfterMs: 5000
          }
        }
      })
    ).toEqual({
      type: 'run.status',
      sessionID: 's',
      status: 'failed',
      error: {
        type: 'ProviderError',
        message: 'Rate limit exceeded',
        status: 429,
        retryAfterMs: 5000
      }
    })
  })

  it('ignores unrelated events', () => {
    expect(normalizeEvent({ type: 'mcp.status.changed' })).toBeNull()
  })

  it('maps a queued user inbox item into a pending follow-up', () => {
    expect(
      normalizeEvent({
        type: 'session.inbox.enqueued',
        data: {
          sessionID: 's',
          inboxID: 'msg_1',
          item: {
            type: 'user',
            delivery: 'queue',
            payload: { text: 'follow up', files: [{ name: 'a.txt' }] }
          }
        }
      })
    ).toEqual({
      type: 'inbox.enqueued',
      sessionID: 's',
      inboxID: 'msg_1',
      delivery: 'queue',
      message: { text: 'follow up', files: ['a.txt'] }
    })
  })

  it('ignores non-user inbox work', () => {
    expect(
      normalizeEvent({
        type: 'session.inbox.enqueued',
        data: {
          sessionID: 's',
          inboxID: 'msg_c',
          item: { type: 'compaction', delivery: 'queue', payload: {} }
        }
      })
    ).toBeNull()
  })

  it('maps inbox delivery changes and removals', () => {
    expect(
      normalizeEvent({
        type: 'session.inbox.delivery.changed',
        data: { sessionID: 's', inboxID: 'msg_1', delivery: 'steer' }
      })
    ).toEqual({
      type: 'inbox.delivery.changed',
      sessionID: 's',
      inboxID: 'msg_1',
      delivery: 'steer'
    })
    expect(
      normalizeEvent({
        type: 'session.inbox.delivered',
        data: { sessionID: 's', inboxID: 'msg_1' }
      })
    ).toEqual({ type: 'inbox.delivered', sessionID: 's', inboxID: 'msg_1' })
    expect(
      normalizeEvent({
        type: 'session.inbox.cancelled',
        data: { sessionID: 's', inboxID: 'msg_2' }
      })
    ).toEqual({ type: 'inbox.cancelled', sessionID: 's', inboxID: 'msg_2' })
  })
})

describe('normalizeEvent context and compaction', () => {
  it('maps usage updates with flat token counts', () => {
    expect(
      normalizeEvent({
        type: 'session.usage.updated',
        data: {
          sessionID: 's',
          cost: 0.02,
          tokens: { input: 10, output: 5, reasoning: 2, cache: { read: 7, write: 1 } }
        }
      })
    ).toEqual({
      type: 'usage.updated',
      sessionID: 's',
      cost: 0.02,
      tokens: { input: 10, output: 5, reasoning: 2, cacheRead: 7, cacheWrite: 1 }
    })
  })

  it('maps compaction started with its admitted message id and timestamp', () => {
    expect(
      normalizeEvent({
        type: 'session.compaction.started',
        created: 1000,
        data: { sessionID: 's', reason: 'manual', inputID: 'msg_c' }
      })
    ).toEqual({ type: 'compaction.started', sessionID: 's', reason: 'manual', id: 'msg_c', at: 1000 })
  })

  it('maps compaction deltas and ignores malformed ones', () => {
    expect(
      normalizeEvent({
        type: 'session.compaction.delta',
        data: { sessionID: 's', text: '## Objective' }
      })
    ).toEqual({ type: 'compaction.delta', sessionID: 's', text: '## Objective' })
    expect(normalizeEvent({ type: 'session.compaction.delta', data: { sessionID: 's' } })).toBeNull()
  })

  it('maps compaction ended with summary, model, cost and tokens', () => {
    expect(
      normalizeEvent({
        type: 'session.compaction.ended',
        created: 2000,
        data: {
          sessionID: 's',
          reason: 'auto',
          model: { providerID: 'p', id: 'm' },
          text: 'summary',
          cost: 0.01,
          tokens: { input: 20, output: 10, reasoning: 0, cache: { read: 3, write: 0 } }
        }
      })
    ).toEqual({
      type: 'compaction.ended',
      sessionID: 's',
      reason: 'auto',
      text: 'summary',
      model: { providerID: 'p', id: 'm' },
      cost: 0.01,
      tokens: { input: 20, output: 10, reasoning: 0, cacheRead: 3, cacheWrite: 0 },
      at: 2000
    })
  })

  it('maps compaction failures with the structured error', () => {
    expect(
      normalizeEvent({
        type: 'session.compaction.failed',
        created: 3000,
        data: {
          sessionID: 's',
          reason: 'auto',
          error: { type: 'ProviderError', message: 'Rate limit exceeded' }
        }
      })
    ).toEqual({
      type: 'compaction.failed',
      sessionID: 's',
      reason: 'auto',
      error: { type: 'ProviderError', message: 'Rate limit exceeded' },
      at: 3000
    })
  })
})
