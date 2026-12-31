import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AcpProfile } from '../../../shared/harness/acp'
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

function setup(options: { savedProfiles?: AcpProfile[] } = {}): {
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
  snapshot: Record<string, unknown>
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  const snapshot = {
    opencode: { id: 'opencode' },
    codex: { id: 'codex' },
    claude: { id: 'claude' }
  }
  const settings = {
    read: vi.fn(async () => ({ acpProfiles: options.savedProfiles })),
    setPreference: vi.fn(
      async (patch: { claudePath?: string; acpProfiles?: AcpProfile[] }) => ({
        ...patch
      })
    )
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
  registerHarnessHandlers({ settings, harnesses, acpAdapters } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return { settings, harnesses, acpAdapters, snapshot, invoke }
}

beforeEach(() => {
  electron.handlers.clear()
})

describe('registerHarnessHandlers', () => {
  it('registers every harness channel and returns the snapshot for getState', () => {
    const { invoke, snapshot, harnesses } = setup()

    expect([...electron.handlers.keys()].sort()).toEqual([
      'harness:getAcpProfiles',
      'harness:getState',
      'harness:refresh',
      'harness:setAcpProfiles',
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
})
