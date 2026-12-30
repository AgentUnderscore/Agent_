import {
  resolveUpdateSettings,
  type UpdateChannel,
  type UpdateSettings,
  type UpdateState
} from '../../shared/update'
import { UpdateScheduler } from './scheduler'
import { UpdateSnapshot } from './snapshot'

/** Events the Electron updater adapter forwards to the service. */
export interface UpdateHandlers {
  checking(): void
  available(version: string): void
  progress(percent: number): void
  downloaded(version: string): void
  notAvailable(): void
  error(message: string): void
}

/** The updater boundary, injected so the service can be tested without Electron. */
export interface UpdateBackend {
  check(): Promise<void>
  install(): void
  setChannel(channel: UpdateChannel): void
  subscribe(handlers: UpdateHandlers): void
}

/** What the update service needs from the app around it. */
export interface UpdateServiceDeps {
  currentVersion: string
  /** False in unpackaged dev builds where electron-updater cannot run. */
  supported: boolean
  /** Channel used when saved settings do not name one; beta builds default to prerelease. */
  defaultChannel?: UpdateChannel
  readSettings(): Promise<UpdateSettings>
  backend: UpdateBackend
}

interface DismissTracker {
  version: string | null
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function failCheck(snapshot: UpdateSnapshot, message: string): void {
  snapshot.patch({
    status: 'error',
    version: undefined,
    percent: undefined,
    dismissed: false,
    message,
    checkedAt: Date.now()
  })
}

function scheduleChecks(
  deps: UpdateServiceDeps,
  settings: UpdateSettings,
  scheduler: UpdateScheduler,
  run: () => void
): void {
  if (!deps.supported || !settings.autoCheck) return
  scheduler.schedule(settings.intervalMinutes, run)
}

/** Translate backend updater events into snapshot patches. */
function createEventHandlers(
  supported: boolean,
  snapshot: UpdateSnapshot,
  dismissed: DismissTracker
): UpdateHandlers {
  return {
    checking() {
      if (!supported || snapshot.state().status === 'checking') return
      snapshot.patch({ status: 'checking', checkedAt: Date.now() })
    },
    available(version) {
      if (!supported) return
      snapshot.patch({
        status: 'downloading',
        version,
        percent: 0,
        dismissed: dismissed.version === version,
        message: undefined,
        checkedAt: Date.now()
      })
    },
    progress(percent) {
      if (!supported || !Number.isFinite(percent)) return
      const clamped = Math.max(0, Math.min(100, Math.round(percent)))
      snapshot.patch({ status: 'downloading', percent: clamped, checkedAt: Date.now() })
    },
    downloaded(version) {
      if (!supported) return
      const target = version || snapshot.state().version
      if (!target) return
      snapshot.patch({
        status: 'ready',
        version: target,
        percent: 100,
        dismissed: dismissed.version === target,
        message: undefined,
        checkedAt: Date.now()
      })
    },
    notAvailable() {
      if (!supported) return
      snapshot.patch({
        status: 'up-to-date',
        version: undefined,
        percent: undefined,
        dismissed: false,
        message: undefined,
        checkedAt: Date.now()
      })
    },
    error(message) {
      snapshot.patch({
        status: 'error',
        version: undefined,
        percent: undefined,
        dismissed: false,
        message: message || 'Update check failed.',
        checkedAt: Date.now()
      })
    }
  }
}

/**
 * When to use: automatic update checking, scheduling and the renderer-facing
 * update state. Checks on start and every configured interval, auto-downloads
 * through the backend, and lets the renderer restart or dismiss a ready update.
 */
export class UpdateService {
  private readonly deps: UpdateServiceDeps
  private readonly snapshot: UpdateSnapshot
  private readonly scheduler = new UpdateScheduler()
  private readonly dismissed: DismissTracker = { version: null }
  private settings: UpdateSettings
  private started = false
  private busy = false

