// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HarnessSnapshot, HarnessStatus } from '../../../shared/harness'
import { stopHarnessStore, useHarnessStore } from './harness-store'

const BASE_STATUS: HarnessStatus = {
  id: 'opencode',
  health: 'update-available',
  installed: true,
  version: '2.3.0',
  minimumVersion: '2.3.0',
  latestVersion: '2.6.0',
  updating: false,
  checkedAt: 100
}

function snapshot(patch: Partial<HarnessStatus> = {}): HarnessSnapshot {
  return { opencode: { ...BASE_STATUS, ...patch } }
}

function installApi(): {
  api: {
    onHarnessState: ReturnType<typeof vi.fn>
    getHarnessState: ReturnType<typeof vi.fn>
    refreshHarness: ReturnType<typeof vi.fn>
    upgradeHarness: ReturnType<typeof vi.fn>
  }
  push: (next: HarnessSnapshot) => void
} {
  let listener: ((next: HarnessSnapshot) => void) | null = null
  const api = {
    onHarnessState: vi.fn((next: (snapshot: HarnessSnapshot) => void) => {
      listener = next
      return vi.fn()
    }),
    getHarnessState: vi.fn(async () => snapshot()),
    refreshHarness: vi.fn(async () => snapshot({ checkedAt: 200 })),
    upgradeHarness: vi.fn(async () => snapshot({ version: '2.6.0', health: 'ok', checkedAt: 300 }))
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api, push: (next) => listener?.(next) }
}

beforeEach(() => {
  stopHarnessStore()
  useHarnessStore.setState({
    snapshot: null,
    error: null,
    errorSource: null,
    action: null,
    started: false,
    loading: false
  })
})

afterEach(() => {
  stopHarnessStore()
  vi.restoreAllMocks()
})

describe('useHarnessStore', () => {
  it('loads the initial snapshot once, subscribes once and applies pushes clearing error', async () => {
    const { api, push } = installApi()
    const initial = snapshot()

    await useHarnessStore.getState().load()
    await useHarnessStore.getState().load()

    expect(api.getHarnessState).toHaveBeenCalledTimes(1)
    expect(api.onHarnessState).toHaveBeenCalledTimes(1)
    expect(useHarnessStore.getState().snapshot).toEqual(initial)
    expect(useHarnessStore.getState().loading).toBe(false)

    useHarnessStore.setState({ error: 'stale error', errorSource: 'refresh' })
    const pushed = snapshot({ checkedAt: 400, health: 'ok', version: '2.6.0' })
    push(pushed)

    expect(useHarnessStore.getState().snapshot).toEqual(pushed)
    expect(useHarnessStore.getState().error).toBeNull()
    expect(useHarnessStore.getState().errorSource).toBeNull()
  })

  it('records a load failure without throwing', async () => {
    const { api } = installApi()
    api.getHarnessState.mockRejectedValueOnce(new Error('bridge unavailable'))

    await expect(useHarnessStore.getState().load()).resolves.toBeUndefined()

    expect(useHarnessStore.getState().error).toBe('bridge unavailable')
    expect(useHarnessStore.getState().errorSource).toBe('load')
    expect(useHarnessStore.getState().snapshot).toBeNull()
    expect(useHarnessStore.getState().loading).toBe(false)
  })

  it('retries loading without a duplicate subscription', async () => {
    const { api } = installApi()
    await useHarnessStore.getState().load()
    useHarnessStore.setState({ error: 'stale error', errorSource: 'load' })
    const refreshed = snapshot({ checkedAt: 250 })
    api.getHarnessState.mockResolvedValueOnce(refreshed)

    await useHarnessStore.getState().retryLoad()

    expect(api.getHarnessState).toHaveBeenCalledTimes(2)
    expect(api.onHarnessState).toHaveBeenCalledTimes(1)
    expect(useHarnessStore.getState().snapshot).toEqual(refreshed)
    expect(useHarnessStore.getState().loading).toBe(false)
    expect(useHarnessStore.getState().error).toBeNull()
    expect(useHarnessStore.getState().errorSource).toBeNull()
  })

  it('locks refresh while pending, ignores duplicate actions and stores the snapshot', async () => {
    const { api } = installApi()
    const returned = snapshot({ checkedAt: 500 })
    let finish!: (value: HarnessSnapshot) => void
    api.refreshHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )

    useHarnessStore.setState({ error: 'stale error', errorSource: 'load' })
    const pending = useHarnessStore.getState().refresh()
    expect(useHarnessStore.getState().action).toBe('refresh')
    expect(useHarnessStore.getState().error).toBeNull()
    expect(useHarnessStore.getState().errorSource).toBeNull()

    await expect(useHarnessStore.getState().refresh()).resolves.toBeUndefined()
    await expect(useHarnessStore.getState().upgrade()).resolves.toBeUndefined()
    expect(api.refreshHarness).toHaveBeenCalledTimes(1)
    expect(api.upgradeHarness).not.toHaveBeenCalled()

    finish(returned)
    await expect(pending).resolves.toBeUndefined()
    expect(useHarnessStore.getState().snapshot).toEqual(returned)
    expect(useHarnessStore.getState().action).toBeNull()
  })

  it('locks upgrade while pending, ignores duplicate actions and stores the snapshot', async () => {
    const { api } = installApi()
    const returned = snapshot({ version: '2.6.0', health: 'ok', checkedAt: 600 })
    let finish!: (value: HarnessSnapshot) => void
    api.upgradeHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )

    useHarnessStore.setState({ error: 'stale error', errorSource: 'refresh' })
    const pending = useHarnessStore.getState().upgrade()
    expect(useHarnessStore.getState().action).toBe('upgrade')
    expect(useHarnessStore.getState().error).toBeNull()
    expect(useHarnessStore.getState().errorSource).toBeNull()

    await expect(useHarnessStore.getState().upgrade()).resolves.toBeUndefined()
    await expect(useHarnessStore.getState().refresh()).resolves.toBeUndefined()
    expect(api.upgradeHarness).toHaveBeenCalledTimes(1)
    expect(api.refreshHarness).not.toHaveBeenCalled()

    finish(returned)
    await expect(pending).resolves.toBeUndefined()
    expect(useHarnessStore.getState().snapshot).toEqual(returned)
    expect(useHarnessStore.getState().action).toBeNull()
  })

  it('records refresh and upgrade failures and clears the action lock', async () => {
    const { api } = installApi()
    api.refreshHarness.mockRejectedValueOnce(new Error('refresh failed'))

    await expect(useHarnessStore.getState().refresh()).resolves.toBeUndefined()
    expect(useHarnessStore.getState().error).toBe('refresh failed')
    expect(useHarnessStore.getState().errorSource).toBe('refresh')
    expect(useHarnessStore.getState().action).toBeNull()

    api.upgradeHarness.mockRejectedValueOnce(new Error('upgrade failed'))
    await expect(useHarnessStore.getState().upgrade()).resolves.toBeUndefined()
    expect(useHarnessStore.getState().error).toBe('upgrade failed')
    expect(useHarnessStore.getState().errorSource).toBe('upgrade')
    expect(useHarnessStore.getState().action).toBeNull()
  })
})
