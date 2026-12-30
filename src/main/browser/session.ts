import type { BrowserWindow } from 'electron'
import type {
  BrowserAction,
  BrowserBounds,
  BrowserControl,
  BrowserState
} from '../../shared/browser'
import { EMPTY_BROWSER_STATE, resolveBrowserUrl } from '../../shared/browser'
import type { BrowserContentsLike, BrowserViewHandle } from './contracts'
import type { HostBrowserProfile } from './host-profile'
import { BrowserHumanDesk } from './human'
import type { BrowserKit } from './kit'
import type { BrowserActivity, BrowserMemoryTarget } from './memory'

/** What one session's browser needs from the app; views and automation kits are injected. */
export interface BrowserSessionDeps {
  profile: HostBrowserProfile
  window: () => BrowserWindow | null
  createView: (profile: HostBrowserProfile) => BrowserViewHandle
  createKit: (handle: BrowserViewHandle, pageVisible: () => boolean) => BrowserKit
  onState?: (state: BrowserState) => void
  now?: () => number
}

/** What the native view host needs from its session. */
interface BrowserViewHostDeps {
  profile: HostBrowserProfile
  window: () => BrowserWindow | null
  createView: (profile: HostBrowserProfile) => BrowserViewHandle
  createKit: (handle: BrowserViewHandle, pageVisible: () => boolean) => BrowserKit
  isTakenOver: () => boolean
  onPatch: (patch?: Partial<BrowserState>) => void
}

/** The layout the view gets while no panel has reported its viewport yet. */
const DEFAULT_BOUNDS: BrowserBounds = { x: 0, y: 0, width: 1280, height: 800 }
/** Cap one page load or post-discard reload so agent tools cannot hang forever. */
const LOAD_TIMEOUT_MS = 30_000

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function roundBounds(bounds: BrowserBounds): BrowserBounds {
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.round(bounds.width),
    height: Math.round(bounds.height)
  }
}

function hasArea(bounds: BrowserBounds | null): bounds is BrowserBounds {
  return bounds !== null && bounds.width >= 1 && bounds.height >= 1
}

function sameState(left: BrowserState, right: BrowserState): boolean {
  return (
    left.url === right.url &&
    left.title === right.title &&
    left.loading === right.loading &&
    left.canGoBack === right.canGoBack &&
    left.canGoForward === right.canGoForward &&
    left.error === right.error &&
    left.control === right.control &&
    sameHuman(left.human, right.human)
  )
}

function sameHuman(left: BrowserState['human'], right: BrowserState['human']): boolean {
  if (left === right) return true
  if (!left || !right) return false
  return (
    left.id === right.id &&
    left.reason === right.reason &&
    left.url === right.url &&
    left.requestedAt === right.requestedAt &&
    left.timeoutSeconds === right.timeoutSeconds &&
    left.expiresAt === right.expiresAt
  )
}

/** Read the browser-facing half of a live WebContents snapshot. */
function readContents(
  wc: BrowserContentsLike
): Pick<BrowserState, 'url' | 'title' | 'loading' | 'canGoBack' | 'canGoForward'> {
  const history = wc.navigationHistory
  return {
    url: wc.getURL() || '',
    title: wc.getTitle() || '',
    loading: wc.isLoading(),
    canGoBack: history ? history.canGoBack() : (wc.canGoBack?.() ?? false),
    canGoForward: history ? history.canGoForward() : (wc.canGoForward?.() ?? false)
  }
}

/** Run a toolbar history command against one view. */
function runCommand(wc: BrowserContentsLike, action: BrowserAction): void {
  if (action === 'back') {
    if (wc.navigationHistory) {
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    } else if (wc.canGoBack?.()) {
      wc.goBack?.()
    }
    return
  }
  if (action === 'forward') {
    if (wc.navigationHistory) {
      if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
    } else if (wc.canGoForward?.()) {
      wc.goForward?.()
    }
    return
  }
  if (action === 'reload') wc.reload?.()
  else wc.stop?.()
}

/**
 * Keep the native view attached to the current main window. The tray can close
 * and recreate that window, so the previous attachment is compared by identity.
 */
function syncAttachment(
  previous: BrowserWindow | null,
  next: BrowserWindow | null,
  handle: BrowserViewHandle
): BrowserWindow | null {
  const livePrevious = previous && !previous.isDestroyed() ? previous : null
  const liveNext = next && !next.isDestroyed() ? next : null
  if (livePrevious === liveNext) return liveNext
  if (livePrevious) livePrevious.contentView.removeChildView(handle.view as never)
  if (!liveNext) return null
  liveNext.contentView.addChildView(handle.view as never)
  return liveNext
}

