import { describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_MIN_VERSION,
  type HarnessProbeResult,
  type HarnessSnapshot
} from '../../shared/harness'
import { HarnessService } from './service'

interface SetupOptions {
  now?: () => number
  cacheMs?: number
  includeClaude?: boolean
}

function setup(options: SetupOptions = {}): {
  service: HarnessService
  probeVersion: ReturnType<typeof vi.fn>
  fetchLatest: ReturnType<typeof vi.fn>
  upgrade: ReturnType<typeof vi.fn>
  claude: {
    probeVersion: ReturnType<typeof vi.fn>
    fetchLatest: ReturnType<typeof vi.fn>
    upgrade: ReturnType<typeof vi.fn>
  }
  snapshots: HarnessSnapshot[]
} {
  const probeVersion = vi.fn(async (): Promise<HarnessProbeResult> => ({
    status: 'found',
    version: '2.4.0'
  }))
  const fetchLatest = vi.fn(async (): Promise<string> => '2.6.0')
  const upgrade = vi.fn(async (): Promise<void> => undefined)
  const claude = {
    probeVersion: vi.fn(async (): Promise<HarnessProbeResult> => ({
      status: 'found',
      version: '2.1.330',
      path: '/usr/local/bin/claude',
      auth: { authenticated: true, method: 'claude.ai', email: 'dev@example.com' }
    })),
    fetchLatest: vi.fn(async (): Promise<string> => '2.1.340'),
    upgrade: vi.fn(async (): Promise<void> => undefined)
  }
  const service = new HarnessService({
    probeVersion,
    fetchLatest,
    upgrade,
    ...(options.includeClaude === false ? {} : { claude }),
    ...(options.now ? { now: options.now } : {}),
    ...(options.cacheMs !== undefined ? { cacheMs: options.cacheMs } : {})
  })
  const snapshots: HarnessSnapshot[] = []
  service.onState((snapshot) => snapshots.push(snapshot))
  return { service, probeVersion, fetchLatest, upgrade, claude, snapshots }
}

