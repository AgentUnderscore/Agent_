import type { RuntimeEvent } from '../../shared/harness/events'

/**
 * When to use: a runtime adapter needs a buffered async stream of normalized
 * events that ends cleanly when its session closes.
 */
export class RuntimeEventQueue {
  private readonly buffer: RuntimeEvent[] = []
  private readonly waiters: Array<(value: RuntimeEvent | null) => void> = []
  private ended = false

  /** Append one event unless the queue has already ended. */
  push(event: RuntimeEvent): void {
    if (this.ended) return
    const waiter = this.waiters.shift()
    if (waiter) waiter(event)
    else this.buffer.push(event)
  }

  /** End the stream and wake every waiting consumer. */
  end(): void {
    if (this.ended) return
    this.ended = true
    for (const waiter of this.waiters.splice(0)) waiter(null)
  }

  /** Yield buffered events, then await new ones until the queue ends. */
  async *iterate(): AsyncIterableIterator<RuntimeEvent> {
    while (true) {
      const buffered = this.buffer.shift()
      if (buffered) {
        yield buffered
        continue
      }
      if (this.ended) return
      const next = await new Promise<RuntimeEvent | null>((resolve) => {
        this.waiters.push(resolve)
      })
      if (next === null) return
      yield next
    }
  }
}