/** Mirror navigation events on the view into state patches. */
function watchContents(
  wc: BrowserContentsLike,
  update: (patch?: Partial<BrowserState>) => void
): void {
  for (const event of ['did-start-loading', 'did-navigate', 'did-navigate-in-page']) {
    wc.on(event, () => update({ error: null }))
  }
  for (const event of ['did-stop-loading', 'did-finish-load', 'page-title-updated']) {
    wc.on(event, () => update())
  }
  wc.on(
    'did-fail-load',
    (_event: unknown, code: unknown, description: unknown, _url: unknown, isMainFrame: unknown) => {
      // -3 is ERR_ABORTED: a newer navigation replaced this one, not a failure.
      if (isMainFrame && typeof code === 'number' && code !== -3) {
        const reason =
          typeof description === 'string' && description ? description : 'The page failed to load'
        update({ error: `${reason} (${code})` })
      }
    }
  )
}

/** Load one address, keeping the previous URL visible while a restored page starts. */
async function loadIntoView(
  handle: BrowserViewHandle,
  url: string,
  refresh: (patch?: Partial<BrowserState>) => BrowserState,
  keepUrl = false
): Promise<BrowserState> {
  refresh(keepUrl ? { error: null, url, loading: true } : { error: null })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        handle.webContents.stop?.()
        reject(
          new Error(`The page did not finish loading within ${LOAD_TIMEOUT_MS / 1000} seconds.`)
        )
      }, LOAD_TIMEOUT_MS)
      timer.unref?.()
    })
    await Promise.race([Promise.resolve(handle.webContents.loadURL(url)), timeout])
  } catch (error) {
    // A superseded navigation rejects with ERR_ABORTED; the newer load owns the state.
    if (!/ERR_ABORTED/i.test(messageOf(error))) refresh({ error: messageOf(error) })
  } finally {
    if (timer) clearTimeout(timer)
  }
  return refresh()
}

/**
 * One session's native WebContentsView: created lazily, attached to the main
 * window, kept hidden or released by the memory policy, and closed on teardown.
 */
class BrowserViewHost {
  private readonly deps: BrowserViewHostDeps
  private handle: BrowserViewHandle | null = null
  private currentKit: BrowserKit | null = null
  private attachedWindow: BrowserWindow | null = null
  private bounds: BrowserBounds | null = null
  private throttlingAllowed: boolean | null = null

  constructor(deps: BrowserViewHostDeps) {
    this.deps = deps
  }

  hasView(): boolean {
    return this.handle !== null
  }

  live(): Partial<BrowserState> {
    const handle = this.handle
    return handle && !handle.webContents.isDestroyed() ? readContents(handle.webContents) : {}
  }

  setBounds(bounds: BrowserBounds | null): void {
    this.bounds = bounds
    const handle = this.handle
    if (!handle) return
    if (!hasArea(bounds)) {
      handle.setVisible(false)
      return
    }
    this.attachedWindow = syncAttachment(this.attachedWindow, this.deps.window(), handle)
    handle.setBounds(roundBounds(bounds))
    handle.setVisible(true)
  }

  ensure(): BrowserViewHandle {
    if (this.handle) return this.handle
    const handle = this.deps.createView(this.deps.profile)
    this.handle = handle
    this.throttlingAllowed = false
    handle.webContents.setBackgroundThrottling?.(false)
    watchContents(handle.webContents, this.deps.onPatch)
    this.attachedWindow = syncAttachment(this.attachedWindow, this.deps.window(), handle)
    handle.setBounds(roundBounds(hasArea(this.bounds) ? this.bounds : DEFAULT_BOUNDS))
    handle.setVisible(hasArea(this.bounds))
    return handle
  }

  kit(): BrowserKit {
    const handle = this.ensure()
    if (!this.currentKit) {
      this.currentKit = this.deps.createKit(handle, () => hasArea(this.bounds))
      // Defense in depth: even an in-flight synthetic action stops if the user takes over.
      this.currentKit.input.setHumanGate?.(() => this.deps.isTakenOver())
    }
    return this.currentKit
  }

  runCommand(action: BrowserAction): void {
    const handle = this.handle
    if (!handle || handle.webContents.isDestroyed()) return
    runCommand(handle.webContents, action)
  }

  setBackgroundThrottling(allowed: boolean): void {
    const handle = this.handle
    if (!handle || handle.webContents.isDestroyed()) return
    if (this.throttlingAllowed === allowed) return
    this.throttlingAllowed = allowed
    handle.webContents.setBackgroundThrottling?.(allowed)
  }

  release(): void {
    const handle = this.handle
    this.handle = null
    this.currentKit = null
    this.throttlingAllowed = null
    if (!handle) return
    if (this.attachedWindow && !this.attachedWindow.isDestroyed()) {
      this.attachedWindow.contentView.removeChildView(handle.view as never)
    }
    this.attachedWindow = null
    if (!handle.webContents.isDestroyed()) handle.webContents.close?.()
  }
}

