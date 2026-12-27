import { describe, expect, it } from 'vitest'
import {
  createA2uiActionQueue,
  formatA2uiAction,
  type A2uiActionRequest
} from './a2ui-action-queue'

function deferred(): {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
} {
  let resolve: () => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function request(patch: Partial<A2uiActionRequest> = {}): A2uiActionRequest {
  return {
    sessionID: 'ses_1',
    surfaceId: 'demo',
    action: 'answer',
    context: { choice: 'focused' },
    sourceComponentId: 'questionSend',
    timestamp: '2026-12-27T10:00:00.000Z',
    ...patch
  }
}

describe('formatA2uiAction', () => {
  it('writes a parseable structured prompt for the owning session', () => {
    const text = formatA2uiAction(request({ userMessage: 'Keep it focused' }))

    expect(text.startsWith('Keep it focused\n[A2UI action] ')).toBe(true)
    const json = text.slice(text.indexOf('[A2UI action] ') + '[A2UI action] '.length)
    expect(JSON.parse(json)).toEqual({
      surfaceId: 'demo',
      action: 'answer',
      context: { choice: 'focused' },
      sourceComponentId: 'questionSend',
      timestamp: '2026-12-27T10:00:00.000Z',
      userMessage: 'Keep it focused'
    })
  })
})

describe('createA2uiActionQueue', () => {
  it('serializes actions for one session while another session proceeds', async () => {
    const events: string[] = []
    const gates = {
      first: deferred(),
      second: deferred(),
      other: deferred()
    }
    const keyOf = (text: string): keyof typeof gates =>
      text.includes('"action":"first"')
        ? 'first'
        : text.includes('"action":"second"')
          ? 'second'
          : 'other'
    const queue = createA2uiActionQueue(async (sessionID, text) => {
      const key = keyOf(text)
      events.push(`start:${sessionID}:${key}`)
      await gates[key].promise
      events.push(`done:${sessionID}:${key}`)
    })

    const first = queue.enqueue(request({ action: 'first' }))
    const second = queue.enqueue(request({ action: 'second' }))
    const other = queue.enqueue(request({ sessionID: 'ses_2', action: 'other' }))
    await Promise.resolve()
    await Promise.resolve()

    expect(events).toEqual(['start:ses_1:first', 'start:ses_2:other'])
    expect(queue.pending('ses_1')).toBe(2)
    expect(queue.pending('ses_2')).toBe(1)

    for (const gate of Object.values(gates)) gate.resolve()
    await Promise.all([first, second, other])
    expect(events).toEqual([
      'start:ses_1:first',
      'start:ses_2:other',
      'done:ses_1:first',
      'done:ses_2:other',
      'start:ses_1:second',
      'done:ses_1:second'
    ])
    expect(queue.pending('ses_1')).toBe(0)
  })

  it('keeps sending later actions after an earlier one fails', async () => {
    const sent: string[] = []
    const queue = createA2uiActionQueue(async (_sessionID, text) => {
      sent.push(text)
      if (text.includes('"action":"first"')) throw new Error('session offline')
    })

    const first = queue.enqueue(request({ action: 'first' }))
    const second = queue.enqueue(request({ action: 'second' }))

    await expect(first).rejects.toThrow('session offline')
    await expect(second).resolves.toBeUndefined()
    expect(sent).toHaveLength(2)
    expect(sent[1]).toContain('"action":"second"')
    expect(queue.pending('ses_1')).toBe(0)
  })
})
