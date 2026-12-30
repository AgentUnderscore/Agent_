import type { BrowserWindow } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BrowserBounds, BrowserState } from '../../shared/browser'
import { EMPTY_BROWSER_STATE } from '../../shared/browser'
import type { BrowserContentsLike, BrowserViewHandle } from './contracts'
import type { HostBrowserProfile } from './host-profile'
import type { BrowserKit } from './kit'
import { BrowserService } from './service'

const PROFILE: HostBrowserProfile = {
  name: 'Google Chrome',
  version: '146.0.0.1',
  majorVersion: '146',
  userAgent: 'Chrome/146',
  secChUa: '"Google Chrome";v="146"',
  secChUaPlatform: '"Windows"',
  platformName: 'Windows'
}

interface FakeContents extends BrowserContentsLike {
  listeners: Map<string, Array<(...args: unknown[]) => void>>
  loadURLMock: ReturnType<typeof vi.fn>
  loaded: string[]
  backCalls: number
  forwardCalls: number
  reloadCalls: number
  stopCalls: number
  closeCalls: number
  throttlingCalls: boolean[]
  emit(event: string, ...args: unknown[]): void
  currentUrl: string
  currentTitle: string
  loading: boolean
  destroyed: boolean
  canBack: boolean
  canForward: boolean
}

function fakeContents(): FakeContents {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const loadURLMock = vi.fn(async (url: string) => {
    contents.currentUrl = url
    contents.currentTitle = `Title of ${url}`
    contents.loaded.push(url)
    contents.emit('did-start-loading')
    contents.emit('did-navigate')
    contents.emit('did-stop-loading')
  })
  const contents: FakeContents = {
    listeners,
    loadURLMock,
    loaded: [],
    backCalls: 0,
    forwardCalls: 0,
    reloadCalls: 0,
    stopCalls: 0,
    closeCalls: 0,
    throttlingCalls: [],
    currentUrl: '',
    currentTitle: '',
    loading: false,
    destroyed: false,
    canBack: false,
    canForward: false,
    emit(event, ...args) {
      for (const listener of listeners.get(event) ?? []) listener(...args)
    },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return contents
    },
    loadURL: loadURLMock,
    getURL: () => contents.currentUrl,
    getTitle: () => contents.currentTitle,
    isLoading: () => contents.loading,
    isDestroyed: () => contents.destroyed,
    reload: () => {
      contents.reloadCalls += 1
    },
    stop: () => {
      contents.stopCalls += 1
    },
    close: vi.fn(() => {
      contents.closeCalls += 1
      contents.destroyed = true
    }),
    setBackgroundThrottling: (allowed: boolean) => {
      contents.throttlingCalls.push(allowed)
    }
  }
  contents.navigationHistory = {
    canGoBack: () => contents.canBack,
    canGoForward: () => contents.canForward,
    goBack: () => {
      contents.backCalls += 1
    },
    goForward: () => {
      contents.forwardCalls += 1
    }
  }
  return contents
}

function fakeHandle(): BrowserViewHandle & {
  bounds: BrowserBounds[]
  visible: boolean[]
  contents: FakeContents
  view: object
} {
  const contents = fakeContents()
  const bounds: BrowserBounds[] = []
  const visible: boolean[] = []
  return {
    view: { name: 'browser-view' },
    webContents: contents,
    contents,
    bounds,
    visible,
    setBounds: (next: BrowserBounds) => {
      bounds.push(next)
    },
    setVisible: (next: boolean) => {
      visible.push(next)
    }
  }
}

function fakeWindow(): { window: BrowserWindow; added: unknown[]; removed: unknown[] } {
  const added: unknown[] = []
  const removed: unknown[] = []
  const window = {
    isDestroyed: () => false,
    contentView: {
      addChildView: (view: unknown) => added.push(view),
      removeChildView: (view: unknown) => removed.push(view)
    }
  }
  return { window: window as unknown as BrowserWindow, added, removed }
}

interface StatePush {
  sessionID: string
  state: BrowserState
}

