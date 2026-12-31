/**
 * When to use: an ACP or harness request must settle within a bounded time so a
 * hung agent cannot block session open, probe or close. Rejects with the given
 * message and clears the timer once the promise settles.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}
