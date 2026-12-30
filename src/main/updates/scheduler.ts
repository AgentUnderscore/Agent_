/**
 * When to use: the single interval timer behind automatic update checks. A new
 * schedule replaces the previous one and the timer never keeps Electron alive.
 */
export class UpdateScheduler {
  private timer: ReturnType<typeof setInterval> | null = null

  /** Start (or replace) the check interval in minutes. */
  schedule(minutes: number, run: () => void): void {
    this.stop()
    this.timer = setInterval(run, minutes * 60_000)
    ;(this.timer as { unref?: () => void }).unref?.()
  }

  /** Stop any scheduled check. */
  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
