import type { BrowserBounds } from '../../shared/browser'

/** The slice of Electron.WebContents the browser service drives; faked in tests. */
export interface BrowserContentsLike {
  loadURL(url: string): Promise<void> | void
  getURL(): string
  getTitle(): string
  isLoading(): boolean
  isDestroyed(): boolean
  canGoBack?(): boolean
  canGoForward?(): boolean
  goBack?(): void
  goForward?(): void
  reload?(): void
  stop?(): void
  close?(): void
  /** Allow Chromium background throttling (true) or keep timers/rendering active (false). */
  setBackgroundThrottling?(allowed: boolean): void
  navigationHistory?: {
    canGoBack(): boolean
    canGoForward(): boolean
    goBack(): void
    goForward(): void
  }
  on(event: string, listener: (...args: unknown[]) => void): unknown
}

/** One hosted browser view, wrapped so the service never imports Electron at runtime. */
export interface BrowserViewHandle {
  readonly view: unknown
  readonly webContents: BrowserContentsLike
  setBounds(bounds: BrowserBounds): void
  setVisible(visible: boolean): void
}
