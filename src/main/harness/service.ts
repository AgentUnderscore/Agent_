import {
  OPENCODE_MIN_VERSION,
  classifyHarnessHealth,
  type HarnessSnapshot,
  type HarnessStatus,
  type OpenCodeProbeResult
} from '../../shared/harness'

const DEFAULT_CACHE_MS = 6 * 60 * 60 * 1000

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Boundaries the harness service uses to probe and update OpenCode. */
export interface HarnessServiceDeps {
  probeVersion(): Promise<OpenCodeProbeResult>
  serverVersion(): string | undefined
  fetchLatest(): Promise<string>
  upgrade(): Promise<void>
  restartService?(): Promise<void>
  now?: () => number
  cacheMs?: number
}

/**
 * When to use: Settings > Harnesses and the app-wide OpenCode notice. Probes the
 * installed OpenCode version, compares it to the minimum and latest releases,
 * and runs an explicit upgrade on request.
 */
export class HarnessService {
  private readonly now: () => number
  private readonly cacheMs: number
  private readonly listeners = new Set<(snapshot: HarnessSnapshot) => void>()
  private status: HarnessStatus
  private latestCheckedAt: number | null = null
  private updating = false
  private active: Promise<HarnessSnapshot> | null = null
  private queuedWaiters: Array<(snapshot: HarnessSnapshot) => void> = []
  private queuedForce = false

  constructor(private readonly deps: HarnessServiceDeps) {
    this.now = deps.now ?? Date.now
    this.cacheMs = deps.cacheMs ?? DEFAULT_CACHE_MS
    this.status = {
      id: 'opencode',
      health: 'checking',
      installed: false,
      minimumVersion: OPENCODE_MIN_VERSION,
      updating: false
    }
  }

  /** Copy of every harness status for the renderer. */
  snapshot(): HarnessSnapshot {
    return { opencode: { ...this.status } }
  }

  /** Subscribe to status pushes; returns an unsubscribe callback. */
  onState(listener: (snapshot: HarnessSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Probe on startup so the settings pane and notice can populate. */
  async start(): Promise<void> {
    await this.refresh()
  }

  /** Probe the installed version and refresh the cached latest release when stale. */
  refresh(forceLatest = false): Promise<HarnessSnapshot> {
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

  /** Run the explicit OpenCode upgrade and re-probe when it finishes. */
  async upgrade(): Promise<HarnessSnapshot> {
    if (this.updating) return this.snapshot()
    this.updating = true
    this.status = { ...this.status, updating: true, upgradeError: undefined }
    this.emit()
    try {
      await this.deps.upgrade()
      try {
        await this.deps.restartService?.()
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

  private async drainRefresh(forceLatest: boolean): Promise<HarnessSnapshot> {
    let snapshot = await this.performRefresh(forceLatest)
    while (this.queuedWaiters.length > 0) {
      const force = this.queuedForce
      this.queuedForce = false
      const waiters = this.queuedWaiters.splice(0)
      try {
        snapshot = await this.performRefresh(force)
      } catch {
        snapshot = this.snapshot()
      }
      for (const resolve of waiters) resolve(snapshot)
    }
    return snapshot
  }

  private async performRefresh(forceLatest: boolean): Promise<HarnessSnapshot> {
    const now = this.now()
    let probe: OpenCodeProbeResult
    try {
      probe = await this.deps.probeVersion()
    } catch (error) {
      probe = { status: 'error', message: messageOf(error) }
    }
    const serverVersion = this.deps.serverVersion()
    const version = probe.status === 'found' ? probe.version : serverVersion
    const probeError = probe.status === 'error' && !version ? probe.message : undefined
    let latestVersion = this.status.latestVersion
    let latestError: string | undefined
    const stale =
      forceLatest || this.latestCheckedAt === null || now - this.latestCheckedAt >= this.cacheMs
    if (stale) {
      try {
        latestVersion = await this.deps.fetchLatest()
        this.latestCheckedAt = now
      } catch (error) {
        latestError = messageOf(error)
      }
    }
    const installed = Boolean(version)
    this.status = {
      id: 'opencode',
      health: classifyHarnessHealth({
        installed,
        version: version ?? undefined,
        minimumVersion: OPENCODE_MIN_VERSION,
        latestVersion,
        error: probeError
      }),
      installed,
      version: version ?? undefined,
      minimumVersion: OPENCODE_MIN_VERSION,
      latestVersion,
      latestError,
      probeError,
      updating: this.updating,
      checkedAt: now
    }
    return this.emit()
  }

  private emit(): HarnessSnapshot {
    const snapshot = this.snapshot()
    for (const listener of this.listeners) listener(snapshot)
    return snapshot
  }
}
