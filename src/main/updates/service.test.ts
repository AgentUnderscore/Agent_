import { afterEach, describe, expect, it, vi } from 'vitest'
import type { UpdateSettings, UpdateState } from '../../shared/update'
import type { UpdateBackend, UpdateHandlers, UpdateServiceDeps } from './service'
import { UpdateService } from './service'

afterEach(() => {
  vi.useRealTimers()
})

function setup(
  options: {
    supported?: boolean
    settings?: UpdateSettings
    defaultChannel?: UpdateSettings['channel']
    check?: () => Promise<void>
  } = {}
): {
  service: UpdateService
  handlers: () => UpdateHandlers
  check: ReturnType<typeof vi.fn>
  install: ReturnType<typeof vi.fn>
  setChannel: ReturnType<typeof vi.fn>
  states: UpdateState[]
  readSettings: ReturnType<typeof vi.fn>
} {
  let captured: UpdateHandlers | null = null
  const check = vi.fn(options.check ?? (async () => undefined))
  const install = vi.fn()
  const setChannel = vi.fn()
  const backend: UpdateBackend = {
    check,
    install,
    setChannel,
    subscribe: (handlers) => {
      captured = handlers
    }
  }
  const settings = options.settings ?? { autoCheck: true, intervalMinutes: 30, channel: 'stable' }
  const readSettings = vi.fn(async () => settings)
  const deps: UpdateServiceDeps = {
    currentVersion: '0.1.0',
    supported: options.supported ?? true,
    defaultChannel: options.defaultChannel,
    readSettings,
    backend
  }
  const service = new UpdateService(deps)
  const states: UpdateState[] = []
  service.onState((state) => states.push(state))
  return {
    service,
    handlers: () => {
      if (!captured) throw new Error('backend was not subscribed')
      return captured
    },
    check,
    install,
    setChannel,
    states,
    readSettings
  }
}

