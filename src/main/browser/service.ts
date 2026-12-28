import type { BrowserWindow } from 'electron'
import type { BrowserAction, BrowserBounds, BrowserState } from '../../shared/browser'
import { EMPTY_BROWSER_STATE, resolveBrowserUrl } from '../../shared/browser'
import type { BrowserContentsLike, BrowserViewHandle } from './contracts'
import type { HostBrowserProfile } from './host-profile'
import { BrowserHumanDesk } from './human'
import type { BrowserKit } from './kit'

/** What the service needs from the app; the Electron view and automation kit are injected. */
export interface BrowserServiceDeps {
  profile: HostBrowserProfile
  window: () => BrowserWindow | null
  createView: (profile: HostBrowserProfile) => BrowserViewHandle
  createKit: (handle: BrowserViewHandle, pageVisible: () => boolean) => BrowserKit
  onState?: (state: BrowserState) => void
  now?: () => number
}

/** The layout the view gets while no panel has reported its viewport yet. */
const DEFAULT_BOUNDS: BrowserBounds = { x: 0, y: 0, width: 1280, height: 800 }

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
    sameHuman(left.human, right.human)
  )
}

function sameHuman(
  left: BrowserState['human'],
  right: BrowserState['human']
): boolean {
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

/**
 * When to use: the app's embedded browser — owns the native view, its navigation
 * state, the renderer bounds and the Hypagon automation kit bound to that view.
 */
export class BrowserService {
  private readonly deps: BrowserServiceDeps
  /** The human-in-the-loop request lifecycle shared with the bridge and panel. */
  readonly human: BrowserHumanDesk
  private notifier: ((state: BrowserState) => void) | undefined
  private handle: BrowserViewHandle | null = null
  private currentKit: BrowserKit | null = null
  private attachedWindow: BrowserWindow | null = null
  private visible = false
  private bounds: BrowserBounds | null = null
  private snapshot: BrowserState = { ...EMPTY_BROWSER_STATE }

  constructor(deps: BrowserServiceDeps) {
    this.deps = deps
    this.notifier = deps.onState
    this.human = new BrowserHumanDesk({
      now: deps.now,
      onChange: (request) => this.refresh({ human: request })
    })
  }

  /** When to use: the renderer — the current URL, title, loading flag and history buttons. */
  state(): BrowserState {
    return this.snapshot
  }

  /** When to use: the address bar or the agent — normalize the input and load it in the view. */
  async navigate(input: string): Promise<BrowserState> {
    let url: string
    try {
      url = resolveBrowserUrl(input)
    } catch (error) {
      return this.refresh({ error: messageOf(error) })
    }
    const handle = this.ensureView()
    this.refresh({ error: null })
    try {
      await handle.webContents.loadURL(url)
    } catch (error) {
      // A superseded navigation rejects with ERR_ABORTED; the newer load owns the state.
      if (!/ERR_ABORTED/i.test(messageOf(error))) this.refresh({ error: messageOf(error) })
    }
    return this.refresh()
  }

  /** When to use: the toolbar — go back, forward, reload or stop the current load. */
  async command(action: BrowserAction): Promise<BrowserState> {
    const handle = this.handle
    if (!handle || handle.webContents.isDestroyed()) return this.snapshot
    runCommand(handle.webContents, action)
    return this.refresh()
  }

  /** When to use: the BrowserPane — place the native view over its viewport rect, or hide it with null. */
  setBounds(bounds: BrowserBounds | null): void {
    this.bounds = bounds
    this.visible = hasArea(bounds)
    const handle = this.handle
    if (!handle) return
    if (!this.visible || !bounds) {
      handle.setVisible(false)
      return
    }
    this.attachedWindow = syncAttachment(this.attachedWindow, this.deps.window(), handle)
    handle.setBounds(roundBounds(bounds))
    handle.setVisible(true)
  }

  /** When to use: the agent bridge — the Hypagon host, primitives and target for the live view. */
  kit(): BrowserKit {
    const handle = this.ensureView()
    if (!this.currentKit) {
      this.currentKit = this.deps.createKit(handle, () => this.visible && hasArea(this.bounds))
    }
    return this.currentKit
  }

  /** When to use: app quit — detach the native view and close its contents. */
  destroy(): void {
    this.human.dispose()
    const handle = this.handle
    this.handle = null
    this.currentKit = null
    if (!handle) return
    if (this.attachedWindow && !this.attachedWindow.isDestroyed()) {
      this.attachedWindow.contentView.removeChildView(handle.view as never)
    }
    this.attachedWindow = null
    if (!handle.webContents.isDestroyed()) handle.webContents.close?.()
  }

  /** When to use: index.ts at startup — route state pushes to the main window. */
  setNotifier(notifier: (state: BrowserState) => void): void {
    this.notifier = notifier
  }

  private ensureView(): BrowserViewHandle {
    if (this.handle) return this.handle
    const handle = this.deps.createView(this.deps.profile)
    this.handle = handle
    watchContents(handle.webContents, (patch) => this.refresh(patch))
    this.attachedWindow = syncAttachment(this.attachedWindow, this.deps.window(), handle)
    handle.setBounds(roundBounds(hasArea(this.bounds) ? this.bounds : DEFAULT_BOUNDS))
    handle.setVisible(hasArea(this.bounds) && this.visible)
    return handle
  }

  private refresh(patch: Partial<BrowserState> = {}): BrowserState {
    const handle = this.handle
    const live = handle && !handle.webContents.isDestroyed() ? readContents(handle.webContents) : {}
    const next: BrowserState = { ...this.snapshot, ...live, ...patch }
    if (sameState(next, this.snapshot)) return this.snapshot
    this.snapshot = next
    this.notifier?.(next)
    return next
  }
}
