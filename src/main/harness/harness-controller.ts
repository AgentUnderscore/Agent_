import {
  classifyHarnessHealth,
  type HarnessId,
  type HarnessProbeResult,
  type HarnessStatus
} from '../../shared/harness'

/** Dependencies for one harness status/update controller. */
export interface HarnessControllerOptions {
  id: HarnessId
  minimumVersion: string
  probeVersion(): Promise<HarnessProbeResult>
  serverVersion?(): string | undefined
  fetchLatest(): Promise<string>
  upgrade(): Promise<void>
  restartService?(): Promise<void>
  now: () => number
  cacheMs: number
  onChange: () => void
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * When to use: `HarnessService` needs the probe, cache, refresh queue and
 * upgrade state machine for one harness. Each harness keeps its own latest
 * cache and in-flight refresh so OpenCode and Codex never block each other.
 */
export class HarnessController {
  private readonly options: HarnessControllerOptions
  private status: HarnessStatus
  private latestCheckedAt: number | null = null
  private updating = false
  private active: Promise<HarnessStatus> | null = null
  private queuedWaiters: Array<(status: HarnessStatus) => void> = []
  private queuedForce = false

  constructor(options: HarnessControllerOptions) {
    this.options = options
    this.status = {
      id: options.id,
      health: 'checking',
      installed: false,
      minimumVersion: options.minimumVersion,
      updating: false
    }
  }

  /** Copy of this harness's current status. */
  snapshot(): HarnessStatus {
    return { ...this.status }
  }

  /** Probe the installed version and refresh the cached latest release when stale. */
  refresh(forceLatest = false): Promise<HarnessStatus> {
    if (this.active) {
      this.queuedForce = this.queuedForce || forceLatest
      return new Promise((resolve) => {
        this.queuedWaiters.push(resolve)
      })
    }
    this.active = this.drainRefresh(forceLatest).finally(() => {
      this.active = null
    })
    return this.active
  }

  /** Run the explicit upgrade and re-probe when it finishes. */
  async upgrade(): Promise<HarnessStatus> {
    if (this.updating) return this.snapshot()
    this.updating = true
    this.status = { ...this.status, updating: true, upgradeError: undefined }
    this.emit()
    try {
      await this.options.upgrade()
      try {
        await this.options.restartService?.()
      } catch {
        // The upgrade itself succeeded; the next refresh reports service state.
      }
      await this.refresh(true)
      this.updating = false
      this.status = { ...this.status, updating: false }
      return this.emit()
    } catch (error) {
      this.updating = false
      this.status = { ...this.status, updating: false, upgradeError: messageOf(error) }
      return this.emit()
    }
  }

  private async drainRefresh(forceLatest: boolean): Promise<HarnessStatus> {
    let status = await this.performRefresh(forceLatest)
    while (this.queuedWaiters.length > 0) {
      const force = this.queuedForce
      this.queuedForce = false
      const waiters = this.queuedWaiters.splice(0)
      try {
        status = await this.performRefresh(force)
      } catch {
        status = this.snapshot()
      }
      for (const resolve of waiters) resolve(status)
    }
    return status
  }

  private async performRefresh(forceLatest: boolean): Promise<HarnessStatus> {
    const now = this.options.now()
    let probe: HarnessProbeResult
    try {
      probe = await this.options.probeVersion()
    } catch (error) {
      probe = { status: 'error', message: messageOf(error) }
    }
    const serverVersion = this.options.serverVersion?.()
    const version = probe.status === 'found' ? probe.version : serverVersion
    const probeError = probe.status === 'error' && !version ? probe.message : undefined
    const path = 'path' in probe ? probe.path : undefined
    const auth = 'auth' in probe ? probe.auth : undefined
    let latestVersion = this.status.latestVersion
    let latestError: string | undefined
    const stale =
      forceLatest ||
      this.latestCheckedAt === null ||
      now - this.latestCheckedAt >= this.options.cacheMs
    if (stale) {
      try {
        latestVersion = await this.options.fetchLatest()
        this.latestCheckedAt = now
      } catch (error) {
        latestError = messageOf(error)
      }
    }
    const installed = Boolean(version)
    this.status = {
      id: this.options.id,
      health: classifyHarnessHealth({
        installed,
        version: version ?? undefined,
        minimumVersion: this.options.minimumVersion,
        latestVersion,
        error: probeError
      }),
      installed,
      version: version ?? undefined,
      minimumVersion: this.options.minimumVersion,
      latestVersion,
      latestError,
      probeError,
      ...(path ? { path } : {}),
      ...(auth ? { auth } : {}),
      updating: this.updating,
      checkedAt: now
    }
    return this.emit()
  }

  private emit(): HarnessStatus {
    this.options.onChange()
    return this.snapshot()
  }
}
