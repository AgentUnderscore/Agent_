import { describe, expect, it, vi } from 'vitest'
import {
  OPENCODE_MIN_VERSION,
  type HarnessSnapshot,
  type OpenCodeProbeResult
} from '../../shared/harness'
import { HarnessService, type HarnessServiceDeps } from './service'

function setup(overrides: Partial<HarnessServiceDeps> = {}): {
  service: HarnessService
  probeVersion: ReturnType<typeof vi.fn>
  serverVersion: ReturnType<typeof vi.fn>
  fetchLatest: ReturnType<typeof vi.fn>
  upgrade: ReturnType<typeof vi.fn>
  restartService: ReturnType<typeof vi.fn>
  snapshots: HarnessSnapshot[]
} {
  const probeVersion = vi.fn(async (): Promise<OpenCodeProbeResult> => ({
    status: 'found',
    version: '2.4.0'
  }))
  const serverVersion = vi.fn((): string | undefined => undefined)
  const fetchLatest = vi.fn(async (): Promise<string> => '2.6.0')
  const upgrade = vi.fn(async (): Promise<void> => undefined)
  const restartService = vi.fn(async (): Promise<void> => undefined)
  const service = new HarnessService({
    probeVersion,
    serverVersion,
    fetchLatest,
    upgrade,
    restartService,
    ...overrides
  })
  const snapshots: HarnessSnapshot[] = []
  service.onState((snapshot) => snapshots.push(snapshot))
  return { service, probeVersion, serverVersion, fetchLatest, upgrade, restartService, snapshots }
}

