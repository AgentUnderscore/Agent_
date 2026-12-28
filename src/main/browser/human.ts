import type {
  BrowserHumanReplyInput,
  BrowserHumanRequest,
  BrowserHumanRequestInput,
  BrowserHumanResult
} from '../../shared/browser'

/** How the app summons and alerts the person while a request is pending. */
export interface BrowserHumanAlert {
  ask(request: BrowserHumanRequest, bringToFront: boolean): void
  clear(): void
}

/** What the desk needs from the service: a clock and a state-change hook. */
export interface BrowserHumanDeskOptions {
  now?: () => number
  onChange?: (request: BrowserHumanRequest | null) => void
}

const DEFAULT_TIMEOUT_SECONDS = 180
const MIN_TIMEOUT_SECONDS = 5
const MAX_TIMEOUT_SECONDS = 1800

/**
 * When to use: the browser's human-in-the-loop lifecycle — one pending request
 * at a time, resolved by the panel, cancelled, or timed out, with an optional
 * desktop alert on start and clear.
 */
export class BrowserHumanDesk {
  private activeRequest: BrowserHumanRequest | null = null
  private resolver: ((result: BrowserHumanResult) => void) | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private alert: BrowserHumanAlert | null = null
  private readonly now: () => number
  private readonly onChange?: (request: BrowserHumanRequest | null) => void

  constructor(options: BrowserHumanDeskOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.onChange = options.onChange
  }

  /** The request currently waiting on a person, or null. */
  active(): BrowserHumanRequest | null {
    return this.activeRequest
  }

  /** Wire the desktop alert hooks once the window exists. */
  setAlert(alert: BrowserHumanAlert | null): void {
    this.alert = alert
  }

  /** Start a request and return the promise the agent's tool call awaits. */
  request(input: BrowserHumanRequestInput, url = ''): Promise<BrowserHumanResult> {
    if (this.activeRequest) this.close('cancelled', 'Superseded by a newer request.')
    const now = this.now()
    const timeoutSeconds = Math.max(
      MIN_TIMEOUT_SECONDS,
      Math.min(MAX_TIMEOUT_SECONDS, Math.round(input.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS))
    )
    const request: BrowserHumanRequest = {
      id: `hil_${now}_${Math.random().toString(36).slice(2, 8)}`,
      reason: input.reason.trim() || 'Human assistance requested.',
      url,
      requestedAt: now,
      timeoutSeconds,
      expiresAt: now + timeoutSeconds * 1000
    }
    this.activeRequest = request
    const promise = new Promise<BrowserHumanResult>((resolve) => {
      this.resolver = resolve
    })
    this.timer = setTimeout(() => {
      if (this.activeRequest?.id === request.id) {
        this.close('timeout', `Human assistance timed out after ${timeoutSeconds} seconds.`)
      }
    }, timeoutSeconds * 1000)
    this.timer.unref?.()
    this.onChange?.(request)
    try {
      this.alert?.ask(request, input.bringToFront !== false)
    } catch {
      // The panel request still stands even if the desktop alert cannot show.
    }
    return promise
  }

  /** Resolve the active request; an id, when given, must match it. */
  resolve(id?: string, notes?: string): boolean {
    if (id && this.activeRequest?.id !== id) return false
    return this.close('resolved', notes?.trim() || 'User confirmed in the browser panel.')
  }

  /** Cancel the active request; an id, when given, must match it. */
  cancel(id?: string): boolean {
    if (id && this.activeRequest?.id !== id) return false
    return this.close('cancelled', 'Human assistance was cancelled.')
  }

  /** Answer the panel's Done or Cancel click. */
  reply(input: BrowserHumanReplyInput): boolean {
    return input.decision === 'resolved'
      ? this.resolve(input.id, input.notes)
      : this.cancel(input.id)
  }

  /** App quit or view teardown: settle a pending tool call instead of hanging it. */
  dispose(): void {
    if (this.activeRequest) this.close('cancelled', 'The browser was closed.')
    this.alert = null
  }

  private close(status: BrowserHumanResult['status'], notes?: string): boolean {
    const request = this.activeRequest
    const resolve = this.resolver
    if (!request || !resolve) return false
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.activeRequest = null
    this.resolver = null
    const elapsedSeconds = Math.max(0, Math.round((this.now() - request.requestedAt) / 1000))
    const result: BrowserHumanResult = {
      status,
      elapsedSeconds,
      ...(notes ? { notes } : {})
    }
    this.onChange?.(null)
    try {
      this.alert?.clear()
    } catch {
      // Clearing the alert is best effort; the request is already settled.
    }
    resolve(result)
    return true
  }
}