function setup(options: { now?: () => number } = {}): {
  service: BrowserService
  handles: Array<ReturnType<typeof fakeHandle>>
  states: StatePush[]
  window: ReturnType<typeof fakeWindow>
  createView: ReturnType<typeof vi.fn>
  createKit: ReturnType<typeof vi.fn>
  gates: Array<() => boolean>
} {
  const handles: Array<ReturnType<typeof fakeHandle>> = []
  const window = fakeWindow()
  const states: StatePush[] = []
  const gates: Array<() => boolean> = []
  const createView = vi.fn(() => {
    const handle = fakeHandle()
    handles.push(handle)
    return handle
  })
  const createKit = vi.fn(() => {
    return {
      target: {},
      host: {},
      primitives: {},
      input: {
        setHumanGate: (gate: () => boolean) => {
          gates.push(gate)
        }
      }
    } as unknown as BrowserKit
  })
  const service = new BrowserService({
    profile: PROFILE,
    window: () => window.window,
    createView,
    createKit,
    now: options.now,
    onState: (sessionID, state) => states.push({ sessionID, state })
  })
  return {
    service,
    handles,
    states,
    window,
    createView,
    createKit,
    gates
  }
}

const RECT: BrowserBounds = { x: 10.4, y: 20.6, width: 300.5, height: 200.4 }
const OTHER_RECT: BrowserBounds = { x: 40, y: 50, width: 420, height: 310 }

afterEach(() => {
  vi.useRealTimers()
})

