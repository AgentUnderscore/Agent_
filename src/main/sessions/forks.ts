import type { SessionFork } from '../../shared/fork-types'
import type { SessionForkRepository } from '../storage/domain-ports'
import { JsonForkRepository } from '../storage/json-domain-adapters'

/**
 * Persist the app-owned link from each fork back to its source. OpenCode answers
 * a fork with no parent, so without this record a fork cannot report back to or
 * be found from the session it copied. It stores only ids, modes and timestamps.
 */
export class SessionForkStore {
  private readonly repository: SessionForkRepository
  private queue: Promise<unknown> = Promise.resolve()

  constructor(file: string, repository?: SessionForkRepository) {
    this.repository = repository ?? new JsonForkRepository(file)
  }

  /** Every recorded fork link, in the order recorded. */
  async list(): Promise<SessionFork[]> {
    return this.repository.list()
  }

  /** Record a fork, replacing any earlier link with the same fork id. */
  async record(fork: SessionFork): Promise<void> {
    await this.mutate(() => this.repository.record(fork))
  }

  /** Remove one fork's link, leaving every other fork untouched. */
  async forget(forkID: string): Promise<void> {
    await this.mutate(() => this.repository.forget(forkID))
  }

  /** Every fork copied from one source session. */
  async forSource(sourceID: string): Promise<SessionFork[]> {
    return (await this.list()).filter((fork) => fork.sourceID === sourceID)
  }

  /** The session a fork was copied from, or null when it has no link. */
  async sourceOf(forkID: string): Promise<string | null> {
    return (await this.list()).find((fork) => fork.forkID === forkID)?.sourceID ?? null
  }

  /**
   * Run one mutation at a time, so two callers in this app cannot clobber each
   * other. The queue orders writers inside this process only: the store belongs
   * to one app instance, and a second instance pointed at the same data is not
   * a supported writer.
   */
  private mutate(change: () => Promise<void>): Promise<void> {
    const next = this.queue.then(change)
    this.queue = next.catch(() => undefined)
    return next
  }
}
