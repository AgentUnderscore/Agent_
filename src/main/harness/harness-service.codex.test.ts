import { describe, expect, it, vi } from 'vitest'
import {
  CODEX_MIN_VERSION,
  OPENCODE_MIN_VERSION,
  type HarnessProbeResult,
  type HarnessSnapshot
} from '../../shared/harness'
import { HarnessService } from './service'

interface SetupOptions {
  now?: () => number
  cacheMs?: number
  includeCodex?: boolean
}

function setup(options: SetupOptions = {}): {
  service: HarnessService
  probeVersion: ReturnType<typeof vi.fn>
  serverVersion: ReturnType<typeof vi.fn>
  fetchLatest: ReturnType<typeof vi.fn>
  upgrade: ReturnType<typeof vi.fn>
  restartService: ReturnType<typeof vi.fn>
  codex: {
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
  const serverVersion = vi.fn((): string | undefined => undefined)
  const fetchLatest = vi.fn(async (): Promise<string> => '2.6.0')
  const upgrade = vi.fn(async (): Promise<void> => undefined)
  const restartService = vi.fn(async (): Promise<void> => undefined)
  const codex = {
    probeVersion: vi.fn(async (): Promise<HarnessProbeResult> => ({
      status: 'found',
      version: '0.150.0'
    })),
    fetchLatest: vi.fn(async (): Promise<string> => '0.151.0'),
    upgrade: vi.fn(async (): Promise<void> => undefined)
  }
  const service = new HarnessService({
    probeVersion,
    serverVersion,
    fetchLatest,
    upgrade,
    restartService,
    ...(options.includeCodex === false ? {} : { codex }),
    ...(options.now ? { now: options.now } : {}),
    ...(options.cacheMs !== undefined ? { cacheMs: options.cacheMs } : {})
  })
  const snapshots: HarnessSnapshot[] = []
  service.onState((snapshot) => snapshots.push(snapshot))
  return {
    service,
    probeVersion,
    serverVersion,
    fetchLatest,
    upgrade,
    restartService,
    codex,
    snapshots
  }
}

describe('HarnessService with Codex', () => {
  it('snapshots both harnesses and probes both with independent latest fetches on start', async () => {
    const { service, probeVersion, fetchLatest, codex } = setup()

    expect(service.snapshot().opencode).toMatchObject({
      id: 'opencode',
      health: 'checking',
      minimumVersion: OPENCODE_MIN_VERSION
    })
    expect(service.snapshot().codex).toMatchObject({
      id: 'codex',
      health: 'checking',
      minimumVersion: CODEX_MIN_VERSION
    })

    await service.start()
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(codex.probeVersion).toHaveBeenCalledTimes(1)
    expect(codex.fetchLatest).toHaveBeenCalledTimes(1)
    expect(service.snapshot().opencode).toMatchObject({
      id: 'opencode',
      health: 'update-available',
      installed: true,
      version: '2.4.0',
      latestVersion: '2.6.0'
    })
    expect(service.snapshot().codex).toMatchObject({
      id: 'codex',
      health: 'update-available',
      installed: true,
      version: '0.150.0',
      minimumVersion: CODEX_MIN_VERSION,
      latestVersion: '0.151.0'
    })
  })

  it('refreshes only the requested harness', async () => {
    const { service, probeVersion, fetchLatest, codex } = setup()
    await service.start()

    await service.refresh(false, 'codex')
    expect(codex.probeVersion).toHaveBeenCalledTimes(2)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(codex.fetchLatest).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)

    await service.refresh(true, 'opencode')
    expect(probeVersion).toHaveBeenCalledTimes(2)
    expect(codex.probeVersion).toHaveBeenCalledTimes(2)
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    expect(codex.fetchLatest).toHaveBeenCalledTimes(1)
  })

  it('upgrades codex, re-probes and forces latest, ignoring a duplicate upgrade while updating', async () => {
    const { service, probeVersion, fetchLatest, upgrade, codex, snapshots } = setup()
    await service.start()

    let finish!: () => void
    codex.upgrade.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    codex.probeVersion.mockResolvedValueOnce({ status: 'found', version: '0.152.0' })
    codex.fetchLatest.mockResolvedValueOnce('0.152.0')

    const upgrading = service.upgrade('codex')
    expect(codex.upgrade).toHaveBeenCalledTimes(1)
    expect(upgrade).not.toHaveBeenCalled()
    expect(service.snapshot().codex.updating).toBe(true)

    const expectedDuplicate = service.snapshot()
    await expect(service.upgrade('codex')).resolves.toEqual(expectedDuplicate)
    expect(codex.upgrade).toHaveBeenCalledTimes(1)

    finish()
    const final = await upgrading
    expect(codex.probeVersion).toHaveBeenCalledTimes(2)
    expect(codex.fetchLatest).toHaveBeenCalledTimes(2)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(final.codex).toMatchObject({
      updating: false,
      version: '0.152.0',
      latestVersion: '0.152.0',
      health: 'ok'
    })
    expect(service.snapshot().codex.updating).toBe(false)
    expect(snapshots.some((snapshot) => snapshot.codex.updating)).toBe(true)
    expect(snapshots.at(-1)?.codex.updating).toBe(false)
  })

  it('records a codex upgrade failure without re-probing either harness', async () => {
    const { service, probeVersion, fetchLatest, codex, snapshots } = setup()
    await service.start()
    codex.upgrade.mockRejectedValueOnce(new Error('codex update failed'))

    const result = await service.upgrade('codex')
    expect(codex.probeVersion).toHaveBeenCalledTimes(1)
    expect(codex.fetchLatest).toHaveBeenCalledTimes(1)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(result.codex).toMatchObject({
      updating: false,
      upgradeError: 'codex update failed'
    })
    expect(result.opencode.upgradeError).toBeUndefined()
    expect(snapshots.at(-1)?.codex.upgradeError).toBe('codex update failed')
  })

  it('returns a fixed missing codex status when codex deps are absent', async () => {
    const { service, probeVersion, fetchLatest } = setup({ includeCodex: false })
    const expected = {
      id: 'codex',
      health: 'missing',
      installed: false,
      minimumVersion: CODEX_MIN_VERSION,
      updating: false
    }
    expect(service.snapshot().codex).toEqual(expected)

    await service.start()
    expect(service.snapshot().codex).toEqual(expected)
    await service.refresh(false, 'codex')
    await service.refresh(true, 'codex')
    await service.upgrade('codex')
    expect(service.snapshot().codex).toEqual(expected)
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
  })

  it('keeps the latest-release cache and staleness independent per harness', async () => {
    let now = 1_000
    const { service, fetchLatest, codex } = setup({ now: () => now, cacheMs: 1_000 })
    await service.start()
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(codex.fetchLatest).toHaveBeenCalledTimes(1)

    now += 1_000
    await service.refresh(false, 'codex')
    expect(codex.fetchLatest).toHaveBeenCalledTimes(2)
    expect(fetchLatest).toHaveBeenCalledTimes(1)

    await service.refresh(false, 'opencode')
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    expect(codex.fetchLatest).toHaveBeenCalledTimes(2)

    now += 500
    await service.refresh(false, 'codex')
    expect(codex.fetchLatest).toHaveBeenCalledTimes(2)
  })

  it('classifies codex probe and latest fetch errors independently of opencode', async () => {
    const { service, codex } = setup()
    codex.probeVersion.mockResolvedValueOnce({ status: 'error', message: 'codex probe failed' })
    codex.fetchLatest.mockRejectedValueOnce(new Error('registry down'))

    await service.refresh()
    expect(service.snapshot().codex).toMatchObject({
      health: 'error',
      installed: false,
      probeError: 'codex probe failed',
      latestError: 'registry down'
    })
    expect(service.snapshot().opencode).toMatchObject({
      health: 'update-available',
      probeError: undefined,
      latestError: undefined
    })

    codex.probeVersion.mockRejectedValueOnce(new Error('probe crashed'))
    await service.refresh(false, 'codex')
    expect(service.snapshot().codex).toMatchObject({
      health: 'error',
      installed: false,
      probeError: 'probe crashed',
      latestVersion: '0.151.0'
    })
    expect(service.snapshot().codex.latestError).toBeUndefined()
  })

  it('classifies codex as missing or update-required based on the installed version', async () => {
    const { service, codex } = setup()
    codex.probeVersion.mockResolvedValueOnce({ status: 'missing' })
    await service.refresh(false, 'codex')
    expect(service.snapshot().codex).toMatchObject({
      health: 'missing',
      installed: false
    })
    expect(service.snapshot().codex.version).toBeUndefined()

    codex.probeVersion.mockResolvedValueOnce({ status: 'found', version: '0.140.0' })
    await service.refresh(false, 'codex')
    expect(service.snapshot().codex).toMatchObject({
      health: 'update-required',
      installed: true,
      version: '0.140.0',
      latestVersion: '0.151.0'
    })
  })
})
