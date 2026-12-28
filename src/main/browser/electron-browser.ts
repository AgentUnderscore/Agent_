import { app, BrowserWindow, session, WebContentsView } from 'electron'
import type { BrowserContentsLike, BrowserViewHandle } from './contracts'
import { applyHostProfile, detectHostBrowserProfile, type HostBrowserProfile } from './host-profile'
import { createBrowserKit } from './kit'
import { BrowserService } from './service'

/** The persistent browser session: cookies and logins survive restarts, separate from the app. */
const BROWSER_PARTITION = 'persist:agent-browser'

/**
 * Create the native view that hosts pages: its own session, sandboxed renderer,
 * the host Chrome profile applied before the first request, and popups folded
 * back into the same view.
 */
function createElectronView(profile: HostBrowserProfile): BrowserViewHandle {
  const browserSession = session.fromPartition(BROWSER_PARTITION)
  const view = new WebContentsView({
    webPreferences: {
      partition: BROWSER_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })
  const contents = view.webContents
  applyHostProfile(contents, profile)
  browserSession.setUserAgent(profile.userAgent)
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void contents.loadURL(url).catch(() => undefined)
    return { action: 'deny' }
  })
  view.setVisible(false)
  return {
    view,
    webContents: contents as unknown as BrowserContentsLike,
    setBounds: (bounds) => view.setBounds(bounds),
    setVisible: (visible) => view.setVisible(visible)
  }
}

/**
 * When to use: app startup — the one BrowserService wired to Electron's view
 * factory and the Hypagon host over the app's main window.
 */
export function createBrowserService(): BrowserService {
  const profile = detectHostBrowserProfile()
  return new BrowserService({
    profile,
    window: () => BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null,
    createView: createElectronView,
    createKit: (handle, pageVisible) =>
      createBrowserKit(handle, {
        windowFocused: () => BrowserWindow.getFocusedWindow() !== null,
        appVersion: app.getVersion(),
        pageVisible: () => {
          const win = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed())
          return pageVisible() && Boolean(win && win.isVisible() && !win.isMinimized())
        }
      })
  })
}
