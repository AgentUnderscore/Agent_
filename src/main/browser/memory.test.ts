import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserHumanRequest } from '../../shared/browser'
import { BrowserMemoryPolicy, type BrowserActivity, type BrowserMemoryTarget } from './memory'

afterEach(() => {
  vi.useRealTimers()
})

function fakeTarget(
  activity: Partial<BrowserActivity> = {},
  options: { hasView?: boolean; human?: BrowserHumanRequest | null } = {}
): {
  target: BrowserMemoryTarget
  view: {
    hasView: ReturnType<typeof vi.fn>
    setBackgroundThrottling: ReturnType<typeof vi.fn>
    release: ReturnType<typeof vi.fn>
  }
  activity: BrowserActivity
} {
  const state: BrowserActivity = {
    operations: 0,
    visible: false,
    lastAt: 0,
    ...activity
  }
  let hasView = options.hasView ?? true
  const view = {
    hasView: vi.fn(() => hasView),
    setBackgroundThrottling: vi.fn(),
    release: vi.fn(() => {
      hasView = false
    })
  }
  const target: BrowserMemoryTarget = {
    activity: state,
    human: { active: () => options.human ?? null },
    view
  }
  return { target, view, activity: state }
}

const HUMAN = {} as BrowserHumanRequest

describe('BrowserMemoryPolicy', () => {
  it('waits through the grace window before background-throttling a hidden view', () => {
    const now = 30_000
    const { target, view } = fakeTarget({ lastAt: 0 })
    const policy = new BrowserMemoryPolicy(() => [target], { now: () => now })

    policy.sweep()
    expect(view.setBackgroundThrottling).toHaveBeenLastCalledWith(false)
    expect(view.release).not.toHaveBeenCalled()

    const later = fakeTarget({ lastAt: 0 })
    const laterPolicy = new BrowserMemoryPolicy(() => [later.target], {
      now: () => 61_000
    })
    laterPolicy.sweep()
    expect(later.view.setBackgroundThrottling).toHaveBeenLastCalledWith(true)
    expect(later.view.release).not.toHaveBeenCalled()
  })

  it('discards a hidden view after the idle discard window', () => {
    const { target, view } = fakeTarget({ lastAt: 0 })
    const policy = new BrowserMemoryPolicy(() => [target], { now: () => 900_000 })

    policy.sweep()

    expect(view.setBackgroundThrottling).toHaveBeenLastCalledWith(true)
    expect(view.release).toHaveBeenCalledTimes(1)
  })

  it('never throttles or discards a visible session, even when old', () => {
    const { target, view } = fakeTarget({ visible: true, lastAt: 0 })
    const policy = new BrowserMemoryPolicy(() => [target], { now: () => 10_000_000 })

    policy.sweep()

    expect(view.setBackgroundThrottling).toHaveBeenLastCalledWith(false)
    expect(view.release).not.toHaveBeenCalled()
  })

  it('protects hidden sessions with in-flight calls or pending human help', () => {
    const running = fakeTarget({ operations: 1, lastAt: 0 })
    const helping = fakeTarget({ lastAt: 0 }, { human: HUMAN })
    const policy = new BrowserMemoryPolicy(() => [running.target, helping.target], {
      now: () => 10_000_000
    })

    policy.sweep()

    for (const item of [running, helping]) {
      expect(item.view.setBackgroundThrottling).toHaveBeenLastCalledWith(false)
      expect(item.view.release).not.toHaveBeenCalled()
    }
  })

  it('releases only the oldest unprotected hidden views above the LRU cap', () => {
    const protectedOldest = fakeTarget({ operations: 1, lastAt: 100 })
    const second = fakeTarget({ lastAt: 200 })
    const third = fakeTarget({ lastAt: 300 })
    const fourth = fakeTarget({ lastAt: 400 })
    const fifth = fakeTarget({ lastAt: 500 })
    const targets = [protectedOldest, second, third, fourth, fifth]
    const policy = new BrowserMemoryPolicy(() => targets.map((item) => item.target), {
      now: () => 1_000
    })

    policy.sweep()

    expect(protectedOldest.view.release).not.toHaveBeenCalled()
    expect(second.view.release).toHaveBeenCalledTimes(1)
    for (const kept of [third, fourth, fifth]) {
      expect(kept.view.release).not.toHaveBeenCalled()
    }
  })

  it('starts and stops the periodic sweep timer', async () => {
    vi.useFakeTimers()
    let now = 0
    const { target, view } = fakeTarget({ lastAt: 0, visible: true })
    const policy = new BrowserMemoryPolicy(() => [target], {
      now: () => now,
      tickMs: 100,
      throttleMs: 100
    })

    policy.start()
    now = 100
    target.activity.visible = false
    await vi.advanceTimersByTimeAsync(100)
    expect(view.setBackgroundThrottling).toHaveBeenLastCalledWith(true)

    policy.stop()
    const calls = view.setBackgroundThrottling.mock.calls.length
    await vi.advanceTimersByTimeAsync(500)
    expect(view.setBackgroundThrottling.mock.calls.length).toBe(calls)
  })
})