describe('BrowserService', () => {
  it('starts empty per session and does not create a view just because the panel reported bounds', () => {
    const { service, createView } = setup()
    const session = service.session('ses_a')
    expect(session.state()).toEqual(EMPTY_BROWSER_STATE)
    session.setBounds(RECT)
    session.setBounds(null)
    expect(createView).not.toHaveBeenCalled()
  })

  it('navigates in the session view, places it at the reported bounds and emits state by session', async () => {
    const { service, handles, states, window, createView } = setup()
    const session = service.session('ses_a')
    session.setBounds(RECT)

    const state = await session.navigate('example.com')
    const handle = handles[0]!
    const contents = handle.contents

    expect(createView).toHaveBeenCalledWith(PROFILE)
    expect(contents.loaded).toEqual(['https://example.com/'])
    expect(handle.bounds).toEqual([{ x: 10, y: 21, width: 301, height: 200 }])
    expect(handle.visible).toEqual([true])
    expect(window.added).toEqual([handle.view])
    expect(state).toMatchObject({
      url: 'https://example.com/',
      title: 'Title of https://example.com/',
      error: null,
      control: 'agent'
    })
    expect(states.at(-1)).toEqual({ sessionID: 'ses_a', state })
  })

  it('turns an unsupported scheme into an error state without creating a view', async () => {
    const { service, createView } = setup()
    const state = await service.session('ses_a').navigate('file:///C:/secret.txt')
    expect(createView).not.toHaveBeenCalled()
    expect(state.error).toMatch(/http and https/)
  })

  it('clears a load error on the next navigation and reports main-frame failures only', async () => {
    const { service, handles } = setup()
    const session = service.session('ses_a')
    await session.navigate('https://example.com/')
    const contents = handles[0]!.contents

    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://example.com/', true)
    expect(session.state().error).toBeNull()

    contents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://example.com/', false)
    expect(session.state().error).toBeNull()

    contents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://example.com/', true)
    expect(session.state().error).toBe('ERR_NAME_NOT_RESOLVED (-105)')

    contents.loadURLMock.mockRejectedValueOnce(new Error('boom'))
    const failed = await session.navigate('https://example.org/')
    expect(failed.error).toBe('boom')

    contents.loadURLMock.mockResolvedValueOnce(undefined)
    const recovered = await session.navigate('https://example.org/')
    expect(recovered.error).toBeNull()
  })

  it('hides the view when the panel reports null bounds and shows it again on the next rect', async () => {
    const { service, handles, window } = setup()
    const session = service.session('ses_a')
    await session.navigate('https://example.com/')
    const handle = handles[0]!
    expect(window.added).toHaveLength(1)

    session.setBounds(null)
    expect(handle.visible.at(-1)).toBe(false)

    session.setBounds(RECT)
    expect(handle.visible.at(-1)).toBe(true)
    expect(handle.bounds.at(-1)).toEqual({ x: 10, y: 21, width: 301, height: 200 })
    expect(window.added).toHaveLength(1)
  })

  it('runs back, forward, reload and stop only when history allows it', async () => {
    const { service, handles, createView } = setup()
    const session = service.session('ses_a')
    await session.command('back')
    expect(createView).not.toHaveBeenCalled()

    await session.navigate('https://example.com/')
    const contents = handles[0]!.contents
    contents.canBack = true
    contents.canForward = true
    await session.command('back')
    await session.command('forward')
    await session.command('reload')
    await session.command('stop')
    expect(contents.backCalls).toBe(1)
    expect(contents.forwardCalls).toBe(1)
    expect(contents.reloadCalls).toBe(1)
    expect(contents.stopCalls).toBe(1)

    contents.canBack = false
    contents.canForward = false
    await session.command('back')
    await session.command('forward')
    expect(contents.backCalls).toBe(1)
    expect(contents.forwardCalls).toBe(1)
  })

  it('keeps separate views, state and bounds per session when switching', async () => {
    const { service, handles, createView } = setup()
    const first = service.session('ses_a')
    const second = service.session('ses_b')

    first.setBounds(RECT)
    await first.navigate('https://first.example/')
    second.setBounds(OTHER_RECT)
    await second.navigate('https://second.example/')

    expect(createView).toHaveBeenCalledTimes(2)
    const handleA = handles[0]!
    const handleB = handles[1]!
    expect(handleA.contents.loaded).toEqual(['https://first.example/'])
    expect(handleB.contents.loaded).toEqual(['https://second.example/'])
    expect(first.state().url).toBe('https://first.example/')
    expect(second.state().url).toBe('https://second.example/')

    // Leaving a session hides only that view; the other session keeps its own page alive.
    first.setBounds(null)
    expect(handleA.visible.at(-1)).toBe(false)
    expect(handleB.visible.at(-1)).toBe(true)

    // Returning re-shows the original view with its unchanged page.
    first.setBounds(RECT)
    second.setBounds(null)
    expect(handleA.visible.at(-1)).toBe(true)
    expect(handleB.visible.at(-1)).toBe(false)
    expect(first.state().url).toBe('https://first.example/')
    expect(second.state().url).toBe('https://second.example/')
  })

  it('publishes a pending human request in state and clears it when resolved', async () => {
    const { service, states } = setup()
    const session = service.session('ses_a')
    const pending = session.human.request({ reason: 'Solve CAPTCHA' }, 'https://example.com/')
    const active = session.state().human
    expect(active).toMatchObject({
      reason: 'Solve CAPTCHA',
      url: 'https://example.com/',
      timeoutSeconds: 180
    })
    expect(states.at(-1)?.sessionID).toBe('ses_a')
    expect(states.at(-1)?.state.human?.id).toBe(active?.id)

    expect(session.human.reply({ id: active!.id, decision: 'resolved' })).toBe(true)
    await expect(pending).resolves.toMatchObject({ status: 'resolved' })
    expect(session.state().human).toBeNull()
    expect(states.at(-1)?.state.human).toBeNull()
  })

  it('cancels a pending human request when its session is destroyed', async () => {
    const { service } = setup()
    const session = service.session('ses_a')
    const pending = session.human.request({ reason: 'Waiting' }, '')
    service.destroy('ses_a')
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' })
    expect(service.session('ses_a').state().human).toBeNull()
  })

  it('builds one automation kit per view and destroy detaches and closes it', async () => {
    const { service, handles, window, createView, createKit, gates } = setup()
    const session = service.session('ses_a')
    expect(session.kit()).toBe(session.kit())
    expect(createKit).toHaveBeenCalledTimes(1)
    expect(createKit).toHaveBeenCalledWith(handles[0], expect.any(Function))
    const handle = handles[0]!
    const contents = handle.contents
    const pageVisible = createKit.mock.calls[0]?.[1] as () => boolean
    expect(pageVisible()).toBe(false)
    session.setBounds(RECT)
    expect(pageVisible()).toBe(true)
    session.setBounds(null)
    expect(pageVisible()).toBe(false)

    service.destroy('ses_a')
    expect(window.removed).toEqual([handle.view])
    expect(contents.closeCalls).toBe(1)

    const replacement = service.session('ses_a')
    replacement.kit()
    expect(createView).toHaveBeenCalledTimes(2)
    expect(createKit).toHaveBeenCalledTimes(2)
    expect(gates).toHaveLength(2)
  })

  it('ignores the renderer bounds cleanup after a session is destroyed', async () => {
    const { service, handles, createView } = setup()
    await service.session('ses_a').navigate('https://example.com/')
    service.destroy('ses_a')

    service.setBounds('ses_a', RECT)
    expect(createView).toHaveBeenCalledTimes(1)

    const fresh = service.session('ses_a')
    expect(fresh.state()).toEqual(EMPTY_BROWSER_STATE)
    fresh.kit()
    expect(createView).toHaveBeenCalledTimes(2)
    expect(handles[1]!.visible.at(-1)).toBe(false)
  })

  it('ignores trailing bounds for a destroyed session that never opened a browser', () => {
    const { service, handles, createView } = setup()
    service.destroy('ghost')
    service.setBounds('ghost', RECT)

    const fresh = service.session('ghost')
    fresh.kit()
    expect(createView).toHaveBeenCalledTimes(1)
    expect(handles[0]!.visible.at(-1)).toBe(false)
  })

  it('keeps other session views alive when one session is destroyed', async () => {
    const { service, handles, window } = setup()
    const first = service.session('ses_a')
    const second = service.session('ses_b')
    await first.navigate('https://first.example/')
    await second.navigate('https://second.example/')
    const handleA = handles[0]!
    const handleB = handles[1]!

    service.destroy('ses_a')

    expect(handleA.contents.closeCalls).toBe(1)
    expect(handleB.contents.closeCalls).toBe(0)
    expect(window.removed).toEqual([handleA.view])
    expect(second.state().url).toBe('https://second.example/')
    await second.navigate('https://still-alive.example/')
    expect(handleB.contents.loaded).toContain('https://still-alive.example/')

    service.destroy()
    expect(handleB.contents.closeCalls).toBe(1)
    expect(window.removed).toEqual([handleA.view, handleB.view])
  })

  it('takes explicit user control per session and refuses synthetic input until hand back', async () => {
    const { service, states, gates } = setup()
    const first = service.session('ses_a')
    const second = service.session('ses_b')
    first.kit()
    second.kit()
    const gateA = gates[0]!
    const gateB = gates[1]!
    expect(gateA()).toBe(false)

    const taken = first.setControl('user')
    expect(taken.control).toBe('user')
    expect(first.state().control).toBe('user')
    expect(gateA()).toBe(true)
    expect(gateB()).toBe(false)
    expect(second.state().control).toBe('agent')
    expect(states.at(-1)).toEqual({ sessionID: 'ses_a', state: taken })

    const pushes = states.length
    expect(first.setControl('user')).toBe(taken)
    expect(states).toHaveLength(pushes)

    const handedBack = first.setControl('agent')
    expect(handedBack.control).toBe('agent')
    expect(gateA()).toBe(false)
    expect(second.state().control).toBe('agent')
  })

  it('clears the shared desktop alert only after every session human request is settled', async () => {
    const { service } = setup()
    const alert = { ask: vi.fn(), clear: vi.fn() }
    service.configure({ humanAlert: alert })
    const first = service.session('ses_a')
    const second = service.session('ses_b')

    const pendingA = first.human.request({ reason: 'Help A' }, 'https://a.example/')
    const pendingB = second.human.request({ reason: 'Help B' }, 'https://b.example/')
    expect(alert.ask).toHaveBeenCalledTimes(2)

    first.human.resolve()
    await pendingA
    expect(alert.clear).not.toHaveBeenCalled()

    second.human.resolve()
    await pendingB
    expect(alert.clear).toHaveBeenCalledTimes(1)
  })

  it('throttles, discards and restores hidden idle session views', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const { service, handles, createView } = setup()
    const session = service.session('ses_a')
    service.setBounds('ses_a', RECT)
    await session.navigate('https://example.com/')
    const first = handles[0]!
    expect(first.contents.throttlingCalls.at(-1)).toBe(false)

    service.setBounds('ses_a', null)
    await vi.advanceTimersByTimeAsync(45_000)
    expect(first.contents.throttlingCalls.at(-1)).toBe(false)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(first.contents.throttlingCalls.at(-1)).toBe(true)

    await vi.advanceTimersByTimeAsync(900_000 - 65_000)
    expect(first.contents.closeCalls).toBe(1)
    expect(session.view.hasView()).toBe(false)

    service.setBounds('ses_a', RECT)
    await vi.advanceTimersByTimeAsync(0)
    for (let turn = 0; turn < 4; turn += 1) await Promise.resolve()
    expect(createView).toHaveBeenCalledTimes(2)
    expect(handles[1]!.contents.loaded).toEqual(['https://example.com/'])
    expect(session.state().url).toBe('https://example.com/')
    expect(session.state().loading).toBe(false)
    expect(handles[1]!.contents.throttlingCalls.at(-1)).toBe(false)
    service.destroy()
  })

  it('turns background throttling back off when a throttled hidden view returns', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const { service, handles } = setup()
    const session = service.session('ses_a')
    service.setBounds('ses_a', RECT)
    await session.navigate('https://example.com/')
    const first = handles[0]!

    service.setBounds('ses_a', null)
    await vi.advanceTimersByTimeAsync(61_000)
    expect(first.contents.throttlingCalls.at(-1)).toBe(true)
    expect(first.contents.closeCalls).toBe(0)

    service.setBounds('ses_a', RECT)
    expect(first.contents.throttlingCalls.at(-1)).toBe(false)
    service.destroy()
  })

  it('reports an error and stops a navigation that never finishes loading', async () => {
    vi.useFakeTimers()
    const { service, handles } = setup()
    const session = service.session('ses_a')
    service.setBounds('ses_a', RECT)
    session.kit()
    const first = handles[0]!
    first.contents.loadURLMock.mockImplementationOnce(() => new Promise<void>(() => undefined))

    const pending = session.navigate('https://slow.example/')
    await vi.advanceTimersByTimeAsync(30_000)
    const state = await pending

    expect(state.error).toMatch(/did not finish loading within 30 seconds/)
    expect(first.contents.stopCalls).toBe(1)
    service.destroy()
  })

  it('evicts the oldest hidden view above the four-hidden cap', async () => {
    let now = 1_000
    const { service, handles } = setup({ now: () => now })
    for (let index = 0; index < 5; index += 1) {
      now += 1_000
      const session = service.session(`ses_${index}`)
      service.setBounds(`ses_${index}`, RECT)
      await session.navigate(`https://site-${index}.example/`)
      now += 1_000
      service.setBounds(`ses_${index}`, null)
    }

    expect(handles.map((handle) => handle.contents.closeCalls)).toEqual([1, 0, 0, 0, 0])
    expect(service.session('ses_0').view.hasView()).toBe(false)
    expect(service.session('ses_1').view.hasView()).toBe(true)
    expect(service.session('ses_4').view.hasView()).toBe(true)
    service.destroy()
  })

  it('does not reload a discarded URL when an agent navigates elsewhere', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const { service, handles } = setup()
    const session = service.session('ses_a')
    service.setBounds('ses_a', RECT)
    await session.navigate('https://old.example/')
    service.setBounds('ses_a', null)
    await vi.advanceTimersByTimeAsync(900_000)
    expect(handles[0]!.contents.closeCalls).toBe(1)

    await session.withActivity(false, () => session.navigate('https://new.example/'))
    expect(handles[1]!.contents.loaded).toEqual(['https://new.example/'])
    expect(session.state().url).toBe('https://new.example/')
    service.destroy()
  })

  it('keeps a hidden session with an in-flight browser call unthrottled and undiscarded', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const { service, handles } = setup()
    const session = service.session('ses_a')
    service.setBounds('ses_a', RECT)
    await session.navigate('https://example.com/')
    const first = handles[0]!
    service.setBounds('ses_a', null)
    await vi.advanceTimersByTimeAsync(61_000)
    expect(first.contents.throttlingCalls.at(-1)).toBe(true)

    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const running = session.withActivity(true, () => gate)
    expect(session.activity.operations).toBe(1)
    expect(first.contents.throttlingCalls.at(-1)).toBe(false)
    await vi.advanceTimersByTimeAsync(20 * 60_000)
    expect(first.contents.closeCalls).toBe(0)
    expect(session.view.hasView()).toBe(true)

    release()
    await running
    expect(session.activity.operations).toBe(0)
    await vi.advanceTimersByTimeAsync(15 * 60_000 + 15_000)
    expect(first.contents.closeCalls).toBe(1)
    service.destroy()
  })
})
