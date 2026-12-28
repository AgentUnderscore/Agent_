import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserHumanRequest } from '../../shared/browser'
import { BrowserHumanDesk } from './human'

afterEach(() => {
  vi.useRealTimers()
})

describe('BrowserHumanDesk', () => {
  it('publishes the active request, asks the alert, and resolves from the panel reply', async () => {
    let now = 1_000
    const changes: Array<BrowserHumanRequest | null> = []
    const alert = { ask: vi.fn(), clear: vi.fn() }
    const desk = new BrowserHumanDesk({ now: () => now, onChange: (request) => changes.push(request) })
    desk.setAlert(alert)

    const pending = desk.request(
      { reason: '  Solve the CAPTCHA  ', timeoutSeconds: 60, bringToFront: false },
      'https://example.com/'
    )
    const active = desk.active()
    expect(active).toMatchObject({
      reason: 'Solve the CAPTCHA',
      url: 'https://example.com/',
      requestedAt: 1_000,
      timeoutSeconds: 60,
      expiresAt: 61_000
    })
    expect(alert.ask).toHaveBeenCalledWith(active, false)
    expect(changes).toEqual([active])

    now = 4_000
    expect(desk.reply({ id: active!.id, decision: 'resolved', notes: '  Done  ' })).toBe(true)
    await expect(pending).resolves.toEqual({
      status: 'resolved',
      elapsedSeconds: 3,
      notes: 'Done'
    })
    expect(desk.active()).toBeNull()
    expect(changes).toEqual([active, null])
    expect(alert.clear).toHaveBeenCalledTimes(1)
  })

  it('cancels on request and ignores a reply for another id', async () => {
    const desk = new BrowserHumanDesk({ now: () => 50 })
    const pending = desk.request({ reason: 'Enter the 2FA code' })
    const active = desk.active()!

    expect(desk.reply({ id: 'other', decision: 'cancelled' })).toBe(false)
    expect(desk.active()).toBe(active)
    expect(desk.reply({ id: active.id, decision: 'cancelled' })).toBe(true)
    await expect(pending).resolves.toEqual({
      status: 'cancelled',
      elapsedSeconds: 0,
      notes: 'Human assistance was cancelled.'
    })
    expect(desk.active()).toBeNull()
  })

  it('times out after timeoutSeconds, clamped to 5..1800', async () => {
    vi.useFakeTimers()
    let now = 10_000
    const desk = new BrowserHumanDesk({ now: () => now })
    const pending = desk.request({ reason: 'Help', timeoutSeconds: 1 })
    expect(desk.active()?.timeoutSeconds).toBe(5)
    now = 15_000
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(pending).resolves.toEqual({
      status: 'timeout',
      elapsedSeconds: 5,
      notes: 'Human assistance timed out after 5 seconds.'
    })
    expect(desk.active()).toBeNull()
  })

  it('supersedes an older request with a cancelled result', async () => {
    const alert = { ask: vi.fn(), clear: vi.fn() }
    const changes: Array<BrowserHumanRequest | null> = []
    const desk = new BrowserHumanDesk({ now: () => 100, onChange: (request) => changes.push(request) })
    desk.setAlert(alert)

    const first = desk.request({ reason: 'First' })
    const second = desk.request({ reason: 'Second' })

    await expect(first).resolves.toMatchObject({
      status: 'cancelled',
      notes: 'Superseded by a newer request.'
    })
    expect(desk.active()?.reason).toBe('Second')
    expect(alert.clear).toHaveBeenCalledTimes(1)
    expect(alert.ask).toHaveBeenCalledTimes(2)
    expect(alert.ask).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'Second' }), true)
    expect(changes.map((item) => item?.reason ?? null)).toEqual(['First', null, 'Second'])
    desk.cancel()
    await expect(second).resolves.toMatchObject({ status: 'cancelled' })
  })

  it('keeps the request working when the desktop alert hooks throw', async () => {
    const desk = new BrowserHumanDesk({ now: () => 7 })
    desk.setAlert({
      ask: () => {
        throw new Error('no notifications')
      },
      clear: () => {
        throw new Error('no taskbar')
      }
    })
    const pending = desk.request({ reason: 'Help' })
    expect(desk.active()?.reason).toBe('Help')
    expect(desk.resolve()).toBe(true)
    await expect(pending).resolves.toMatchObject({ status: 'resolved' })
  })

  it('settles a pending request when disposed', async () => {
    const alert = { ask: vi.fn(), clear: vi.fn() }
    const desk = new BrowserHumanDesk({ now: () => 7 })
    desk.setAlert(alert)
    const pending = desk.request({ reason: 'Waiting' })

    desk.dispose()

    await expect(pending).resolves.toEqual({
      status: 'cancelled',
      elapsedSeconds: 0,
      notes: 'The browser was closed.'
    })
    expect(alert.clear).toHaveBeenCalledTimes(1)
    expect(desk.active()).toBeNull()
  })
})
