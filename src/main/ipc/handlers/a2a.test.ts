import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { A2aServerSettings, A2aState } from '../../../shared/a2a-server'
import type { Services } from '../../composition'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  clipboard: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
      electron.handlers.set(channel, handler)
    })
  },
  clipboard: { writeText: electron.clipboard }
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
  },
  tokenConfigured: false,
  tokenPersisted: false,
  secureStorageAvailable: true
}

function createSecrets(
  initial: Record<string, string> = {},
  persistent = true
): {
  data: Map<string, string>
  persisted: Set<string>
  get: ReturnType<typeof vi.fn>
  set: ReturnType<typeof vi.fn>
  delete: ReturnType<typeof vi.fn>
  isPersisted: ReturnType<typeof vi.fn>
  available: ReturnType<typeof vi.fn>
} {
  const data = new Map(Object.entries(initial))
  const persisted = new Set(persistent ? Object.keys(initial) : [])
  return {
    data,
    persisted,
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      data.set(key, value)
      if (persistent) persisted.add(key)
      else persisted.delete(key)
    }),
    delete: vi.fn(async (key: string) => {
      data.delete(key)
      persisted.delete(key)
    }),
    isPersisted: vi.fn(async (key: string) => persisted.has(key)),
    available: vi.fn(async () => persistent)
  }
}

