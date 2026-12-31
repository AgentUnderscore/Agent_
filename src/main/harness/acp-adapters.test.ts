import { describe, expect, it, vi } from 'vitest'
import type { AcpProfile } from '../../shared/harness/acp'
import type { RuntimeAdapter } from '../../shared/harness/runtime'
import { AcpProfileAdapters } from './acp-adapters'
import { RuntimeAdapterRegistry } from './registry'

function profile(id: string, overrides: Partial<AcpProfile> = {}): AcpProfile {
  return { id, name: `Profile ${id}`, command: 'agy', args: [], env: {}, ...overrides }
}

function fakeAdapter(id: string): RuntimeAdapter {
  return {
    id,
    name: `Fake ${id}`,
    probe: async () => ({ available: true }),
    capabilities: async () => ({}) as never,
    openSession: async () => {
      throw new Error('unused')
    }
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) await Promise.resolve()
}

describe('AcpProfileAdapters sync', () => {
  it('registers acp:<id> adapters and keeps non-ACP adapters', () => {
    const registry = new RuntimeAdapterRegistry()
    const opencode = fakeAdapter('opencode')
    registry.register(opencode)
    const adapters = new AcpProfileAdapters(registry, () => [])

    adapters.sync([profile('agy'), profile('team')])

    expect(registry.list().map((adapter) => adapter.id)).toEqual([
      'opencode',
      'acp:agy',
      'acp:team'
    ])
    expect(registry.get('acp:agy')?.name).toBe('Profile agy')
    expect(registry.require('opencode')).toBe(opencode)
  })

  it('is a no-op for an unchanged list, then replaces, removes and preserves others', () => {
    const registry = new RuntimeAdapterRegistry()
    const opencode = fakeAdapter('opencode')
    registry.register(opencode)
    const adapters = new AcpProfileAdapters(registry, () => [])
    const initial = [profile('agy'), profile('team')]
    adapters.sync(initial)
    const firstAgy = registry.get('acp:agy')
    const firstTeam = registry.get('acp:team')

    adapters.sync([profile('agy'), profile('team')])
    expect(registry.get('acp:agy')).toBe(firstAgy)
    expect(registry.get('acp:team')).toBe(firstTeam)

    adapters.sync([profile('agy', { command: 'other-agy' }), profile('new')])
    expect(registry.has('acp:team')).toBe(false)
    expect(registry.get('acp:agy')).not.toBe(firstAgy)
    expect(registry.get('acp:agy')?.name).toBe('Profile agy')
    expect(registry.has('acp:new')).toBe(true)
    expect(registry.require('opencode')).toBe(opencode)

    adapters.sync([])
    expect(registry.list().map((adapter) => adapter.id)).toEqual(['opencode'])
    expect(registry.require('opencode')).toBe(opencode)
  })
})

describe('AcpProfileAdapters refresh', () => {
  it('reads the profile source and serializes overlapping refresh calls', async () => {
    const registry = new RuntimeAdapterRegistry()
    const resolvers: Array<(profiles: AcpProfile[]) => void> = []
    const readProfiles = vi.fn(
      () =>
        new Promise<AcpProfile[]>((resolve) => {
          resolvers.push(resolve)
        })
    )
    const adapters = new AcpProfileAdapters(registry, readProfiles)

    const first = adapters.refresh()
    const second = adapters.refresh()
    await flushMicrotasks()
    expect(readProfiles).toHaveBeenCalledTimes(1)

    resolvers[0]!([profile('one')])
    await first
    expect(registry.has('acp:one')).toBe(true)
    await flushMicrotasks()
    expect(readProfiles).toHaveBeenCalledTimes(2)

    resolvers[1]!([profile('two')])
    await second
    expect(registry.has('acp:one')).toBe(false)
    expect(registry.has('acp:two')).toBe(true)
  })

  it('rejects a failed read and still runs the next refresh', async () => {
    const registry = new RuntimeAdapterRegistry()
    const readProfiles = vi
      .fn<() => Promise<AcpProfile[]>>()
      .mockRejectedValueOnce(new Error('read failed'))
      .mockResolvedValueOnce([profile('recovered')])
    const adapters = new AcpProfileAdapters(registry, readProfiles)

    await expect(adapters.refresh()).rejects.toThrow('read failed')
    expect(registry.list()).toEqual([])
    await expect(adapters.refresh()).resolves.toBeUndefined()
    expect(registry.has('acp:recovered')).toBe(true)
  })

  it('accepts a synchronous profile source', async () => {
    const registry = new RuntimeAdapterRegistry()
    const adapters = new AcpProfileAdapters(registry, () => [profile('sync')])
    await adapters.refresh()
    expect(registry.get('acp:sync')?.name).toBe('Profile sync')
  })

  it('skips a stale refresh result when a direct sync runs while the read is pending', async () => {
    const registry = new RuntimeAdapterRegistry()
    const resolvers: Array<(profiles: AcpProfile[]) => void> = []
    const readProfiles = vi.fn(
      () =>
        new Promise<AcpProfile[]>((resolve) => {
          resolvers.push(resolve)
        })
    )
    const adapters = new AcpProfileAdapters(registry, readProfiles)

    const refresh = adapters.refresh()
    await flushMicrotasks()
    expect(readProfiles).toHaveBeenCalledTimes(1)

    adapters.sync([profile('direct')])
    resolvers[0]!([profile('stale')])
    await refresh

    expect(registry.list().map((adapter) => adapter.id)).toEqual(['acp:direct'])
  })
})

describe('AcpProfileAdapters apply', () => {
  it('runs behind an in-flight refresh so the applied profiles are the final registry state', async () => {
    const registry = new RuntimeAdapterRegistry()
    const resolvers: Array<(profiles: AcpProfile[]) => void> = []
    const readProfiles = vi.fn(
      () =>
        new Promise<AcpProfile[]>((resolve) => {
          resolvers.push(resolve)
        })
    )
    const adapters = new AcpProfileAdapters(registry, readProfiles)

    const refresh = adapters.refresh()
    await flushMicrotasks()
    const applied = adapters.apply([profile('saved')])
    resolvers[0]!([profile('stale')])

    await refresh
    await applied

    expect(readProfiles).toHaveBeenCalledTimes(1)
    expect(registry.list().map((adapter) => adapter.id)).toEqual(['acp:saved'])
  })

  it('keeps applying a new list after a failed queued refresh', async () => {
    const registry = new RuntimeAdapterRegistry()
    const readProfiles = vi
      .fn<() => Promise<AcpProfile[]>>()
      .mockRejectedValueOnce(new Error('denied'))
    const adapters = new AcpProfileAdapters(registry, readProfiles)

    const refresh = adapters.refresh()
    const applied = adapters.apply([profile('saved')])

    await expect(refresh).rejects.toThrow('denied')
    await expect(applied).resolves.toBeUndefined()
    expect(registry.list().map((adapter) => adapter.id)).toEqual(['acp:saved'])
  })
})
