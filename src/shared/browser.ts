import { z } from 'zod'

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

/** What the embedded browser shows and the toolbar can offer. */
export interface BrowserState {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  error: string | null
  human: BrowserHumanRequest | null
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

/** The starting state before any page has loaded. */
export const EMPTY_BROWSER_STATE: BrowserState = {
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  error: null,
  human: null
}

/** Longest address or search input the browser will accept. */
const MAX_URL_CHARS = 2048

/** Validate an address-bar submission before it reaches the browser service. */
export const browserNavigateSchema = z
  .object({
    url: z.string().trim().min(1).max(MAX_URL_CHARS)
  })
  .strict()

/** Validate one toolbar history command. */
export const browserCommandSchema = z
  .object({
    action: z.enum(['back', 'forward', 'reload', 'stop'])
  })
  .strict()

/** Validate a viewport rect, or null when the native view must hide. */
export const browserBoundsSchema = z
  .object({
    bounds: z
      .object({
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().finite().min(0).max(10_000),
        height: z.number().finite().min(0).max(10_000)
      })
      .strict()
      .nullable()
  })
  .strict()

/** Validate the panel's Done or Cancel answer to the active human request. */
export const browserReplyHumanSchema = z
  .object({
    id: z.string().min(1).max(100),
    decision: z.enum(['resolved', 'cancelled']),
    notes: z.string().trim().max(500).optional()
  })
  .strict()

/** Inferred input for an address-bar navigation. */
export type BrowserNavigateInput = z.infer<typeof browserNavigateSchema>
/** Inferred input for a toolbar command. */
export type BrowserCommandInput = z.infer<typeof browserCommandSchema>
/** Inferred input for view placement. */
export type BrowserBoundsInput = z.infer<typeof browserBoundsSchema>
/** Inferred input for answering a human request. */
export type BrowserReplyHumanInput = z.infer<typeof browserReplyHumanSchema>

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
