import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AcpProfile } from '../../../shared/harness/acp'
import type { RemoteProfile } from '../../../shared/harness/remote'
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

function remoteProfile(id: string, kind: 'opencode' | 'a2a' = 'a2a'): RemoteProfile {
  return kind === 'opencode'
    ? {
        kind: 'opencode',
        id,
        name: `Box ${id}`,
        baseUrl: 'http://127.0.0.1:4096',
        auth: 'none'
      }
    : {
        kind: 'a2a',
        id,
        name: `Remote ${id}`,
        baseUrl: 'https://agent.example',
        cardPath: '/.well-known/agent-card.json',
        auth: 'bearer'
      }
}

function setup(
  options: { savedProfiles?: AcpProfile[]; savedRemoteProfiles?: RemoteProfile[] } = {}
): {
  settings: {
    read: ReturnType<typeof vi.fn>
    setPreference: ReturnType<typeof vi.fn>
  }
  harnesses: {
    snapshot: ReturnType<typeof vi.fn>
    refresh: ReturnType<typeof vi.fn>
    upgrade: ReturnType<typeof vi.fn>
  }
  acpAdapters: {
    refresh: ReturnType<typeof vi.fn>
    apply: ReturnType<typeof vi.fn>
  }
  remoteAdapters: {
    refresh: ReturnType<typeof vi.fn>
    apply: ReturnType<typeof vi.fn>
    recreate: ReturnType<typeof vi.fn>
  }
  secrets: {
    has: ReturnType<typeof vi.fn>
    isPersisted: ReturnType<typeof vi.fn>
    set: ReturnType<typeof vi.fn>
    delete: ReturnType<typeof vi.fn>
  }
  secretValues: Map<string, string>
  secretPersisted: Set<string>
  snapshot: Record<string, unknown>
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  const snapshot = {
    opencode: { id: 'opencode' },
    codex: { id: 'codex' },
    claude: { id: 'claude' }
  }
  let state: {
    acpProfiles?: AcpProfile[]
    remoteProfiles?: RemoteProfile[]
  } = {
    acpProfiles: options.savedProfiles,
    remoteProfiles: options.savedRemoteProfiles
  }
  const settings = {
    read: vi.fn(async () => state),
    setPreference: vi.fn(async (patch: Partial<typeof state>) => {
      state = { ...state, ...patch }
      return { ...patch }
    })
  }
  const harnesses = {
    snapshot: vi.fn(() => snapshot),
    refresh: vi.fn(async () => snapshot),
    upgrade: vi.fn(async () => snapshot)
  }
  const acpAdapters = {
    refresh: vi.fn(async () => undefined),
    apply: vi.fn(async () => undefined)
  }
  const remoteAdapters = {
    refresh: vi.fn(async () => undefined),
    apply: vi.fn(async () => undefined),
    recreate: vi.fn(async () => undefined)
  }
  const secretValues = new Map<string, string>()
  const secretPersisted = new Set<string>()
  const secrets = {
    has: vi.fn(async (key: string) => secretValues.has(key)),
    isPersisted: vi.fn(async (key: string) => secretPersisted.has(key)),
    set: vi.fn(async (key: string, value: string) => {
      secretValues.set(key, value)
      secretPersisted.add(key)
    }),
    delete: vi.fn(async (key: string) => {
      secretValues.delete(key)
      secretPersisted.delete(key)
    })
  }
  registerHarnessHandlers({
    settings,
    harnesses,
    acpAdapters,
    remoteAdapters,
    secrets
  } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return {
    settings,
    harnesses,
    acpAdapters,
    remoteAdapters,
    secrets,
    secretValues,
    secretPersisted,
    snapshot,
    invoke
  }
}

beforeEach(() => {
  electron.handlers.clear()
})

describe('registerHarnessHandlers', () => {
  it('registers every harness channel and returns the snapshot for getState', () => {
    const { invoke, snapshot, harnesses } = setup()

    expect([...electron.handlers.keys()].sort()).toEqual([
      'harness:getAcpProfiles',
      'harness:getRemoteProfiles',
      'harness:getState',
      'harness:refresh',
      'harness:setAcpProfiles',
      'harness:setClaudePath',
      'harness:setRemoteProfileCredential',
      'harness:setRemoteProfiles',
      'harness:upgrade'
    ])
    expect(invoke('harness:getState')).toBe(snapshot)
    expect(harnesses.snapshot).toHaveBeenCalledTimes(1)
  })

  it('parses refresh inputs including the claude id and object form', async () => {
    const { invoke, harnesses, snapshot } = setup()

    await expect(Promise.resolve(invoke('harness:refresh', 'claude'))).resolves.toBe(snapshot)
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, 'claude')

    await expect(Promise.resolve(invoke('harness:refresh', { harness: 'claude' }))).resolves.toBe(
      snapshot
    )
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, 'claude')

    await expect(Promise.resolve(invoke('harness:refresh', null))).resolves.toBe(snapshot)
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, undefined)

    expect(() => invoke('harness:refresh', 'cursor')).toThrow()
  })

  it('defaults upgrade to opencode and routes explicit claude requests', async () => {
    const { invoke, harnesses, snapshot } = setup()

    await expect(Promise.resolve(invoke('harness:upgrade'))).resolves.toBe(snapshot)
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('opencode')

    await expect(Promise.resolve(invoke('harness:upgrade', null))).resolves.toBe(snapshot)
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('opencode')

    await expect(Promise.resolve(invoke('harness:upgrade', 'claude'))).resolves.toBe(snapshot)
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('claude')

    await expect(Promise.resolve(invoke('harness:upgrade', { harness: 'claude' }))).resolves.toBe(
      snapshot
    )
    expect(harnesses.upgrade).toHaveBeenLastCalledWith('claude')

    expect(() => invoke('harness:upgrade', 'cursor')).toThrow()
  })

  it('sets the trimmed claude path, clears for empty/null and refreshes claude', async () => {
    const { invoke, settings, harnesses, snapshot } = setup()

    await expect(
      Promise.resolve(invoke('harness:setClaudePath', { path: '  /usr/local/bin/claude  ' }))
    ).resolves.toBe(snapshot)
    expect(settings.setPreference).toHaveBeenLastCalledWith({
      claudePath: '/usr/local/bin/claude'
    })
    expect(harnesses.refresh).toHaveBeenLastCalledWith(true, 'claude')

    await expect(Promise.resolve(invoke('harness:setClaudePath', { path: null }))).resolves.toBe(
      snapshot
    )
    expect(settings.setPreference).toHaveBeenLastCalledWith({ claudePath: undefined })

    await expect(Promise.resolve(invoke('harness:setClaudePath', { path: '   ' }))).resolves.toBe(
      snapshot
    )
    expect(settings.setPreference).toHaveBeenLastCalledWith({ claudePath: undefined })
    expect(harnesses.refresh).toHaveBeenCalledTimes(3)
    expect(
      harnesses.refresh.mock.calls.every((call) => call[0] === true && call[1] === 'claude')
    ).toBe(true)
  })

  it('rejects invalid setClaudePath input without writing settings or refreshing', async () => {
    const { invoke, settings, harnesses } = setup()

    await expect(Promise.resolve(invoke('harness:setClaudePath', { path: 42 }))).rejects.toThrow()
    await expect(Promise.resolve(invoke('harness:setClaudePath', {}))).rejects.toThrow()
    await expect(
      Promise.resolve(invoke('harness:setClaudePath', { path: 'x'.repeat(1025) }))
    ).rejects.toThrow()
    expect(settings.setPreference).not.toHaveBeenCalled()
    expect(harnesses.refresh).not.toHaveBeenCalled()
  })

  it('returns saved ACP profiles and refreshes adapters on getAcpProfiles', async () => {
    const saved: AcpProfile[] = [
      { id: 'custom', name: 'Custom ACP', command: 'custom-acp', args: ['acp'], env: {} }
    ]
    const { invoke, settings, acpAdapters } = setup({ savedProfiles: saved })

    await expect(Promise.resolve(invoke('harness:getAcpProfiles'))).resolves.toEqual(saved)
    expect(settings.read).toHaveBeenCalledTimes(1)
    expect(acpAdapters.refresh).toHaveBeenCalledTimes(1)
    expect(acpAdapters.apply).not.toHaveBeenCalled()
  })

  it('keeps an explicitly empty saved ACP profile list instead of discovering', async () => {
    const { invoke, acpAdapters } = setup({ savedProfiles: [] })

    await expect(Promise.resolve(invoke('harness:getAcpProfiles'))).resolves.toEqual([])
    expect(acpAdapters.refresh).toHaveBeenCalledTimes(1)
  })

  it('validates, persists and applies ACP profiles on setAcpProfiles', async () => {
    const { invoke, settings, acpAdapters } = setup()
    const expected: AcpProfile[] = [
      { id: 'custom', name: 'Custom ACP', command: 'custom-acp', args: [], env: {} }
    ]

    await expect(
      Promise.resolve(
        invoke('harness:setAcpProfiles', {
          profiles: [{ id: ' custom ', name: ' Custom ACP ', command: ' custom-acp ' }]
        })
      )
    ).resolves.toEqual(expected)
    expect(settings.setPreference).toHaveBeenLastCalledWith({ acpProfiles: expected })
    expect(acpAdapters.apply).toHaveBeenCalledWith(expected)
    expect(acpAdapters.refresh).not.toHaveBeenCalled()
  })

  it('accepts an empty ACP profile list to disable discovery', async () => {
    const { invoke, settings, acpAdapters } = setup()

    await expect(
      Promise.resolve(invoke('harness:setAcpProfiles', { profiles: [] }))
    ).resolves.toEqual([])
    expect(settings.setPreference).toHaveBeenLastCalledWith({ acpProfiles: [] })
    expect(acpAdapters.apply).toHaveBeenCalledWith([])
  })

  it('rejects invalid setAcpProfiles input without persisting or applying', async () => {
    const { invoke, settings, acpAdapters } = setup()
    const invalid: unknown[] = [
      undefined,
      {},
      { profiles: 'bad' },
      { profiles: [{ id: 'Bad ID', name: 'A', command: 'a' }] },
      {
        profiles: [
          { id: 'dup', name: 'A', command: 'a' },
          { id: 'dup', name: 'B', command: 'b' }
        ]
      }
    ]

    for (const input of invalid) {
      await expect(Promise.resolve(invoke('harness:setAcpProfiles', input))).rejects.toThrow()
    }
    expect(settings.setPreference).not.toHaveBeenCalled()
    expect(acpAdapters.apply).not.toHaveBeenCalled()
  })

  it('returns saved remote profiles with credential presence and refreshes adapters', async () => {
    const saved = [remoteProfile('eve'), remoteProfile('box', 'opencode')]
    const { invoke, remoteAdapters, secrets, secretValues, secretPersisted } = setup({
      savedRemoteProfiles: saved
    })
    secretValues.set('remote.a2a.eve.token', 'secret-token')
    secretPersisted.add('remote.a2a.eve.token')

    await expect(Promise.resolve(invoke('harness:getRemoteProfiles'))).resolves.toEqual({
      profiles: saved,
      credentials: {
        eve: { configured: true, persisted: true },
        box: { configured: false, persisted: false }
      }
    })
    expect(remoteAdapters.refresh).toHaveBeenCalledTimes(1)
    expect(secrets.has).toHaveBeenCalledWith('remote.a2a.eve.token')
    expect(secrets.isPersisted).toHaveBeenCalledWith('remote.opencode.box.password')
  })

  it('validates, persists, applies and drops orphaned secrets on setRemoteProfiles', async () => {
    const previous = [remoteProfile('eve'), remoteProfile('box', 'opencode')]
    const { invoke, settings, remoteAdapters, secrets, secretValues, secretPersisted } = setup({
      savedRemoteProfiles: previous
    })
    secretValues.set('remote.a2a.eve.token', 'old-token')
    secretPersisted.add('remote.a2a.eve.token')
    secretValues.set('remote.opencode.box.password', 'box-password')
    secretPersisted.add('remote.opencode.box.password')

    const next = [
      {
        kind: 'opencode',
        id: 'box',
        name: ' Box ',
        baseUrl: ' http://127.0.0.1:4096/ ',
        auth: 'basic'
      },
      {
        kind: 'a2a',
        id: 'new-agent',
        name: 'New Agent',
        baseUrl: 'https://new.example'
      }
    ]
    await expect(
      Promise.resolve(invoke('harness:setRemoteProfiles', { profiles: next }))
    ).resolves.toEqual([
      {
        kind: 'opencode',
        id: 'box',
        name: 'Box',
        baseUrl: 'http://127.0.0.1:4096',
        auth: 'basic'
      },
      {
        kind: 'a2a',
        id: 'new-agent',
        name: 'New Agent',
        baseUrl: 'https://new.example',
        cardPath: '/.well-known/agent-card.json',
        auth: 'none'
      }
    ])
    expect(settings.setPreference).toHaveBeenLastCalledWith({
      remoteProfiles: [
        {
          kind: 'opencode',
          id: 'box',
          name: 'Box',
          baseUrl: 'http://127.0.0.1:4096',
          auth: 'basic'
        },
        {
          kind: 'a2a',
          id: 'new-agent',
          name: 'New Agent',
          baseUrl: 'https://new.example',
          cardPath: '/.well-known/agent-card.json',
          auth: 'none'
        }
      ]
    })
    expect(remoteAdapters.apply).toHaveBeenCalledWith([
      {
        kind: 'opencode',
        id: 'box',
        name: 'Box',
        baseUrl: 'http://127.0.0.1:4096',
        auth: 'basic'
      },
      {
        kind: 'a2a',
        id: 'new-agent',
        name: 'New Agent',
        baseUrl: 'https://new.example',
        cardPath: '/.well-known/agent-card.json',
        auth: 'none'
      }
    ])
    expect(secrets.delete).toHaveBeenCalledWith('remote.a2a.eve.token')
    expect(secretValues.has('remote.opencode.box.password')).toBe(true)
    expect(secretValues.has('remote.a2a.eve.token')).toBe(false)
    expect(secrets.delete).toHaveBeenCalledTimes(1)
  })

  it('drops a stored credential when the profile endpoint changes', async () => {
    const previous = [
      {
        kind: 'opencode' as const,
        id: 'moved',
        name: 'Moved',
        baseUrl: 'http://old.example:4096',
        auth: 'basic' as const
      }
    ]
    const { invoke, secrets, secretValues, secretPersisted } = setup({
      savedRemoteProfiles: previous
    })
    secretValues.set('remote.opencode.moved.password', 'old-secret')
    secretPersisted.add('remote.opencode.moved.password')

    await expect(
      Promise.resolve(
        invoke('harness:setRemoteProfiles', {
          profiles: [
            {
              kind: 'opencode',
              id: 'moved',
              name: 'Moved',
              baseUrl: 'http://new.example:4096',
              auth: 'basic'
            }
          ]
        })
      )
    ).resolves.toMatchObject([{ baseUrl: 'http://new.example:4096' }])
    expect(secrets.delete).toHaveBeenCalledWith('remote.opencode.moved.password')
    expect(secretValues.has('remote.opencode.moved.password')).toBe(false)
  })

  it('drops a stored credential when an A2A profile card path changes', async () => {
    const previous = [remoteProfile('eve')]
    const { invoke, secrets, secretValues, secretPersisted } = setup({
      savedRemoteProfiles: previous
    })
    secretValues.set('remote.a2a.eve.token', 'old-token')
    secretPersisted.add('remote.a2a.eve.token')

    await expect(
      Promise.resolve(
        invoke('harness:setRemoteProfiles', {
          profiles: [{ ...remoteProfile('eve'), cardPath: '/moved/.well-known/agent-card.json' }]
        })
      )
    ).resolves.toMatchObject([{ cardPath: '/moved/.well-known/agent-card.json' }])
    expect(secrets.delete).toHaveBeenCalledWith('remote.a2a.eve.token')
    expect(secretValues.has('remote.a2a.eve.token')).toBe(false)
  })

  it('rejects invalid setRemoteProfiles input without persisting, applying or deleting secrets', async () => {
    const previous = [remoteProfile('eve')]
    const { invoke, settings, remoteAdapters, secrets } = setup({
      savedRemoteProfiles: previous
    })
    const invalid: unknown[] = [
      undefined,
      {},
      { profiles: 'bad' },
      { profiles: [{ kind: 'a2a', id: 'Bad ID', name: 'A', baseUrl: 'https://x.example' }] },
      { profiles: [{ kind: 'a2a', id: 'x', name: 'A', baseUrl: 'ftp://x.example' }] },
      {
        profiles: [
          remoteProfile('dup'),
          {
            ...remoteProfile('dup'),
            kind: 'opencode',
            baseUrl: 'http://127.0.0.1:4096',
            auth: 'none'
          }
        ]
      }
    ]
    for (const input of invalid) {
      await expect(Promise.resolve(invoke('harness:setRemoteProfiles', input))).rejects.toThrow()
    }
    expect(settings.setPreference).not.toHaveBeenCalled()
    expect(remoteAdapters.apply).not.toHaveBeenCalled()
    expect(secrets.delete).not.toHaveBeenCalled()
  })

  it('sets and clears one remote profile credential without storing it in settings', async () => {
    const saved = [remoteProfile('eve'), remoteProfile('box', 'opencode')]
    const { invoke, settings, secrets, remoteAdapters, secretValues } = setup({
      savedRemoteProfiles: saved
    })

    await expect(
      Promise.resolve(
        invoke('harness:setRemoteProfileCredential', { profileId: 'eve', value: 'token-1' })
      )
    ).resolves.toEqual({ configured: true, persisted: true })
    expect(secrets.set).toHaveBeenCalledWith('remote.a2a.eve.token', 'token-1')
    expect(secretValues.get('remote.a2a.eve.token')).toBe('token-1')
    expect(remoteAdapters.recreate).toHaveBeenCalledTimes(1)
    expect(settings.setPreference).not.toHaveBeenCalled()

    await expect(
      Promise.resolve(
        invoke('harness:setRemoteProfileCredential', {
          profileId: 'box',
          value: 'password-1'
        })
      )
    ).resolves.toEqual({ configured: true, persisted: true })
    expect(secrets.set).toHaveBeenLastCalledWith('remote.opencode.box.password', 'password-1')

    await expect(
      Promise.resolve(
        invoke('harness:setRemoteProfileCredential', { profileId: 'eve', value: null })
      )
    ).resolves.toEqual({ configured: false, persisted: false })
    expect(secrets.delete).toHaveBeenCalledWith('remote.a2a.eve.token')
    expect(secretValues.has('remote.a2a.eve.token')).toBe(false)
    expect(remoteAdapters.recreate).toHaveBeenCalledTimes(3)

    await expect(
      Promise.resolve(
        invoke('harness:setRemoteProfileCredential', { profileId: 'missing', value: 'x' })
      )
    ).rejects.toThrow('Remote profile not found: missing')
    expect(secrets.set).toHaveBeenCalledTimes(2)
    await expect(
      Promise.resolve(invoke('harness:setRemoteProfileCredential', { profileId: 'eve', value: '' }))
    ).rejects.toThrow()
  })
})
