import type { BrowserWindow } from 'electron'
import type { BrowserBounds, BrowserState } from '../../shared/browser'
import { browserSessionKey } from '../../shared/browser'

/** Recent removed session ids kept only to ignore their trailing bounds cleanup. */
const RECENT_REMOVED_KEYS = 128
import type { BrowserViewHandle } from './contracts'
import type { HostBrowserProfile } from './host-profile'
import type { BrowserHumanAlert } from './human'
import type { BrowserKit } from './kit'
import { BrowserMemoryPolicy } from './memory'
import { BrowserSession } from './session'

/** What the service needs from the app; the Electron view and automation kit are injected. */
export interface BrowserServiceDeps {
  profile: HostBrowserProfile
  window: () => BrowserWindow | null
  createView: (profile: HostBrowserProfile) => BrowserViewHandle
  createKit: (handle: BrowserViewHandle, pageVisible: () => boolean) => BrowserKit
  onState?: (sessionID: string, state: BrowserState) => void
  now?: () => number
}

/** Push and desktop-alert hooks wired once the main window exists. */
export interface BrowserServiceHooks {
  onState?: (sessionID: string, state: BrowserState) => void
  humanAlert?: BrowserHumanAlert | null
}

/**
 * When to use: the app's embedded browser manager — keeps one independent
 * BrowserSession per agent session alive across session and sidebar switches,
 * routes state pushes by session id and shares the desktop human alert.
 */
export class BrowserService {
  private readonly deps: BrowserServiceDeps
  private readonly sessions = new Map<string, BrowserSession>()
  private readonly destroyed = new Set<string>()
  private readonly memory: BrowserMemoryPolicy
  private notifier: ((sessionID: string, state: BrowserState) => void) | undefined
  private humanAlert: BrowserHumanAlert | null = null
  private wrappedAlert: BrowserHumanAlert | null = null

  constructor(deps: BrowserServiceDeps) {
    this.deps = deps
    this.notifier = deps.onState
    this.memory = new BrowserMemoryPolicy(() => this.sessions.values(), { now: deps.now })
    this.memory.start()
  }

  /** When to use: IPC or a browser tool — the session's own browser, created lazily. */
  session(sessionID?: string | null): BrowserSession {
    this.memory.start()
    const key = browserSessionKey(sessionID)
    this.destroyed.delete(key)
    const existing = this.sessions.get(key)
    if (existing) return existing
    const session = new BrowserSession({
      profile: this.deps.profile,
      window: this.deps.window,
      createView: this.deps.createView,
      createKit: this.deps.createKit,
      now: this.deps.now,
      onState: (state) => this.notifier?.(key, state)
    })
    session.human.setAlert(this.wrappedAlert)
    this.sessions.set(key, session)
    return session
  }

  /** When to use: index.ts at startup — route state pushes to the main window and arm desktop alerts. */
  configure(hooks: BrowserServiceHooks): void {
    if ('onState' in hooks) this.notifier = hooks.onState
    if ('humanAlert' in hooks) {
      this.humanAlert = hooks.humanAlert ?? null
      this.wrappedAlert = this.wrapAlert()
      for (const session of this.sessions.values()) session.human.setAlert(this.wrappedAlert)
    }
  }

  /** When to use: the BrowserPane — report viewport bounds without resurrecting a destroyed session. */
  setBounds(sessionID: string | null | undefined, bounds: BrowserBounds | null): void {
    const key = browserSessionKey(sessionID)
    if (this.destroyed.has(key)) return
    this.session(key).setBounds(bounds)
    this.memory.sweep()
  }

  /** When to use: session removal or app quit — close one session's view, or every view when omitted. */
  destroy(sessionID?: string | null): void {
    if (sessionID !== undefined && sessionID !== null) {
      const key = browserSessionKey(sessionID)
      this.rememberDestroyed(key)
      const session = this.sessions.get(key)
      if (!session) return
      this.sessions.delete(key)
      session.dispose()
      return
    }
    const sessions = [...this.sessions.values()]
    for (const key of this.sessions.keys()) this.rememberDestroyed(key)
    this.sessions.clear()
    this.memory.stop()
    for (const session of sessions) session.dispose()
  }

  private rememberDestroyed(key: string): void {
    this.destroyed.add(key)
    if (this.destroyed.size <= RECENT_REMOVED_KEYS) return
    const oldest = this.destroyed.values().next().value
    if (typeof oldest === 'string') this.destroyed.delete(oldest)
  }

  private wrapAlert(): BrowserHumanAlert | null {
    const alert = this.humanAlert
    if (!alert) return null
    return {
      ask: (request, bringToFront) => alert.ask(request, bringToFront),
      clear: () => {
        for (const session of this.sessions.values()) {
          if (session.human.active() !== null) return
        }
        alert.clear()
      }
    }
  }
}
