/** A pending human-in-the-loop request shown in the Browser panel. */
export interface BrowserHumanRequest {
  id: string
  reason: string
  url: string
  requestedAt: number
  timeoutSeconds: number
  expiresAt: number
}

/** What a human-in-the-loop request ends with. */
export interface BrowserHumanResult {
  status: 'resolved' | 'cancelled' | 'timeout'
  elapsedSeconds: number
  notes?: string
}

/** What the agent's request_human tool asks the browser to do. */
export interface BrowserHumanRequestInput {
  reason: string
  timeoutSeconds?: number
  bringToFront?: boolean
}

/** What the panel sends back when the person finishes or cancels. */
export interface BrowserHumanReplyInput {
  id: string
  decision: 'resolved' | 'cancelled'
  notes?: string
}

/** Who controls a session's browser: the agent's tools, or the person at the panel. */
export type BrowserControl = 'agent' | 'user'

/** What the embedded browser shows and the toolbar can offer. */
export interface BrowserState {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error: string | null
  human: BrowserHumanRequest | null
  control: BrowserControl
}

/** A native browser view rect in window CSS pixels. */
export interface BrowserBounds {
  x: number
  y: number
  width: number
  height: number
}

/** The toolbar commands the renderer may ask the main process to run. */
export type BrowserAction = 'back' | 'forward' | 'reload' | 'stop'

/** The session key for browser work when no session has been selected yet. */
export const DEFAULT_BROWSER_SESSION = 'default'

/** Normalize a session id into the browser manager's stable map key. */
export function browserSessionKey(sessionID?: string | null): string {
  const trimmed = typeof sessionID === 'string' ? sessionID.trim() : ''
  return trimmed || DEFAULT_BROWSER_SESSION
}

/** One session's state push; the renderer filters out other sessions. */
export interface BrowserStateUpdate {
  sessionID: string
  state: BrowserState
}

/** One session's human-in-the-loop request push, so the panel can reveal it. */
export interface BrowserHumanRequestEvent {
  sessionID: string
  request: BrowserHumanRequest
}

/** The starting state before any page has loaded. */
export const EMPTY_BROWSER_STATE: BrowserState = {
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  error: null,
  human: null,
  control: 'agent'
}

/** Longest address or search input the browser will accept. */
const MAX_URL_CHARS = 2048

/**
 * When to use: the address bar and the agent navigate tool — turn a URL, host
 * or search phrase into an http(s) URL. Other schemes are refused.
 */
export function resolveBrowserUrl(input: string): string {
  const text = input.trim()
  if (!text) throw new Error('Enter a URL or search term.')
  if (text.length > MAX_URL_CHARS) throw new Error('The address is too long.')
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)
  if (scheme) {
    const protocol = scheme[1].toLowerCase()
    if (protocol !== 'http' && protocol !== 'https') {
      throw new Error('Only http and https addresses can be opened.')
    }
    return new URL(text).toString()
  }
  if (/^(?:javascript|data|file|vbscript|blob|about|mailto|ftp|chrome|view-source):/i.test(text)) {
    throw new Error('Only http and https addresses can be opened.')
  }
  const local = /^localhost(:\d+)?([/?#]|$)/i.test(text)
  if (!/\s/.test(text) && (text.includes('.') || local)) {
    return new URL(`https://${text}`).toString()
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`
}
