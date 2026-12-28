import type { BrowserWindow } from 'electron'
import { describe, expect, it, vi } from 'vitest'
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
    })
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

function setup(): {
  service: BrowserService
  handle: ReturnType<typeof fakeHandle>
  contents: FakeContents
  states: BrowserState[]
  window: ReturnType<typeof fakeWindow>
  createView: ReturnType<typeof vi.fn>
  createKit: ReturnType<typeof vi.fn>
} {
  const handle = fakeHandle()
  const window = fakeWindow()
  const states: BrowserState[] = []
  const createView = vi.fn(() => handle)
  const kit = { target: {}, host: {}, primitives: {}, input: {} } as unknown as BrowserKit
  const createKit = vi.fn(() => kit)
  const service = new BrowserService({
    profile: PROFILE,
    window: () => window.window,
    createView,
    createKit,
    onState: (state) => states.push(state)
  })
  return { service, handle, contents: handle.contents, states, window, createView, createKit }
}

const RECT: BrowserBounds = { x: 10.4, y: 20.6, width: 300.5, height: 200.4 }

describe('BrowserService', () => {
  it('starts empty and does not create a view just because the panel reported bounds', () => {
    const { service, createView } = setup()
    expect(service.state()).toEqual(EMPTY_BROWSER_STATE)
    service.setBounds(RECT)
    service.setBounds(null)
    expect(createView).not.toHaveBeenCalled()
  })

  it('navigates in the host-profile view, places it at the reported bounds and emits state', async () => {
    const { service, handle, contents, states, window, createView } = setup()
    service.setBounds(RECT)

    const state = await service.navigate('example.com')

    expect(createView).toHaveBeenCalledWith(PROFILE)
    expect(contents.loaded).toEqual(['https://example.com/'])
    expect(handle.bounds).toEqual([{ x: 10, y: 21, width: 301, height: 200 }])
    expect(handle.visible).toEqual([true])
    expect(window.added).toEqual([handle.view])
    expect(state).toMatchObject({
      url: 'https://example.com/',
      title: 'Title of https://example.com/',
      error: null
    })
    expect(states.at(-1)).toEqual(state)
  })

  it('turns an unsupported scheme into an error state without creating a view', async () => {
    const { service, createView } = setup()
    const state = await service.navigate('file:///C:/secret.txt')
    expect(createView).not.toHaveBeenCalled()
    expect(state.error).toMatch(/http and https/)
  })

  it('clears a load error on the next navigation and reports main-frame failures only', async () => {
    const { service, contents } = setup()
    await service.navigate('https://example.com/')

    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://example.com/', true)
    expect(service.state().error).toBeNull()

    contents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://example.com/', false)
    expect(service.state().error).toBeNull()

    contents.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://example.com/', true)
    expect(service.state().error).toBe('ERR_NAME_NOT_RESOLVED (-105)')

    contents.loadURLMock.mockRejectedValueOnce(new Error('boom'))
    const failed = await service.navigate('https://example.org/')
    expect(failed.error).toBe('boom')

    contents.loadURLMock.mockResolvedValueOnce(undefined)
    const recovered = await service.navigate('https://example.org/')
    expect(recovered.error).toBeNull()
  })

  it('hides the view when the panel reports null bounds and shows it again on the next rect', async () => {
    const { service, handle, window } = setup()
    await service.navigate('https://example.com/')
    expect(window.added).toHaveLength(1)

    service.setBounds(null)
    expect(handle.visible.at(-1)).toBe(false)

    service.setBounds(RECT)
    expect(handle.visible.at(-1)).toBe(true)
    expect(handle.bounds.at(-1)).toEqual({ x: 10, y: 21, width: 301, height: 200 })
    expect(window.added).toHaveLength(1)
  })

  it('runs back, forward, reload and stop only when history allows it', async () => {
    const { service, contents, createView } = setup()
    await service.command('back')
    expect(createView).not.toHaveBeenCalled()

    await service.navigate('https://example.com/')
    contents.canBack = true
    contents.canForward = true
    await service.command('back')
    await service.command('forward')
    await service.command('reload')
    await service.command('stop')
    expect(contents.backCalls).toBe(1)
    expect(contents.forwardCalls).toBe(1)
    expect(contents.reloadCalls).toBe(1)
    expect(contents.stopCalls).toBe(1)

    contents.canBack = false
    contents.canForward = false
    await service.command('back')
    await service.command('forward')
    expect(contents.backCalls).toBe(1)
    expect(contents.forwardCalls).toBe(1)
  })

  it('publishes a pending human request in state and clears it when resolved', async () => {
    const { service, states } = setup()
    const pending = service.human.request({ reason: 'Solve CAPTCHA' }, 'https://example.com/')
    const active = service.state().human
    expect(active).toMatchObject({
      reason: 'Solve CAPTCHA',
      url: 'https://example.com/',
      timeoutSeconds: 180
    })
    expect(states.at(-1)?.human?.id).toBe(active?.id)

    expect(service.human.reply({ id: active!.id, decision: 'resolved' })).toBe(true)
    await expect(pending).resolves.toMatchObject({ status: 'resolved' })
    expect(service.state().human).toBeNull()
    expect(states.at(-1)?.human).toBeNull()
  })

  it('cancels a pending human request when the browser is destroyed', async () => {
    const { service } = setup()
    const pending = service.human.request({ reason: 'Waiting' }, '')
    service.destroy()
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' })
    expect(service.state().human).toBeNull()
  })

  it('builds one automation kit per view and destroy detaches and closes it', async () => {
    const { service, handle, window, createView, createKit, contents } = setup()
    expect(service.kit()).toBe(service.kit())
    expect(createKit).toHaveBeenCalledTimes(1)
    expect(createKit).toHaveBeenCalledWith(handle, expect.any(Function))
    const pageVisible = createKit.mock.calls[0]?.[1] as () => boolean
    expect(pageVisible()).toBe(false)
    service.setBounds(RECT)
    expect(pageVisible()).toBe(true)
    service.setBounds(null)
    expect(pageVisible()).toBe(false)

    service.destroy()
    expect(window.removed).toEqual([handle.view])
    expect(contents.closeCalls).toBe(1)

    service.kit()
    expect(createView).toHaveBeenCalledTimes(2)
    expect(createKit).toHaveBeenCalledTimes(2)
  })
})
