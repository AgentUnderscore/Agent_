// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HarnessSnapshot, HarnessStatus } from '../../../shared/harness'
import { stopHarnessStore, useHarnessStore } from './harness-store'

const BASE: HarnessStatus = {
  id: 'opencode',
  health: 'ok',
  installed: true,
  version: '2.6.0',
  minimumVersion: '2.3.0',
  latestVersion: '2.6.0',
  updating: false,
  checkedAt: 100
}

function status(id: HarnessStatus['id'], patch: Partial<HarnessStatus> = {}): HarnessStatus {
  return { ...BASE, id, minimumVersion: '1.0.0', ...patch }
}

function snapshot(
  patch: Partial<HarnessStatus> = {},
  claudePatch: Partial<HarnessStatus> = {}
): HarnessSnapshot {
  return {
    opencode: status('opencode', patch),
    codex: status('codex', patch),
    claude: status('claude', { path: '/usr/bin/claude', ...claudePatch })
  }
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
} {
  let listener: ((next: HarnessSnapshot) => void) | null = null
  const api = {
    onHarnessState: vi.fn((next: (next: HarnessSnapshot) => void) => {
      listener = next
      return vi.fn()
    }),
    getHarnessState: vi.fn(async () => snapshot()),
    refreshHarness: vi.fn(async () => snapshot({ checkedAt: 200 })),
    upgradeHarness: vi.fn(async () => snapshot({ version: '2.6.0', checkedAt: 300 })),
    setClaudePath: vi.fn(async () => snapshot({}, { path: '/saved/claude', checkedAt: 400 }))
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api, push: (next: HarnessSnapshot) => listener?.(next) }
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

describe('Claude actions in useHarnessStore', () => {
  it('includes Claude in refresh-all and keeps OpenCode as the default upgrade', async () => {
    const { api } = installApi()
    const returned = snapshot({ checkedAt: 500 }, { checkedAt: 500 })
    api.refreshHarness.mockResolvedValueOnce(returned)

    await useHarnessStore.getState().refresh()
    expect(api.refreshHarness).toHaveBeenCalledWith()
    expect(useHarnessStore.getState().snapshot).toEqual(returned)

    const pending = deferred<HarnessSnapshot>()
    api.upgradeHarness.mockReturnValueOnce(pending.promise)
    const upgrade = useHarnessStore.getState().upgrade()
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: 'upgrade',
      codex: null,
      claude: null
    })
    expect(api.upgradeHarness).toHaveBeenCalledWith()
    pending.resolve(snapshot())
    await upgrade
  })

  it('upgrades and refreshes Claude explicitly with only Claude locked', async () => {
    const { api } = installApi()
    const pending = deferred<HarnessSnapshot>()
    api.upgradeHarness.mockReturnValueOnce(pending.promise)

    const upgrade = useHarnessStore.getState().upgrade('claude')
    expect(useHarnessStore.getState().actions).toEqual({
      opencode: null,
      codex: null,
      claude: 'upgrade'
    })
    expect(api.upgradeHarness).toHaveBeenCalledWith('claude')
    await expect(useHarnessStore.getState().refresh('claude')).resolves.toBeUndefined()
    expect(api.refreshHarness).not.toHaveBeenCalled()
    pending.resolve(snapshot())
    await upgrade

    api.refreshHarness.mockClear()
    await useHarnessStore.getState().refresh('claude')
    expect(api.refreshHarness).toHaveBeenCalledWith('claude')
  })

  it('saves and clears the Claude path with exact payloads', async () => {
    const { api } = installApi()
    await useHarnessStore.getState().setClaudePath('/opt/claude')
    expect(api.setClaudePath).toHaveBeenLastCalledWith({ path: '/opt/claude' })
    expect(useHarnessStore.getState().snapshot?.claude.path).toBe('/saved/claude')

    await useHarnessStore.getState().setClaudePath(null)
    expect(api.setClaudePath).toHaveBeenLastCalledWith({ path: null })
  })

  it('locks only Claude while a path write is pending', async () => {
    const { api } = installApi()
    await useHarnessStore.getState().load()
    const pending = deferred<HarnessSnapshot>()
    api.setClaudePath.mockReturnValueOnce(pending.promise)

    const request = useHarnessStore.getState().setClaudePath('/opt/claude')
    expect(useHarnessStore.getState().actions.claude).toBe('setPath')
    expect(useHarnessStore.getState().actions.opencode).toBeNull()

    await expect(useHarnessStore.getState().setClaudePath('/other')).resolves.toBeUndefined()
    await expect(useHarnessStore.getState().refresh('claude')).resolves.toBeUndefined()
    await expect(useHarnessStore.getState().upgrade('claude')).resolves.toBeUndefined()
    expect(api.setClaudePath).toHaveBeenCalledTimes(1)
    expect(api.refreshHarness).not.toHaveBeenCalled()
    expect(api.upgradeHarness).not.toHaveBeenCalled()

    await useHarnessStore.getState().refresh('opencode')
    expect(api.refreshHarness).toHaveBeenCalledWith('opencode')
    await useHarnessStore.getState().upgrade('codex')
    expect(api.upgradeHarness).toHaveBeenCalledWith('codex')

    pending.resolve(snapshot({}, { path: '/opt/claude', checkedAt: 500 }))
    await request
    expect(useHarnessStore.getState().actions.claude).toBeNull()
    expect(useHarnessStore.getState().snapshot?.claude.path).toBe('/opt/claude')
  })

  it('persists path failures on Claude only and clears them on retry', async () => {
    const { api } = installApi()
    await useHarnessStore.getState().load()
    useHarnessStore.setState({
      errors: {
        opencode: { message: 'keep opencode', source: 'refresh' },
        codex: null,
        claude: null
      }
    })
    api.setClaudePath.mockRejectedValueOnce(new Error('permission denied'))

    await useHarnessStore.getState().setClaudePath('/root/claude')
    expect(useHarnessStore.getState().errors.claude).toEqual({
      message: 'permission denied',
      source: 'setPath'
    })
    expect(useHarnessStore.getState().errors.opencode).toEqual({
      message: 'keep opencode',
      source: 'refresh'
    })
    expect(useHarnessStore.getState().actions.claude).toBeNull()

    const pending = deferred<HarnessSnapshot>()
    api.setClaudePath.mockReturnValueOnce(pending.promise)
    const retry = useHarnessStore.getState().setClaudePath('/usr/local/bin/claude')
    expect(useHarnessStore.getState().errors.claude).toBeNull()
    pending.resolve(snapshot({}, { path: '/usr/local/bin/claude' }))
    await retry
    expect(useHarnessStore.getState().errors.claude).toBeNull()
  })

  it('does not let an older path response overwrite a newer pushed snapshot', async () => {
    const { api, push } = installApi()
    await useHarnessStore.getState().load()
    const pending = deferred<HarnessSnapshot>()
    api.setClaudePath.mockReturnValueOnce(pending.promise)

    const request = useHarnessStore.getState().setClaudePath('/old/claude')
    const pushed = snapshot({ checkedAt: 700 }, { path: '/pushed/claude', checkedAt: 700 })
    push(pushed)
    pending.resolve(snapshot({ checkedAt: 400 }, { path: '/old/claude', checkedAt: 400 }))
    await request

    expect(useHarnessStore.getState().snapshot).toEqual(pushed)
    expect(useHarnessStore.getState().actions.claude).toBeNull()
  })
})