function setup(options: {
  stored?: A2aServerSettings
  a2a?: {
    getState: ReturnType<typeof vi.fn>
    apply: ReturnType<typeof vi.fn>
  }
  secrets?: ReturnType<typeof createSecrets>
  persistent?: boolean
  initialSecrets?: Record<string, string>
} = {}): {
  settings: {
    read: ReturnType<typeof vi.fn>
    setPreference: ReturnType<typeof vi.fn>
  }
  secrets: ReturnType<typeof createSecrets>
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
  const secrets =
    options.secrets ?? createSecrets(options.initialSecrets ?? {}, options.persistent ?? true)
  registerA2aHandlers({
    settings,
    secrets,
    ...(options.a2a ? { a2a: options.a2a } : {})
  } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return { settings, secrets, ...(options.a2a ? { a2a: options.a2a } : {}), invoke }
}

beforeEach(() => {
  electron.handlers.clear()
  electron.clipboard.mockReset()
})

describe('registerA2aHandlers', () => {
  it('registers getState, setSettings and copyToken channels', () => {
    setup()
    expect([...electron.handlers.keys()].sort()).toEqual([
      'a2a:copyToken',
      'a2a:getState',
      'a2a:setSettings'
    ])
  })

  it('returns a disabled status with effective token-free settings and token state', async () => {
    const { invoke } = setup()
    await expect(Promise.resolve(invoke('a2a:getState'))).resolves.toEqual(disabledState)

    const stored: A2aServerSettings = {
      enabled: true,
      mode: 'lan',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    const second = setup({
      stored,
      initialSecrets: { 'a2a.token': 'a-stored-lan-token' }
    })
    await expect(Promise.resolve(second.invoke('a2a:getState'))).resolves.toEqual({
      settings: stored,
      status: {
        available: false,
        running: false,
        mode: 'lan',
        exposures: [],
        error: disabledState.status.error
      },
      tokenConfigured: true,
      tokenPersisted: true,
      secureStorageAvailable: true
    })
  })

  it('reports memory-only token state when the keychain is unavailable', async () => {
    const stored: A2aServerSettings = { enabled: false, mode: 'loopback', exposures: [] }
    const secrets = createSecrets({}, false)
    secrets.data.set('a2a.token', 'memory-token')
    const { invoke } = setup({ stored, secrets })
    await expect(Promise.resolve(invoke('a2a:getState'))).resolves.toMatchObject({
      tokenConfigured: true,
      tokenPersisted: false,
      secureStorageAvailable: false
    })
  })

  it('delegates getState to the A2A service when available', async () => {
    const state: A2aState = {
      settings: { enabled: true, mode: 'loopback', exposures: [] },
      status: {
        available: true,
        running: true,
        mode: 'loopback',
        baseUrl: 'http://127.0.0.1:9',
        port: 9,
        exposures: []
      },
      tokenConfigured: false,
      tokenPersisted: false,
      secureStorageAvailable: true
    }
    const a2a = { getState: vi.fn(async () => state), apply: vi.fn(async () => undefined) }
    const { invoke } = setup({ a2a })
    await expect(Promise.resolve(invoke('a2a:getState'))).resolves.toBe(state)
    expect(a2a.getState).toHaveBeenCalledTimes(1)
  })

  it('refuses setSettings when the orchestrator is off without persisting or changing secrets', async () => {
    const { invoke, settings, secrets } = setup()
    await expect(
      Promise.resolve(
        invoke('a2a:setSettings', {
          settings: { enabled: true, mode: 'loopback', exposures: [] },
          token: 'a-new-token'
        })
      )
    ).rejects.toThrow('The experimental harness orchestrator is disabled')
    expect(settings.setPreference).not.toHaveBeenCalled()
    expect(secrets.set).not.toHaveBeenCalled()
  })

  it('validates, persists token-free settings, stores a replacement token and applies live', async () => {
    const fresh: A2aState = {
      settings: { enabled: true, mode: 'loopback', exposures: [] },
      status: { available: true, running: true, mode: 'loopback', exposures: [] },
      tokenConfigured: true,
      tokenPersisted: true,
      secureStorageAvailable: true
    }
    const a2a = { getState: vi.fn(async () => fresh), apply: vi.fn(async () => undefined) }
    const { invoke, settings, secrets } = setup({ a2a })
    const result = await Promise.resolve(
      invoke('a2a:setSettings', {
        settings: {
          enabled: true,
          mode: 'loopback',
          exposures: [{ id: 'researcher', kind: 'agent', targetId: '  bot-1  ' }]
        },
        token: '  loop-token  '
      })
    )
    expect(result).toBe(fresh)
    const parsed: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    expect(settings.setPreference).toHaveBeenLastCalledWith({ a2aServer: parsed })
    expect(secrets.set).toHaveBeenCalledWith('a2a.token', 'loop-token')
    expect(a2a.apply).toHaveBeenCalledWith(parsed)
    expect(a2a.getState).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(result)).not.toContain('loop-token')
  })

  it('preserves the stored token when omitted and clears it when requested', async () => {
    const fresh: A2aState = {
      settings: { enabled: true, mode: 'lan', exposures: [] },
      status: { available: true, running: true, mode: 'lan', exposures: [] },
      tokenConfigured: true,
      tokenPersisted: true,
      secureStorageAvailable: true
    }
    const a2a = { getState: vi.fn(async () => fresh), apply: vi.fn(async () => undefined) }
    const { invoke, secrets } = setup({
      a2a,
      initialSecrets: { 'a2a.token': 'existing-token' }
    })
    await Promise.resolve(
      invoke('a2a:setSettings', {
        settings: { enabled: true, mode: 'lan', exposures: [] }
      })
    )
    expect(secrets.set).not.toHaveBeenCalled()
    expect(secrets.delete).not.toHaveBeenCalled()
    expect(secrets.data.get('a2a.token')).toBe('existing-token')

    await Promise.resolve(
      invoke('a2a:setSettings', {
        settings: { enabled: true, mode: 'lan', exposures: [] },
        clearToken: true
      })
    )
    expect(secrets.delete).toHaveBeenCalledWith('a2a.token')
    expect(secrets.data.has('a2a.token')).toBe(false)
  })

  it('copies the stored token on the main side without returning it', async () => {
    const { invoke } = setup({ initialSecrets: { 'a2a.token': 'copy-me-token' } })
    await expect(Promise.resolve(invoke('a2a:copyToken'))).resolves.toBeUndefined()
    expect(electron.clipboard).toHaveBeenCalledWith('copy-me-token')

    const empty = setup()
    await expect(Promise.resolve(empty.invoke('a2a:copyToken'))).rejects.toThrow(
      /No A2A bearer token/
    )
    expect(electron.clipboard).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid setSettings input without persisting, storing or applying', async () => {
    const a2a = { getState: vi.fn(), apply: vi.fn() }
    const { invoke, settings, secrets } = setup({ a2a })
    const invalid: unknown[] = [
      undefined,
      {},
      { settings: 'bad' },
      {
        settings: {
          exposures: [
            { id: 'dup', kind: 'agent', targetId: 'a' },
            { id: 'dup', kind: 'team', targetId: 'b' }
          ]
        }
      },
      {
        settings: { enabled: true, mode: 'loopback', exposures: [] },
        token: 'new-token',
        clearToken: true
      },
      {
        settings: { enabled: true, mode: 'loopback', exposures: [] },
        token: 'x'.repeat(257)
      }
    ]
    for (const input of invalid) {
      await expect(Promise.resolve(invoke('a2a:setSettings', input))).rejects.toThrow()
    }
    expect(settings.setPreference).not.toHaveBeenCalled()
    expect(secrets.set).not.toHaveBeenCalled()
    expect(secrets.delete).not.toHaveBeenCalled()
    expect(a2a.apply).not.toHaveBeenCalled()
    expect(a2a.getState).not.toHaveBeenCalled()
  })
})
