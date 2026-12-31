/**
 * When to use: an A2A executor poll loop needs an abortable wait between room
 * snapshot checks without keeping timers alive after cancellation.
 */
export function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal.addEventListener('abort', finish, { once: true })
  })
}

/**
 * When to use: an approval follow-up text is mapped to approved only for an
 * explicit approval keyword; every other response is treated as denied.
 */
export function isApprovalResponse(text: string): boolean {
  return /^(approve|approved|allow|yes|ok|true)$/i.test(text.trim())
}
