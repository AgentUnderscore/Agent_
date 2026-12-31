/** Default cap for in-memory session links kept by the scheduler. */
export const MEMORY_SESSION_LINKS_MAX = 500

/** Where a scheduled session run belongs for memory context resolution. */
export interface MemorySessionLink {
  /** Agent (bot) that the schedule runs. */
  botID: string
  /** Project the schedule is bound to, when any. */
  projectID?: string
}

/**
 * When to use: the scheduler records session -> agent/project links for runs
 * that have no durable chat record; the memory resolver reads them before chat
 * links so scheduled sessions keep their origin, and links stay bounded.
 */
export class MemorySessionLinks {
  private readonly links = new Map<string, MemorySessionLink>()

  constructor(private readonly max: number = MEMORY_SESSION_LINKS_MAX) {}

  /** Record or refresh one session's link, evicting the oldest beyond the cap. */
  set(sessionID: string, link: MemorySessionLink): void {
    this.links.delete(sessionID)
    this.links.set(sessionID, { ...link })
    while (this.links.size > this.max) {
      const oldest = this.links.keys().next().value
      if (oldest === undefined) break
      this.links.delete(oldest)
    }
  }

  /** Read one session's link, or undefined when it was never recorded. */
  get(sessionID: string): MemorySessionLink | undefined {
    return this.links.get(sessionID)
  }

  /** Drop one session's link, for example when a schedule rotates sessions. */
  delete(sessionID: string): void {
    this.links.delete(sessionID)
  }

  /** Drop links for sessions the scheduler retired or pruned. */
  prune(sessionIDs: Iterable<string>): void {
    for (const sessionID of sessionIDs) this.links.delete(sessionID)
  }

  /** Drop every recorded link. */
  clear(): void {
    this.links.clear()
  }
}
