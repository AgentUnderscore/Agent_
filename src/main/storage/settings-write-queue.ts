/**
 * When to use: a file-backed config service performs read-modify-write updates
 * that must not lose concurrent patches; queues each update after the previous
 * one settles (even when a previous update failed).
 */
export class SettingsWriteQueue<T> {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly read: () => Promise<T>,
    private readonly write: (value: T) => Promise<void>
  ) {}

  /** Run one serialized read-modify-write and return the written value. */
  run(change: (current: T) => T): Promise<T> {
    const next = this.queue
      .catch(() => undefined)
      .then(async () => {
        const value = change(await this.read())
        await this.write(value)
        return value
      })
    this.queue = next.catch(() => undefined)
    return next
  }
}