describe('HarnessService with Claude', () => {
  it('snapshots claude as checking and populates version, path and auth when probed', async () => {
    const { service, claude, probeVersion, fetchLatest } = setup()

    expect(service.snapshot().claude).toMatchObject({
      id: 'claude',
      health: 'checking',
      installed: false,
      minimumVersion: CLAUDE_MIN_VERSION,
      updating: false
    })

    await service.start()
    expect(claude.probeVersion).toHaveBeenCalledTimes(1)
    expect(claude.fetchLatest).toHaveBeenCalledTimes(1)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(service.snapshot().claude).toMatchObject({
      id: 'claude',
      health: 'update-available',
      installed: true,
      version: '2.1.330',
      minimumVersion: CLAUDE_MIN_VERSION,
      latestVersion: '2.1.340',
      path: '/usr/local/bin/claude',
      auth: { authenticated: true, method: 'claude.ai', email: 'dev@example.com' },
      updating: false
    })
    expect(service.snapshot().claude.checkedAt).toEqual(expect.any(Number))
  })

  it('refreshes only claude when targeted and reuses or forces the latest cache', async () => {
    const { service, claude, probeVersion, fetchLatest } = setup()
    await service.start()

    await service.refresh(false, 'claude')
    expect(claude.probeVersion).toHaveBeenCalledTimes(2)
    expect(claude.fetchLatest).toHaveBeenCalledTimes(1)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)

    await service.refresh(true, 'claude')
    expect(claude.probeVersion).toHaveBeenCalledTimes(3)
    expect(claude.fetchLatest).toHaveBeenCalledTimes(2)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
  })

  it('upgrades claude, re-probes with a forced latest fetch and ignores a duplicate upgrade', async () => {
    const { service, claude, probeVersion, fetchLatest, upgrade, snapshots } = setup()
    await service.start()

    let finish!: () => void
    claude.upgrade.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    claude.probeVersion.mockResolvedValueOnce({
      status: 'found',
      version: '2.1.350',
      path: '/usr/local/bin/claude',
      auth: { authenticated: true }
    })
    claude.fetchLatest.mockResolvedValueOnce('2.1.350')

    const upgrading = service.upgrade('claude')
    expect(claude.upgrade).toHaveBeenCalledTimes(1)
    expect(upgrade).not.toHaveBeenCalled()
    expect(service.snapshot().claude.updating).toBe(true)

    const expectedDuplicate = service.snapshot()
    await expect(service.upgrade('claude')).resolves.toEqual(expectedDuplicate)
    expect(claude.upgrade).toHaveBeenCalledTimes(1)

    finish()
    const final = await upgrading
    expect(claude.probeVersion).toHaveBeenCalledTimes(2)
    expect(claude.fetchLatest).toHaveBeenCalledTimes(2)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(final.claude).toMatchObject({
      updating: false,
      version: '2.1.350',
      latestVersion: '2.1.350',
      health: 'ok'
    })
    expect(service.snapshot().claude.updating).toBe(false)
    expect(snapshots.some((snapshot) => snapshot.claude.updating)).toBe(true)
    expect(snapshots.at(-1)?.claude.updating).toBe(false)
  })

  it('records a claude upgrade failure without re-probing or touching opencode', async () => {
    const { service, claude, probeVersion, fetchLatest, upgrade } = setup()
    await service.start()
    claude.upgrade.mockRejectedValueOnce(new Error('claude update failed'))

    const result = await service.upgrade('claude')
    expect(claude.probeVersion).toHaveBeenCalledTimes(1)
    expect(claude.fetchLatest).toHaveBeenCalledTimes(1)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(upgrade).not.toHaveBeenCalled()
    expect(result.claude).toMatchObject({
      updating: false,
      upgradeError: 'claude update failed'
    })
    expect(result.opencode.upgradeError).toBeUndefined()
  })

  it('returns a fixed missing claude status when claude deps are absent', async () => {
    const { service, probeVersion, fetchLatest } = setup({ includeClaude: false })
    const expected = {
      id: 'claude',
      health: 'missing',
      installed: false,
      minimumVersion: CLAUDE_MIN_VERSION,
      updating: false
    }
    expect(service.snapshot().claude).toEqual(expected)

    await service.start()
    expect(service.snapshot().claude).toEqual(expected)
    await service.refresh(false, 'claude')
    await service.refresh(true, 'claude')
    await service.upgrade('claude')
    expect(service.snapshot().claude).toEqual(expected)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
  })

  it('classifies claude health against CLAUDE_MIN_VERSION and the latest release', async () => {
    const { service, claude } = setup()

    claude.probeVersion.mockResolvedValueOnce({
      status: 'found',
      version: '2.1.300',
      path: '/usr/bin/claude'
    })
    const belowMinimum = await service.refresh(false, 'claude')
    expect(belowMinimum.claude).toMatchObject({
      installed: true,
      health: 'update-required',
      version: '2.1.300',
      minimumVersion: CLAUDE_MIN_VERSION,
      latestVersion: '2.1.340'
    })

    claude.probeVersion.mockResolvedValueOnce({
      status: 'found',
      version: '2.1.327',
      path: '/usr/bin/claude'
    })
    const atMinimum = await service.refresh(false, 'claude')
    expect(atMinimum.claude).toMatchObject({
      installed: true,
      health: 'update-available',
      version: '2.1.327',
      minimumVersion: CLAUDE_MIN_VERSION,
      latestVersion: '2.1.340'
    })

    claude.probeVersion.mockResolvedValueOnce({
      status: 'found',
      version: '2.1.340',
      path: '/usr/bin/claude'
    })
    const current = await service.refresh(false, 'claude')
    expect(current.claude).toMatchObject({
      installed: true,
      health: 'ok',
      version: '2.1.340',
      minimumVersion: CLAUDE_MIN_VERSION,
      latestVersion: '2.1.340'
    })
  })

  it('passes claude path and unauthenticated auth details through to the status', async () => {
    const { service, claude } = setup()

    claude.probeVersion.mockResolvedValueOnce({
      status: 'found',
      version: '2.1.330',
      path: '/custom/claude',
      auth: { authenticated: false, error: 'not signed in' }
    })
    const unauthenticated = await service.refresh(false, 'claude')
    expect(unauthenticated.claude).toMatchObject({
      installed: true,
      health: 'update-available',
      path: '/custom/claude',
      auth: { authenticated: false, error: 'not signed in' }
    })

    claude.probeVersion.mockResolvedValueOnce({
      status: 'error',
      message: 'permission denied',
      path: '/broken/claude'
    })
    const errored = await service.refresh(false, 'claude')
    expect(errored.claude).toMatchObject({
      installed: false,
      health: 'error',
      probeError: 'permission denied',
      path: '/broken/claude'
    })
    expect(errored.claude.version).toBeUndefined()
  })
})
