import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { A2aServerSettings, A2aState } from '../../../shared/a2a-server'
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

const { registerA2aHandlers } = await import('./a2a')

const disabledState = {
  settings: { enabled: false, mode: 'loopback' as const, exposures: [] },
  status: {
    available: false,
    running: false,
    mode: 'loopback' as const,
    exposures: [],
    error: 'The experimental harness orchestrator is disabled'
  }
}

function setup(options: {
  stored?: A2aServerSettings
  a2a?: {
    getState: ReturnType<typeof vi.fn>
    apply: ReturnType<typeof vi.fn>
  }
} = {}): {
  settings: {
    read: ReturnType<typeof vi.fn>
    setPreference: ReturnType<typeof vi.fn>
  }
  a2a?: {
    getState: ReturnType<typeof vi.fn>
    apply: ReturnType<typeof vi.fn>
  }
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  let stored = options.stored
  const settings = {
    read: vi.fn(async () => (stored ? { a2aServer: stored } : {})),
    setPreference: vi.fn(async (patch: { a2aServer?: A2aServerSettings }) => {
      stored = patch.a2aServer
      return { ...patch }
    })
  }
  registerA2aHandlers({ settings, ...(options.a2a ? { a2a: options.a2a } : {}) } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return { settings, ...(options.a2a ? { a2a: options.a2a } : {}), invoke }
}

beforeEach(() => {
  electron.handlers.clear()
})

describe('registerA2aHandlers', () => {
  it('registers getState and setSettings channels', () => {
    setup()
    expect([...electron.handlers.keys()].sort()).toEqual(['a2a:getState', 'a2a:setSettings'])
  })

  it('returns a disabled status with effective settings when the orchestrator is off', async () => {
    const { invoke } = setup()
    await expect(Promise.resolve(invoke('a2a:getState'))).resolves.toEqual(disabledState)

    const stored: A2aServerSettings = {
      enabled: true,
      mode: 'lan',
      token: 'a-valid-lan-token',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    const second = setup({ stored })
    await expect(Promise.resolve(second.invoke('a2a:getState'))).resolves.toMatchObject({
      settings: stored,
      status: { available: false, running: false, mode: 'lan', exposures: [], error: disabledState.status.error }
    })
  })

  it('delegates getState to the A2A service when available', async () => {
    const state: A2aState = {
      settings: { enabled: true, mode: 'loopback', exposures: [] },
      status: { available: true, running: true, mode: 'loopback', baseUrl: 'http://127.0.0.1:9', port: 9, exposures: [] }
    }
    const a2a = { getState: vi.fn(async () => state), apply: vi.fn(async () => undefined) }
    const { invoke } = setup({ a2a })
    await expect(Promise.resolve(invoke('a2a:getState'))).resolves.toBe(state)
    expect(a2a.getState).toHaveBeenCalledTimes(1)
  })

  it('refuses setSettings when the orchestrator is off without persisting', async () => {
    const { invoke, settings } = setup()
    await expect(
      Promise.resolve(
        invoke('a2a:setSettings', {
          settings: { enabled: true, mode: 'loopback', exposures: [] }
        })
      )
    ).rejects.toThrow('The experimental harness orchestrator is disabled')
    expect(settings.setPreference).not.toHaveBeenCalled()
  })

  it('validates, persists and applies settings live', async () => {
    const fresh: A2aState = {
      settings: { enabled: true, mode: 'loopback', exposures: [] },
      status: { available: true, running: true, mode: 'loopback', exposures: [] }
    }
    const a2a = { getState: vi.fn(async () => fresh), apply: vi.fn(async () => undefined) }
    const { invoke, settings } = setup({ a2a })
    const result = await Promise.resolve(
      invoke('a2a:setSettings', {
        settings: {
          enabled: true,
          mode: 'loopback',
          token: '  loop-token  ',
          exposures: [{ id: 'researcher', kind: 'agent', targetId: '  bot-1  ' }]
        }
      })
    )
    expect(result).toBe(fresh)
    const parsed: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      token: 'loop-token',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    expect(settings.setPreference).toHaveBeenLastCalledWith({ a2aServer: parsed })
    expect(a2a.apply).toHaveBeenCalledWith(parsed)
    expect(a2a.getState).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid setSettings input without persisting or applying', async () => {
    const a2a = { getState: vi.fn(), apply: vi.fn() }
    const { invoke, settings } = setup({ a2a })
    const invalid: unknown[] = [
      undefined,
      {},
      { settings: 'bad' },
      { settings: { mode: 'lan', exposures: [] } },
      { settings: { mode: 'lan', token: 'short', exposures: [] } },
      {
        settings: {
          exposures: [
            { id: 'dup', kind: 'agent', targetId: 'a' },
            { id: 'dup', kind: 'team', targetId: 'b' }
          ]
        }
      }
    ]
    for (const input of invalid) {
      await expect(Promise.resolve(invoke('a2a:setSettings', input))).rejects.toThrow()
    }
    expect(settings.setPreference).not.toHaveBeenCalled()
    expect(a2a.apply).not.toHaveBeenCalled()
    expect(a2a.getState).not.toHaveBeenCalled()
  })
})
