import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Services } from '../../composition'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
      electron.handlers.set(channel, handler)
    })
  }
}))

const { registerHarnessHandlers } = await import('./harness')

function setup(): {
  settings: { setPreference: ReturnType<typeof vi.fn> }
  harnesses: {
    snapshot: ReturnType<typeof vi.fn>
    refresh: ReturnType<typeof vi.fn>
    upgrade: ReturnType<typeof vi.fn>
  }
  snapshot: Record<string, unknown>
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  const snapshot = {
    opencode: { id: 'opencode' },
    codex: { id: 'codex' },
    claude: { id: 'claude' }
  }
  const settings = {
    setPreference: vi.fn(async (patch: { claudePath?: string }) => ({
      claudePath: patch.claudePath
    }))
  }
  const harnesses = {
    snapshot: vi.fn(() => snapshot),
    refresh: vi.fn(async () => snapshot),
    upgrade: vi.fn(async () => snapshot)
  }
  registerHarnessHandlers({ settings, harnesses } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return { settings, harnesses, snapshot, invoke }
}

beforeEach(() => {
  electron.handlers.clear()
})

describe('registerHarnessHandlers', () => {
  it('registers every harness channel and returns the snapshot for getState', () => {
    const { invoke, snapshot, harnesses } = setup()

    expect([...electron.handlers.keys()].sort()).toEqual([
      'harness:getState',
      'harness:refresh',
      'harness:setClaudePath',
      'harness:upgrade'
    ])
    expect(invoke('harness:getState')).toBe(snapshot)
    expect(harnesses.snapshot).toHaveBeenCalledTimes(1)
  })

  it('parses refresh inputs including the claude id and object form', async () => {
    const { invoke, harnesses, snapshot } = setup()

    await expect(Promise.resolve(invoke('harness:refresh', 'claude'))).resolves.toBe(snapshot)
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, 'claude')

    await expect(
      Promise.resolve(invoke('harness:refresh', { harness: 'claude' }))
    ).resolves.toBe(snapshot)
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, 'claude')

    await expect(Promise.resolve(invoke('harness:refresh', null))).resolves.toBe(snapshot)
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, undefined)

    expect(() => invoke('harness:refresh', 'cursor')).toThrow()
  })

  it('defaults upgrade to opencode and routes explicit claude requests', async () => {
    const { invoke, harnesses, snapshot } = setup()

    await expect(Promise.resolve(invoke('harness:upgrade'))).resolves.toBe(snapshot)
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('opencode')

    await expect(
      Promise.resolve(invoke('harness:upgrade', null))
    ).resolves.toBe(snapshot)
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('opencode')

    await expect(
      Promise.resolve(invoke('harness:upgrade', 'claude'))
    ).resolves.toBe(snapshot)
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('claude')

    await expect(
      Promise.resolve(invoke('harness:upgrade', { harness: 'claude' }))
    ).resolves.toBe(snapshot)
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('claude')

    expect(() => invoke('harness:upgrade', 'cursor')).toThrow()
  })

  it('sets the trimmed claude path, clears for empty/null and refreshes claude', async () => {
    const { invoke, settings, harnesses, snapshot } = setup()

    await expect(
      Promise.resolve(
        invoke('harness:setClaudePath', { path: '  /usr/local/bin/claude  ' })
      )
    ).resolves.toBe(snapshot)
    expect(settings.setPreference).toHaveBeenLastCalledWith({
      claudePath: '/usr/local/bin/claude'
    })
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, 'claude')

    await expect(
      Promise.resolve(invoke('harness:setClaudePath', { path: null }))
    ).resolves.toBe(snapshot)
    expect(settings.setPreference).toHaveBeenLastCalledWith({ claudePath: undefined })

    await expect(
      Promise.resolve(invoke('harness:setClaudePath', { path: '   ' }))
    ).resolves.toBe(snapshot)
    expect(settings.setPreference).toHaveBeenLastCalledWith({ claudePath: undefined })
    expect(harnesses.refresh).toHaveBeenCalledTimes(3)
    expect(harnesses.refresh.mock.calls.every((call) => call[0] === true && call[1] === 'claude')).toBe(
      true
    )
  })

  it('rejects invalid setClaudePath input without writing settings or refreshing', async () => {
    const { invoke, settings, harnesses } = setup()

    await expect(
      Promise.resolve(invoke('harness:setClaudePath', { path: 42 }))
    ).rejects.toThrow()
    await expect(
      Promise.resolve(invoke('harness:setClaudePath', {}))
    ).rejects.toThrow()
    await expect(
      Promise.resolve(invoke('harness:setClaudePath', { path: 'x'.repeat(1025) }))
    ).rejects.toThrow()
    expect(settings.setPreference).not.toHaveBeenCalled()
    expect(harnesses.refresh).not.toHaveBeenCalled()
  })
})