describe('HarnessService', () => {
  it('probes on start, fetches latest and emits until listeners unsubscribe', async () => {
    const { service, probeVersion, fetchLatest, snapshots } = setup()
    let unsubscribedCalls = 0
    const unsubscribe = service.onState(() => {
      unsubscribedCalls += 1
    })

    await service.start()
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(snapshots).toHaveLength(1)
    expect(unsubscribedCalls).toBe(1)
    expect(service.snapshot().opencode).toMatchObject({
      id: 'opencode',
      health: 'update-available',
      installed: true,
      version: '2.4.0',
      minimumVersion: OPENCODE_MIN_VERSION,
      latestVersion: '2.6.0',
      latestError: undefined,
      updating: false
    })
    expect(service.snapshot().opencode.checkedAt).toEqual(expect.any(Number))

    unsubscribe()
    await service.refresh()
    expect(probeVersion).toHaveBeenCalledTimes(2)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(snapshots).toHaveLength(2)
    expect(unsubscribedCalls).toBe(1)
  })

  it('reuses the latest cache until forced or stale', async () => {
    let now = 1_000
    const { service, fetchLatest } = setup({ now: () => now, cacheMs: 1_000 })

    await service.refresh()
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    await service.refresh()
    expect(fetchLatest).toHaveBeenCalledTimes(1)

    await service.refresh(true)
    expect(fetchLatest).toHaveBeenCalledTimes(2)

    now += 999
    await service.refresh()
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    now += 1
    await service.refresh()
    expect(fetchLatest).toHaveBeenCalledTimes(3)
  })

  it('falls back to serverVersion and reports missing when both sources are absent', async () => {
    const { service, probeVersion, serverVersion } = setup()
    probeVersion.mockResolvedValueOnce({ status: 'missing' })
    serverVersion.mockReturnValueOnce('2.4.0')

    await service.refresh()
    expect(service.snapshot().opencode).toMatchObject({
      installed: true,
      version: '2.4.0',
      health: 'update-available'
    })
    expect(service.snapshot().opencode.probeError).toBeUndefined()

    probeVersion.mockResolvedValueOnce({ status: 'missing' })
    serverVersion.mockReturnValueOnce(undefined)
    await service.refresh()
    expect(service.snapshot().opencode).toMatchObject({
      installed: false,
      health: 'missing'
    })
    expect(service.snapshot().opencode.version).toBeUndefined()
    expect(service.snapshot().opencode.probeError).toBeUndefined()
  })

  it('reports a probe error when no installed or server version exists', async () => {
    const { service, probeVersion } = setup()
    probeVersion.mockResolvedValueOnce({ status: 'error', message: 'permission denied' })

    await service.refresh()
    expect(service.snapshot().opencode).toMatchObject({
      health: 'error',
      installed: false,
      probeError: 'permission denied'
    })
    expect(service.snapshot().opencode.version).toBeUndefined()
  })

  it('reports a thrown probe failure as an error health', async () => {
    const { service, probeVersion } = setup()
    probeVersion.mockRejectedValueOnce(new Error('probe crashed'))

    await service.refresh()
    expect(service.snapshot().opencode).toMatchObject({
      health: 'error',
      installed: false,
      probeError: 'probe crashed'
    })
  })

  it('uses a normal health classification when the probe errors but a server version exists', async () => {
    const { service, probeVersion, serverVersion } = setup()
    probeVersion.mockResolvedValueOnce({ status: 'error', message: 'permission denied' })
    serverVersion.mockReturnValueOnce('2.4.0')

    await service.refresh()
    expect(service.snapshot().opencode).toMatchObject({
      health: 'update-available',
      installed: true,
      version: '2.4.0'
    })
    expect(service.snapshot().opencode.probeError).toBeUndefined()
  })

  it('records a latest fetch failure and retries on the next refresh', async () => {
    const { service, probeVersion, fetchLatest } = setup()
    probeVersion.mockResolvedValue({ status: 'found', version: '2.3.0' })
    fetchLatest.mockRejectedValueOnce(new Error('registry down'))

    await service.refresh()
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(service.snapshot().opencode).toMatchObject({
      installed: true,
      version: '2.3.0',
      health: 'ok',
      latestError: 'registry down'
    })
    expect(service.snapshot().opencode.latestVersion).toBeUndefined()

    await service.refresh()
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    expect(service.snapshot().opencode).toMatchObject({
      installed: true,
      version: '2.3.0',
      health: 'update-available',
      latestVersion: '2.6.0'
    })
    expect(service.snapshot().opencode.latestError).toBeUndefined()
  })

  it('upgrades once, restarts the service and re-probes with a forced latest fetch', async () => {
    const { service, probeVersion, fetchLatest, upgrade, restartService, snapshots } = setup()
    await service.start()
    expect(fetchLatest).toHaveBeenCalledTimes(1)

    let finish!: () => void
    upgrade.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    probeVersion.mockResolvedValueOnce({ status: 'found', version: '2.6.0' })

    const upgrading = service.upgrade()
    expect(upgrade).toHaveBeenCalledTimes(1)
    expect(restartService).not.toHaveBeenCalled()
    expect(service.snapshot().opencode.updating).toBe(true)

    const duplicate = service.upgrade()
    const expectedDuplicate = service.snapshot()
    await expect(duplicate).resolves.toEqual(expectedDuplicate)
    expect(upgrade).toHaveBeenCalledTimes(1)

    finish()
    const final = await upgrading
    expect(restartService).toHaveBeenCalledTimes(1)
    expect(probeVersion).toHaveBeenCalledTimes(2)
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    expect(final.opencode).toMatchObject({
      updating: false,
      version: '2.6.0',
      health: 'ok',
      latestVersion: '2.6.0'
    })
    expect(service.snapshot().opencode.updating).toBe(false)
    expect(snapshots.some((snapshot) => snapshot.opencode.updating)).toBe(true)
    expect(snapshots.at(-1)?.opencode.updating).toBe(false)
  })

  it('records an upgrade failure without restarting or re-probing', async () => {
    const { service, restartService, probeVersion, fetchLatest, upgrade, snapshots } = setup()
    upgrade.mockRejectedValueOnce(new Error('npm failed'))

    const result = await service.upgrade()
    expect(restartService).not.toHaveBeenCalled()
    expect(probeVersion).not.toHaveBeenCalled()
    expect(fetchLatest).not.toHaveBeenCalled()
    expect(result.opencode).toMatchObject({
      updating: false,
      upgradeError: 'npm failed'
    })
    expect(service.snapshot().opencode.updating).toBe(false)
    expect(snapshots.some((snapshot) => snapshot.opencode.updating)).toBe(true)
    expect(snapshots.at(-1)?.opencode.upgradeError).toBe('npm failed')
  })

  it('still completes a successful upgrade when restarting the service fails', async () => {
    const { service, probeVersion, restartService } = setup()
    probeVersion.mockResolvedValueOnce({ status: 'found', version: '2.6.0' })
    restartService.mockRejectedValueOnce(new Error('restart failed'))

    const result = await service.upgrade()
    expect(restartService).toHaveBeenCalledTimes(1)
    expect(result.opencode).toMatchObject({
      updating: false,
      health: 'ok',
      version: '2.6.0',
      latestVersion: '2.6.0'
    })
    expect(result.opencode.upgradeError).toBeUndefined()
  })

  it('queues an overlapping forced refresh into a trailing pass', async () => {
    const { service, probeVersion, fetchLatest } = setup()
    let finishFirstProbe!: (result: OpenCodeProbeResult) => void
    probeVersion
      .mockImplementationOnce(
        () =>
          new Promise<OpenCodeProbeResult>((resolve) => {
            finishFirstProbe = resolve
          })
      )
      .mockResolvedValueOnce({ status: 'found', version: '2.6.0' })
    fetchLatest.mockResolvedValueOnce('2.6.0').mockResolvedValueOnce('2.7.0')

    const first = service.refresh()
    expect(probeVersion).toHaveBeenCalledTimes(1)
    const queued = service.refresh(true)
    expect(probeVersion).toHaveBeenCalledTimes(1)

    finishFirstProbe({ status: 'found', version: '2.4.0' })
    const [firstSnapshot, queuedSnapshot] = await Promise.all([first, queued])
    expect(probeVersion).toHaveBeenCalledTimes(2)
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    expect(firstSnapshot).toEqual(queuedSnapshot)
    expect(firstSnapshot.opencode).toMatchObject({
      installed: true,
      version: '2.6.0',
      latestVersion: '2.7.0',
      health: 'update-available',
      updating: false
    })
  })

  it('awaits a trailing forced refresh after a background refresh before completing upgrade', async () => {
    const { service, probeVersion, fetchLatest, upgrade, restartService } = setup()
    probeVersion
      .mockResolvedValueOnce({ status: 'found', version: '2.4.0' })
      .mockResolvedValueOnce({ status: 'found', version: '2.6.0' })
    let finishFirstFetch!: (value: string) => void
    let markFetchCalled!: () => void
    const fetchCalled = new Promise<void>((resolve) => {
      markFetchCalled = resolve
    })
    fetchLatest.mockImplementationOnce(() => {
      markFetchCalled()
      return new Promise<string>((resolve) => {
        finishFirstFetch = resolve
      })
    })

    const background = service.refresh()
    await fetchCalled
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(fetchLatest).toHaveBeenCalledTimes(1)

    const upgrading = service.upgrade()
    expect(upgrade).toHaveBeenCalledTimes(1)
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve()
    expect(restartService).toHaveBeenCalledTimes(1)

    finishFirstFetch('2.6.0')
    const [backgroundSnapshot, upgraded] = await Promise.all([background, upgrading])
    expect(probeVersion).toHaveBeenCalledTimes(2)
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    expect(backgroundSnapshot.opencode).toMatchObject({
      version: '2.6.0',
      health: 'ok',
      updating: true
    })
    expect(upgraded.opencode).toMatchObject({
      installed: true,
      version: '2.6.0',
      latestVersion: '2.6.0',
      health: 'ok',
      updating: false
    })
    expect(service.snapshot().opencode.updating).toBe(false)
  })

  it('re-reads serverVersion in a queued trailing refresh after a background pass', async () => {
    const currentServerVersion: { version?: string } = {}
    const { service, probeVersion, serverVersion, fetchLatest } = setup()
    serverVersion.mockImplementation(() => currentServerVersion.version)
    probeVersion.mockResolvedValue({ status: 'missing' })
    let finishFetch!: (value: string) => void
    let markFetchCalled!: () => void
    const fetchCalled = new Promise<void>((resolve) => {
      markFetchCalled = resolve
    })
    fetchLatest.mockImplementationOnce(() => {
      markFetchCalled()
      return new Promise<string>((resolve) => {
        finishFetch = resolve
      })
    })

    const background = service.refresh()
    await fetchCalled
    expect(probeVersion).toHaveBeenCalledTimes(1)
    expect(serverVersion).toHaveBeenCalledTimes(1)

    currentServerVersion.version = '2.4.0'
    const queued = service.refresh()
    finishFetch('2.6.0')
    const [backgroundSnapshot, queuedSnapshot] = await Promise.all([background, queued])
    expect(probeVersion).toHaveBeenCalledTimes(2)
    expect(serverVersion).toHaveBeenCalledTimes(2)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    expect(backgroundSnapshot).toEqual(queuedSnapshot)
    expect(queuedSnapshot.opencode).toMatchObject({
      installed: true,
      version: '2.4.0',
      health: 'update-available'
    })
  })
})