  constructor(deps: UpdateServiceDeps) {
    this.deps = deps
    this.settings = resolveUpdateSettings(undefined, deps.defaultChannel)
    this.snapshot = new UpdateSnapshot({
      status: 'idle',
      supported: deps.supported,
      currentVersion: deps.currentVersion
    })
    this.deps.backend.subscribe(createEventHandlers(deps.supported, this.snapshot, this.dismissed))
  }

  /** Subscribe to state pushes; returns an unsubscribe callback. */
  onState(listener: (state: UpdateState) => void): () => void {
    return this.snapshot.onState(listener)
  }

  /** A copy of the current update snapshot. */
  state(): UpdateState {
    return this.snapshot.state()
  }

  /** Read the saved schedule, emit the initial state, then check on start. */
  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    try {
      this.settings = resolveUpdateSettings(
        await this.deps.readSettings(),
        this.deps.defaultChannel
      )
    } catch {
      this.settings = resolveUpdateSettings(undefined, this.deps.defaultChannel)
    }
    if (this.deps.supported) this.deps.backend.setChannel(this.settings.channel)
    this.snapshot.emit()
    if (!this.deps.supported) return
    if (this.settings.autoCheck) {
      scheduleChecks(this.deps, this.settings, this.scheduler, () => {
        void this.check()
      })
      void this.check()
    }
  }

  /** Whether a channel change can apply without mixing old-channel update state. */
  canChangeChannel(): boolean {
    const status = this.snapshot.state().status
    return status !== 'checking' && status !== 'downloading' && status !== 'ready'
  }

  /** Apply changed schedule or channel settings immediately. */
  configure(next: UpdateSettings): void {
    const previous = this.settings
    const resolved = resolveUpdateSettings(next)
    const wantsChannelChange = resolved.channel !== previous.channel
    const channelChanged = wantsChannelChange && this.canChangeChannel()
    this.settings =
      wantsChannelChange && !channelChanged ? { ...resolved, channel: previous.channel } : resolved
    if (!this.deps.supported) return
    if (channelChanged) {
      this.deps.backend.setChannel(this.settings.channel)
      this.dismissed.version = null
      this.snapshot.patch({
        status: 'idle',
        version: undefined,
        percent: undefined,
        dismissed: false,
        message: undefined,
        checkedAt: undefined
      })
    }
    if (!this.started) return
    if (!this.settings.autoCheck) {
      this.scheduler.stop()
      return
    }
    if (
      channelChanged ||
      !previous.autoCheck ||
      previous.intervalMinutes !== this.settings.intervalMinutes
    ) {
      scheduleChecks(this.deps, this.settings, this.scheduler, () => {
        void this.check()
      })
    }
    if (!previous.autoCheck || channelChanged) void this.check()
  }

  /** Stop the scheduled timer; pending checks resolve on their own. */
  stop(): void {
    this.started = false
    this.scheduler.stop()
  }

  /** Run one check now. Returns the current snapshot; later events push updates. */
  async check(): Promise<UpdateState> {
    if (!this.deps.supported) return this.state()
    const status = this.snapshot.state().status
    if (this.busy || status === 'downloading' || status === 'ready') {
      return this.state()
    }
    this.busy = true
    this.snapshot.patch({
      status: 'checking',
      version: undefined,
      percent: undefined,
      dismissed: false,
      message: undefined,
      checkedAt: Date.now()
    })
    try {
      await this.deps.backend.check()
      if (this.snapshot.state().status === 'checking') {
        failCheck(this.snapshot, 'Update check did not complete.')
      }
    } catch (error) {
      failCheck(this.snapshot, messageOf(error))
    } finally {
      this.busy = false
    }
    return this.state()
  }

  /** Hide the toast for the current version until a new version appears. */
  dismiss(): UpdateState {
    const current = this.snapshot.state()
    if (current.status !== 'downloading' && current.status !== 'ready') {
      return this.state()
    }
    const version = current.version
    if (!version) return this.state()
    this.dismissed.version = version
    return this.snapshot.patch({ dismissed: true })
  }

  /** Quit and install the downloaded update. */
  install(): void {
    if (this.snapshot.state().status !== 'ready') {
      throw new Error('No update is ready to install.')
    }
    this.deps.backend.install()
  }
}
