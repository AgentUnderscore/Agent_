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
  return {
    opencode: { ...BASE_STATUS, ...patch },
    codex: { ...BASE_STATUS, id: 'codex', ...patch },
    claude: { ...BASE_STATUS, id: 'claude', ...patch }
  }
}

function codexSnapshot(patch: Partial<HarnessStatus> = {}): HarnessSnapshot {
  const base = snapshot()
  return { ...base, codex: { ...base.codex, ...patch } }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function installApi(): {
  api: {
    onHarnessState: ReturnType<typeof vi.fn>
    getHarnessState: ReturnType<typeof vi.fn>
    refreshHarness: ReturnType<typeof vi.fn>
    upgradeHarness: ReturnType<typeof vi.fn>
    setClaudePath: ReturnType<typeof vi.fn>
  }
  push: (next: HarnessSnapshot) => void
  unsubscribe: ReturnType<typeof vi.fn>
} {
  let listener: ((next: HarnessSnapshot) => void) | null = null
  const unsubscribe = vi.fn()
  const api = {
    onHarnessState: vi.fn((next: (snapshot: HarnessSnapshot) => void) => {
      listener = next
      return unsubscribe
    }),
    getHarnessState: vi.fn(async () => snapshot()),
    refreshHarness: vi.fn(async () => snapshot({ checkedAt: 200 })),
    upgradeHarness: vi.fn(async () => snapshot({ version: '2.6.0', health: 'ok', checkedAt: 300 })),
    setClaudePath: vi.fn(async () => snapshot({ checkedAt: 200 }))
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api, push: (next) => listener?.(next), unsubscribe }
}

function resetStore(): void {
  stopHarnessStore()
  useHarnessStore.setState({
    snapshot: null,
    loadError: null,
    actions: { opencode: null, codex: null, claude: null },
    errors: { opencode: null, codex: null, claude: null },
    started: false,
    loading: false
  })
}

beforeEach(() => {
  resetStore()
})

afterEach(() => {
  stopHarnessStore()
  vi.restoreAllMocks()
})

describe('useHarnessStore', () => {
  it('loads the initial snapshot once, subscribes once and applies pushes without clearing errors', async () => {
    const { api, push, unsubscribe } = installApi()
    const initial = snapshot()

    await useHarnessStore.getState().load()
    await useHarnessStore.getState().load()

    expect(api.getHarnessState).toHaveBeenCalledTimes(1)
    expect(api.onHarnessState).toHaveBeenCalledTimes(1)
    expect(useHarnessStore.getState().snapshot).toEqual(initial)
    expect(useHarnessStore.getState().loading).toBe(false)

    const failure = { message: 'stale error', source: 'refresh' as const }
    useHarnessStore.setState({
      loadError: 'stale load',
      errors: { opencode: failure, codex: null, claude: null }
    })
    const pushed = snapshot({ checkedAt: 400, health: 'ok', version: '2.6.0' })
    push(pushed)

    expect(useHarnessStore.getState().snapshot).toEqual(pushed)
    expect(useHarnessStore.getState().loadError).toBeNull()
    expect(useHarnessStore.getState().errors.opencode).toEqual(failure)

    stopHarnessStore()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('records a load failure without throwing', async () => {
    const { api } = installApi()
    api.getHarnessState.mockRejectedValueOnce(new Error('bridge unavailable'))

    await expect(useHarnessStore.getState().load()).resolves.toBeUndefined()

    expect(useHarnessStore.getState().loadError).toBe('bridge unavailable')
    expect(useHarnessStore.getState().errors).toEqual({
      opencode: null,
      codex: null,
      claude: null
    })
    expect(useHarnessStore.getState().snapshot).toBeNull()
    expect(useHarnessStore.getState().loading).toBe(false)
  })

  it('retries loading without a duplicate subscription', async () => {
    const { api } = installApi()
    await useHarnessStore.getState().load()
    useHarnessStore.setState({ loadError: 'stale error' })
    const refreshed = snapshot({ checkedAt: 250 })
    api.getHarnessState.mockResolvedValueOnce(refreshed)

    await useHarnessStore.getState().retryLoad()

    expect(api.getHarnessState).toHaveBeenCalledTimes(2)
    expect(api.onHarnessState).toHaveBeenCalledTimes(1)
    expect(useHarnessStore.getState().snapshot).toEqual(refreshed)
    expect(useHarnessStore.getState().loading).toBe(false)
    expect(useHarnessStore.getState().loadError).toBeNull()
  })

  it('refresh-all locks both harnesses and calls the no-arg refresh once', async () => {
    const { api } = installApi()
    const returned = snapshot({ checkedAt: 500 })
    const pending = deferred<HarnessSnapshot>()
    api.refreshHarness.mockReturnValueOnce(pending.promise)

    useHarnessStore.setState({
      loadError: 'stale load',
      errors: {
        opencode: { message: 'old opencode', source: 'refresh' },
        codex: { message: 'old codex', source: 'upgrade' },
        claude: { message: 'old claude', source: 'refresh' }
      }
    })
    const request = useHarnessStore.getState().refresh()
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: 'refresh',
      codex: 'refresh',
      claude: 'refresh'
    })
    expect(useHarnessStore.getState().errors).toEqual({
      opencode: null,
      codex: null,
      claude: null
    })

    await expect(useHarnessStore.getState().refresh()).resolves.toBeUndefined()
    await expect(useHarnessStore.getState().upgrade()).resolves.toBeUndefined()
    expect(api.refreshHarness).toHaveBeenCalledTimes(1)
    expect(api.refreshHarness).toHaveBeenCalledWith()
    expect(api.upgradeHarness).not.toHaveBeenCalled()

    pending.resolve(returned)
    await expect(request).resolves.toBeUndefined()
    expect(useHarnessStore.getState().snapshot).toEqual(returned)
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: null,
      codex: null,
      claude: null
    })
  })

  it('no-arg upgrade locks only OpenCode and calls the no-arg upgrade', async () => {
    const { api } = installApi()
    const returned = snapshot({ version: '2.6.0', health: 'ok', checkedAt: 600 })
    const pending = deferred<HarnessSnapshot>()
    api.upgradeHarness.mockReturnValueOnce(pending.promise)

    useHarnessStore.setState({
      errors: {
        opencode: { message: 'old opencode', source: 'refresh' },
        codex: { message: 'old codex', source: 'refresh' },
        claude: { message: 'old claude', source: 'refresh' }
      }
    })
    const request = useHarnessStore.getState().upgrade()
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: 'upgrade',
      codex: null,
      claude: null
    })
    expect(useHarnessStore.getState().errors.opencode).toBeNull()
    expect(useHarnessStore.getState().errors.codex).toEqual({
      message: 'old codex',
      source: 'refresh'
    })

    await expect(useHarnessStore.getState().upgrade()).resolves.toBeUndefined()
    await expect(useHarnessStore.getState().refresh()).resolves.toBeUndefined()
    expect(api.upgradeHarness).toHaveBeenCalledTimes(1)
    expect(api.upgradeHarness).toHaveBeenCalledWith()
    expect(api.refreshHarness).not.toHaveBeenCalled()

    pending.resolve(returned)
    await expect(request).resolves.toBeUndefined()
    expect(useHarnessStore.getState().snapshot).toEqual(returned)
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: null,
      codex: null,
      claude: null
    })
  })

  it('runs independent explicit actions concurrently and merges only their own status', async () => {
    const { api } = installApi()
    const initial = snapshot()
    useHarnessStore.setState({ snapshot: initial })
    const opencodeRequest = deferred<HarnessSnapshot>()
    const codexRequest = deferred<HarnessSnapshot>()
    api.refreshHarness
      .mockReturnValueOnce(opencodeRequest.promise)
      .mockReturnValueOnce(codexRequest.promise)

    const opencodePending = useHarnessStore.getState().refresh('opencode')
    const codexPending = useHarnessStore.getState().refresh('codex')
    expect(api.refreshHarness).toHaveBeenNthCalledWith(1, 'opencode')
    expect(api.refreshHarness).toHaveBeenNthCalledWith(2, 'codex')
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: 'refresh',
      codex: 'refresh',
      claude: null
    })

    opencodeRequest.resolve(snapshot({ version: '2.5.0', health: 'ok', checkedAt: 300 }))
    await opencodePending
    expect(useHarnessStore.getState().snapshot?.opencode.version).toBe('2.5.0')
    expect(useHarnessStore.getState().snapshot?.codex.version).toBe('2.3.0')

    codexRequest.resolve(codexSnapshot({ version: '2.5.0', health: 'ok', checkedAt: 400 }))
    await codexPending
    expect(useHarnessStore.getState().snapshot?.opencode.version).toBe('2.5.0')
    expect(useHarnessStore.getState().snapshot?.codex.version).toBe('2.5.0')
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: null,
      codex: null,
      claude: null
    })
  })

  it('locks a harness duplicate without blocking the other harness', async () => {
    const { api } = installApi()
    const pending = deferred<HarnessSnapshot>()
    api.refreshHarness
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(codexSnapshot({ checkedAt: 900 }))

    const first = useHarnessStore.getState().refresh('codex')
    await expect(useHarnessStore.getState().refresh('codex')).resolves.toBeUndefined()
    await expect(useHarnessStore.getState().upgrade('codex')).resolves.toBeUndefined()
    expect(api.refreshHarness).toHaveBeenCalledTimes(1)
    expect(api.upgradeHarness).not.toHaveBeenCalled()

    await expect(useHarnessStore.getState().refresh('opencode')).resolves.toBeUndefined()
    expect(api.refreshHarness).toHaveBeenLastCalledWith('opencode')

    pending.resolve(codexSnapshot({ version: '2.5.0', health: 'ok', checkedAt: 500 }))
    await first
    expect(useHarnessStore.getState().snapshot?.codex.version).toBe('2.5.0')
  })

  it('records failures on only the affected harness, and on both for refresh-all', async () => {
    const { api } = installApi()
    api.refreshHarness.mockRejectedValueOnce(new Error('codex refresh failed'))
    await useHarnessStore.getState().refresh('codex')
    expect(useHarnessStore.getState().errors).toEqual({
      opencode: null,
      codex: { message: 'codex refresh failed', source: 'refresh' },
      claude: null
    })
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: null,
      codex: null,
      claude: null
    })

    api.upgradeHarness.mockRejectedValueOnce(new Error('codex upgrade failed'))
    await useHarnessStore.getState().upgrade('codex')
    expect(useHarnessStore.getState().errors).toEqual({
      opencode: null,
      codex: { message: 'codex upgrade failed', source: 'upgrade' },
      claude: null
    })

    api.refreshHarness.mockRejectedValueOnce(new Error('refresh all failed'))
    await useHarnessStore.getState().refresh()
    expect(useHarnessStore.getState().errors).toEqual({
      opencode: { message: 'refresh all failed', source: 'refresh' },
      codex: { message: 'refresh all failed', source: 'refresh' },
      claude: { message: 'refresh all failed', source: 'refresh' }
    })
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: null,
      codex: null,
      claude: null
    })
  })

  it('does not let an older initial read overwrite a newer push', async () => {
    const { api, push } = installApi()
    const read = deferred<HarnessSnapshot>()
    api.getHarnessState.mockReturnValueOnce(read.promise)
    const loading = useHarnessStore.getState().load()
    const pushed = snapshot({ checkedAt: 500, version: '2.6.0', health: 'ok' })
    push(pushed)

    read.resolve(snapshot({ checkedAt: 100, version: '2.3.0' }))
    await loading
    expect(useHarnessStore.getState().snapshot).toEqual(pushed)
    expect(useHarnessStore.getState().loading).toBe(false)
  })

  it('does not let an older action response overwrite a newer push', async () => {
    const { api, push } = installApi()
    await useHarnessStore.getState().load()
    const request = deferred<HarnessSnapshot>()
    api.refreshHarness.mockReturnValueOnce(request.promise)
    const action = useHarnessStore.getState().refresh('codex')

    const pushed = codexSnapshot({
      checkedAt: 600,
      version: '2.6.0',
      health: 'ok'
    })
    push(pushed)
    request.resolve(codexSnapshot({ checkedAt: 400, version: '2.4.0' }))
    await action

    expect(useHarnessStore.getState().snapshot).toEqual(pushed)
    expect(useHarnessStore.getState().actions.codex).toBeNull()
  })
})