describe('UpdateService', () => {
  it('checks on start and then every 30 minutes by default', async () => {
    vi.useFakeTimers()
    const { service, check } = setup()

    await service.start()
    expect(check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(29 * 60_000)
    expect(check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(30 * 60_000)
    expect(check).toHaveBeenCalledTimes(3)
    service.stop()
  })

  it('does not check on start or schedule when automatic checks are off', async () => {
    vi.useFakeTimers()
    const { service, check } = setup({
      settings: { autoCheck: false, intervalMinutes: 30, channel: 'stable' }
    })

    await service.start()
    await vi.advanceTimersByTimeAsync(120 * 60_000)
    expect(check).not.toHaveBeenCalled()
    service.stop()
  })

  it('reschedules when the interval changes and clears the timer when disabled', async () => {
    vi.useFakeTimers()
    const { service, check } = setup()
    await service.start()
    expect(check).toHaveBeenCalledTimes(1)

    service.configure({ autoCheck: true, intervalMinutes: 10, channel: 'stable' })
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(check).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(check).toHaveBeenCalledTimes(3)

    service.configure({ autoCheck: false, intervalMinutes: 10, channel: 'stable' })
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(check).toHaveBeenCalledTimes(3)
    service.stop()
  })

  it('checks right away when automatic checks are enabled from settings', async () => {
    vi.useFakeTimers()
    const { service, check } = setup({
      settings: { autoCheck: false, intervalMinutes: 30, channel: 'stable' }
    })
    await service.start()
    expect(check).not.toHaveBeenCalled()

    service.configure({ autoCheck: true, intervalMinutes: 30, channel: 'stable' })
    expect(check).toHaveBeenCalledTimes(1)
    service.stop()
  })

  it('applies the saved channel before the first check', async () => {
    const { service, setChannel, check } = setup({
      settings: { autoCheck: true, intervalMinutes: 30, channel: 'prerelease' }
    })
    await service.start()
    expect(setChannel).toHaveBeenCalledWith('prerelease')
    expect(setChannel.mock.invocationCallOrder[0]).toBeLessThan(check.mock.invocationCallOrder[0]!)
    service.stop()
  })

  it('uses the default prerelease channel and checks when reading settings fails', async () => {
    const { service, readSettings, setChannel, check } = setup({ defaultChannel: 'prerelease' })
    readSettings.mockRejectedValueOnce(new Error('settings unavailable'))

    await service.start()
    expect(setChannel).toHaveBeenCalledWith('prerelease')
    expect(check).toHaveBeenCalledTimes(1)
    expect(setChannel.mock.invocationCallOrder[0]).toBeLessThan(check.mock.invocationCallOrder[0]!)
    service.stop()
  })

  it('keeps an explicit saved channel when a default channel is configured', async () => {
    const { service, setChannel, check } = setup({
      defaultChannel: 'prerelease',
      settings: { autoCheck: true, intervalMinutes: 30, channel: 'stable' }
    })

    await service.start()
    expect(setChannel).toHaveBeenCalledWith('stable')
    expect(check).toHaveBeenCalledTimes(1)
    service.stop()
  })

  it('resets an inactive state and checks again when the channel changes', async () => {
    const { service, handlers, setChannel, check } = setup()
    await service.start()
    await Promise.resolve()
    handlers().notAvailable()
    expect(service.state()).toMatchObject({ status: 'up-to-date' })

    service.configure({ autoCheck: true, intervalMinutes: 30, channel: 'prerelease' })
    expect(setChannel).toHaveBeenLastCalledWith('prerelease')
    expect(service.state()).toMatchObject({ status: 'checking' })
    expect(service.state().version).toBeUndefined()
    expect(check).toHaveBeenCalledTimes(2)

    handlers().available('0.2.0-beta.1')
    handlers().downloaded('0.2.0-beta.1')
    expect(service.state()).toMatchObject({ status: 'ready', version: '0.2.0-beta.1' })
    service.stop()
  })

  it('allows channel changes only while no check, download or ready update is active', async () => {
    const { service, handlers } = setup({
      settings: { autoCheck: false, intervalMinutes: 30, channel: 'stable' }
    })
    await service.start()
    expect(service.canChangeChannel()).toBe(true)

    handlers().checking()
    expect(service.canChangeChannel()).toBe(false)
    handlers().available('0.2.0')
    expect(service.canChangeChannel()).toBe(false)
    handlers().downloaded('0.2.0')
    expect(service.canChangeChannel()).toBe(false)
    handlers().error('offline')
    expect(service.canChangeChannel()).toBe(true)
    handlers().notAvailable()
    expect(service.canChangeChannel()).toBe(true)
  })

  it.each([
    ['checking', (sink: UpdateHandlers) => sink.checking()],
    ['downloading', (sink: UpdateHandlers) => sink.available('0.2.0')],
    [
      'ready',
      (sink: UpdateHandlers) => {
        sink.available('0.2.0')
        sink.downloaded('0.2.0')
      }
    ]
  ] as const)('ignores a channel change while %s', async (_status, activate) => {
    const { service, handlers, setChannel } = setup({
      settings: { autoCheck: false, intervalMinutes: 30, channel: 'stable' }
    })
    await service.start()
    setChannel.mockClear()
    activate(handlers())
    const before = service.state()

    service.configure({ autoCheck: false, intervalMinutes: 30, channel: 'prerelease' })
    expect(setChannel).not.toHaveBeenCalled()
    expect(service.state()).toEqual(before)
    service.stop()
  })

  it('still applies auto-check and interval changes when a channel change is ignored', async () => {
    vi.useFakeTimers()
    const { service, handlers, check, setChannel } = setup({
      settings: { autoCheck: false, intervalMinutes: 30, channel: 'stable' }
    })
    await service.start()
    setChannel.mockClear()
    handlers().available('0.2.0')
    expect(service.state()).toMatchObject({ status: 'downloading', version: '0.2.0' })

    service.configure({ autoCheck: true, intervalMinutes: 10, channel: 'prerelease' })
    expect(setChannel).not.toHaveBeenCalled()
    expect(service.state()).toMatchObject({ status: 'downloading', version: '0.2.0' })
    expect(check).not.toHaveBeenCalled()

    handlers().notAvailable()
    expect(service.state()).toMatchObject({ status: 'up-to-date' })
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    expect(check).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(check).toHaveBeenCalledTimes(1)
    service.stop()
  })

  it('reports an incomplete check when the backend resolves without events', async () => {
    const { service } = setup()
    const state = await service.check()
    expect(state.status).toBe('error')
    expect(state.message).toMatch(/did not complete/)
    expect(service.state()).toMatchObject({ status: 'error', message: state.message })
    service.stop()
  })

  it('moves from available through progress to ready and installs on request', async () => {
    const { service, handlers, install, states } = setup()
    await service.start()
    const events = handlers()

    events.available('0.2.0')
    events.progress(45.6)
    expect(service.state()).toMatchObject({
      status: 'downloading',
      version: '0.2.0',
      percent: 46,
      dismissed: false
    })
    events.downloaded('0.2.0')
    expect(service.state()).toMatchObject({ status: 'ready', version: '0.2.0', percent: 100 })

    service.install()
    expect(install).toHaveBeenCalledTimes(1)
    expect(states.some((state) => state.status === 'ready')).toBe(true)
    service.stop()
  })

  it('reports up to date and errors without throwing', async () => {
    const { service, handlers } = setup()
    await service.start()
    handlers().notAvailable()
    expect(service.state()).toMatchObject({ status: 'up-to-date', version: undefined })

    handlers().error('network down')
    expect(service.state()).toMatchObject({ status: 'error', message: 'network down' })
    service.stop()
  })

  it('turns a rejected check into an error state', async () => {
    const { service } = setup({
      check: async () => {
        throw new Error('offline')
      }
    })
    await service.start()
    expect(service.state()).toMatchObject({ status: 'error', message: 'offline' })
    service.stop()
  })

  it('dismisses the current version and keeps a new version visible', async () => {
    const { service, handlers } = setup()
    await service.start()
    handlers().available('0.2.0')

    expect(service.dismiss()).toMatchObject({ dismissed: true, version: '0.2.0' })
    handlers().downloaded('0.2.0')
    expect(service.state()).toMatchObject({ status: 'ready', dismissed: true })

    handlers().available('0.3.0')
    expect(service.state()).toMatchObject({
      status: 'downloading',
      version: '0.3.0',
      dismissed: false
    })
    service.stop()
  })

  it('skips overlapping checks while downloading or ready', async () => {
    const { service, handlers, check } = setup()
    await service.start()
    expect(check).toHaveBeenCalledTimes(1)

    handlers().available('0.2.0')
    await service.check()
    expect(check).toHaveBeenCalledTimes(1)

    handlers().downloaded('0.2.0')
    await service.check()
    expect(check).toHaveBeenCalledTimes(1)
    service.stop()
  })

  it('refuses to install when no update is ready', async () => {
    const { service } = setup()
    expect(() => service.install()).toThrow(/ready/)
  })

  it('stays idle and skips checks in unpackaged builds', async () => {
    vi.useFakeTimers()
    const { service, check } = setup({ supported: false })
    await service.start()

    expect(service.state()).toMatchObject({ supported: false, status: 'idle' })
    await vi.advanceTimersByTimeAsync(120 * 60_000)
    await service.check()
    expect(check).not.toHaveBeenCalled()
    expect(() => service.install()).toThrow(/ready/)
  })

  it('stops the timer and unsubscribes state listeners', async () => {
    vi.useFakeTimers()
    const { service, check } = setup()
    const seen: UpdateState[] = []
    const unsubscribe = service.onState((state) => seen.push(state))
    await service.start()
    unsubscribe()
    const count = seen.length
    service.stop()
    await vi.advanceTimersByTimeAsync(120 * 60_000)
    expect(check).toHaveBeenCalledTimes(1)
    expect(seen).toHaveLength(count)
  })
})
