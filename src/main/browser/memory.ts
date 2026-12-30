import type { BrowserHumanRequest } from '../../shared/browser'

/** Live activity facts the browser memory policy reads from one session. */
export interface BrowserActivity {
  /** Number of browser tool calls currently in flight. */
  operations: number
  /** True while the Browser panel reports visible bounds for this session. */
  visible: boolean
  /** Last explicit user/agent activity or hide time in epoch milliseconds. */
  lastAt: number
}

/** What the memory policy may inspect or change on one browser session. */
export interface BrowserMemoryTarget {
  readonly activity: BrowserActivity
  readonly human: { active(): BrowserHumanRequest | null }
  readonly view: {
    hasView(): boolean
    /** True allows Chromium to throttle timers/rendering while hidden. */
    setBackgroundThrottling(allowed: boolean): void
    /** Close the native view while preserving session state for reload. */
    release(): void
  }
}

/** Timing and LRU knobs for one BrowserMemoryPolicy instance. */
export interface BrowserMemoryOptions {
  now?: () => number
  tickMs?: number
  throttleMs?: number
  discardMs?: number
  maxHidden?: number
}

/** Default idle policy: throttle after 60s, discard after 15min, keep active + 4 hidden. */
export const DEFAULT_BROWSER_MEMORY_POLICY = {
  tickMs: 15_000,
  throttleMs: 60_000,
  discardMs: 15 * 60_000,
  maxHidden: 4
} as const

/**
 * When to use: the embedded browser manager — throttle hidden idle views,
 * discard long-idle hidden views and enforce an LRU cap on hidden live views
 * while leaving visible, in-flight and human-blocked sessions untouched.
 */
export class BrowserMemoryPolicy {
  private readonly sessions: () => Iterable<BrowserMemoryTarget>
  private readonly now: () => number
  private readonly tickMs: number
  private readonly throttleMs: number
  private readonly discardMs: number
  private readonly maxHidden: number
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(sessions: () => Iterable<BrowserMemoryTarget>, options: BrowserMemoryOptions = {}) {
    this.sessions = sessions
    this.now = options.now ?? (() => Date.now())
    this.tickMs = options.tickMs ?? DEFAULT_BROWSER_MEMORY_POLICY.tickMs
    this.throttleMs = options.throttleMs ?? DEFAULT_BROWSER_MEMORY_POLICY.throttleMs
    this.discardMs = options.discardMs ?? DEFAULT_BROWSER_MEMORY_POLICY.discardMs
    this.maxHidden = options.maxHidden ?? DEFAULT_BROWSER_MEMORY_POLICY.maxHidden
  }

  /** When to use: BrowserService startup — run sweeps until stop is called. */
  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.sweep(), this.tickMs)
    this.timer.unref?.()
  }

  /** When to use: app quit — stop the periodic sweep timer. */
  stop(): void {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
  }

  /** When to use: a policy tick or a bounds change — apply throttle, idle discard and LRU eviction. */
  sweep(): void {
    const now = this.now()
    const live = [...this.sessions()].filter((target) => target.view.hasView())
    const hidden: BrowserMemoryTarget[] = []
    for (const target of live) {
      const grace = now - target.activity.lastAt < this.throttleMs
      const idleHidden = !target.activity.visible && !this.isProtected(target) && !grace
      target.view.setBackgroundThrottling(idleHidden)
      if (!target.activity.visible) hidden.push(target)
    }

    const kept: BrowserMemoryTarget[] = []
    for (const target of hidden) {
      const idle = now - target.activity.lastAt >= this.discardMs
      if (idle && !this.isProtected(target)) target.view.release()
      else kept.push(target)
    }

    let excess = kept.length - this.maxHidden
    if (excess <= 0) return
    const candidates = kept
      .filter((target) => !this.isProtected(target))
      .sort((left, right) => left.activity.lastAt - right.activity.lastAt)
    for (const target of candidates) {
      if (excess <= 0) break
      target.view.release()
      excess -= 1
    }
  }

  private isProtected(target: BrowserMemoryTarget): boolean {
    return target.activity.operations > 0 || target.human.active() !== null
  }
}
