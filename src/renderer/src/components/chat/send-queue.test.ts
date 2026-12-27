import { describe, expect, it } from 'vitest'
import { reserveSwitch, serialise, sessionQueues, sessionSwitches } from './send-queue'

describe('session work queue', () => {
  it('runs work for one key in order, keeps other keys moving, and survives a failure', async () => {
    const queues = new Map<string, Promise<unknown>>()
    const order: string[] = []
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const first = serialise(queues, 'ses_1', async () => {
      order.push('first-start')
      await gate
      order.push('first-end')
      throw new Error('boom')
    })
    const second = serialise(queues, 'ses_1', async () => {
      order.push('second')
      return 'ok'
    })
    const other = serialise(queues, 'ses_2', async () => {
      order.push('other')
    })

    await other
    expect(order).toEqual(['first-start', 'other'])
    release()
    await expect(first).rejects.toThrow('boom')
    await expect(second).resolves.toBe('ok')
    expect(order).toEqual(['first-start', 'other', 'first-end', 'second'])
    expect(queues.has('ses_1')).toBe(false)
  })

  it('reserves one pending switch per session until it is released', () => {
    const key = 'ses_reserve'
    try {
      expect(sessionSwitches.has(key)).toBe(false)
      expect(reserveSwitch(key)).toBe(true)
      expect(reserveSwitch(key)).toBe(false)
      sessionSwitches.delete(key)
      expect(reserveSwitch(key)).toBe(true)
    } finally {
      sessionSwitches.delete(key)
      sessionQueues.delete(key)
    }
  })
})