/**
 * When to use: one agent session's embedded browser — owns its native view,
 * navigation state, viewport bounds, human desk, automation kit, activity and
 * explicit user-takeover control. Hidden sessions stay alive in the background
 * until the memory policy throttles or releases their view.
 */
export class BrowserSession implements BrowserMemoryTarget {
  private readonly deps: BrowserSessionDeps
  private readonly now: () => number
  /** The human-in-the-loop request lifecycle shared with the bridge and panel. */
  readonly human: BrowserHumanDesk
  /** Idle/lifecycle facts the memory policy reads; mutated only by this session. */
  readonly activity: BrowserActivity
  /** Native view owner the memory policy may throttle or release when hidden and idle. */
  readonly view: BrowserViewHost
  private control: BrowserControl = 'agent'
  private snapshot: BrowserState = { ...EMPTY_BROWSER_STATE }
  private restoring: Promise<void> | null = null

  constructor(deps: BrowserSessionDeps) {
    this.deps = deps
    this.now = deps.now ?? (() => Date.now())
    this.activity = { operations: 0, visible: false, lastAt: this.now() }
    this.human = new BrowserHumanDesk({
      now: this.now,
      onChange: (request) => this.refresh({ human: request })
    })
    this.view = new BrowserViewHost({
      profile: deps.profile,
      window: deps.window,
      createView: deps.createView,
      createKit: deps.createKit,
      isTakenOver: () => this.control === 'user',
      onPatch: (patch) => this.refresh(patch)
    })
  }

  /** When to use: the renderer — the current URL, title, loading flag, history buttons and control. */
  state(): BrowserState {
    return this.snapshot
  }

  /** When to use: the address bar or the agent — normalize the input and load it in this session's view. */
  async navigate(input: string): Promise<BrowserState> {
    this.activity.lastAt = this.now()
    let url: string
    try {
      url = resolveBrowserUrl(input)
    } catch (error) {
      return this.refresh({ error: messageOf(error) })
    }
    const handle = this.view.ensure()
    return loadIntoView(handle, url, (patch) => this.refresh(patch))
  }

  /** When to use: the toolbar — go back, forward, reload or stop this session's current load. */
  async command(action: BrowserAction): Promise<BrowserState> {
    this.activity.lastAt = this.now()
    this.view.runCommand(action)
    return this.refresh()
  }

  /** When to use: the BrowserPane — place this session's view over its viewport rect, or hide it with null. */
  setBounds(bounds: BrowserBounds | null): void {
    this.activity.visible = hasArea(bounds)
    this.activity.lastAt = this.now()
    this.view.setBounds(bounds)
    if (!this.activity.visible) return
    this.view.setBackgroundThrottling(false)
    if (!this.view.hasView() && this.snapshot.url) {
      void this.withActivity(true, () => undefined).catch(() => undefined)
    }
  }

  /** When to use: the agent bridge — the Hypagon host, primitives and target for this session's live view. */
  kit(): BrowserKit {
    return this.view.kit()
  }

  /** When to use: the panel's explicit Take over / Hand back control — change who may drive the browser. */
  setControl(control: BrowserControl): BrowserState {
    this.activity.lastAt = this.now()
    if (this.control === control) return this.state()
    this.control = control
    return this.refresh({ control })
  }

  /** When to use: session removal or app quit — settle pending help, detach and close the view. */
  dispose(): void {
    this.human.dispose()
    this.view.release()
  }

  /**
   * When to use: every agent browser tool call — mark it in flight, wake a
   * throttled view and restore a discarded view before running content tools.
   */
  async withActivity<T>(restore: boolean, task: () => T | Promise<T>): Promise<T> {
    this.activity.operations += 1
    this.activity.lastAt = this.now()
    this.view.setBackgroundThrottling(false)
    try {
      if (restore) {
        if (this.restoring) {
          await this.restoring
        } else if (!this.view.hasView() && this.snapshot.url) {
          const url = this.snapshot.url
          const load = (async () => {
            const handle = this.view.ensure()
            await loadIntoView(handle, url, (patch) => this.refresh(patch), true)
          })()
          this.restoring = load
          try {
            await load
          } finally {
            if (this.restoring === load) this.restoring = null
          }
        }
      }
      return await task()
    } finally {
      this.activity.operations -= 1
      this.activity.lastAt = this.now()
    }
  }

  private refresh(patch: Partial<BrowserState> = {}): BrowserState {
    const live = this.view.live()
    const next: BrowserState = { ...this.snapshot, ...live, ...patch }
    if (sameState(next, this.snapshot)) return this.snapshot
    this.snapshot = next
    this.deps.onState?.(next)
    return next
  }
}
