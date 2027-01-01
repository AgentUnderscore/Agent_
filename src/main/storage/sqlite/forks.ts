import type { DatabaseSync } from 'node:sqlite'
import type { SessionFork } from '../../../shared/fork-types'
import { toFork } from '../domain-rows'
import type { SessionForkRepository } from '../domain-ports'
import { inTransaction } from './sql'

/**
 * When to use: SQLite-backed fork-link storage; the link is fully relational
 * with one row per created fork and insertion order kept by the autoincrement
 * sequence.
 */
export class SqliteForkRepository implements SessionForkRepository {
  constructor(private readonly db: DatabaseSync) {}

  async list(): Promise<SessionFork[]> {
    const rows = this.db
      .prepare(
        `SELECT fork_id, source_id, mode, created_at
         FROM session_forks ORDER BY seq ASC`
      )
      .all() as unknown as Parameters<typeof toFork>[0][]
    return rows.map(toFork)
  }

  async record(fork: SessionFork): Promise<void> {
    inTransaction(this.db, () => {
      this.db.prepare('DELETE FROM session_forks WHERE fork_id = ?').run(fork.forkID)
      this.db
        .prepare(
          `INSERT INTO session_forks (fork_id, source_id, mode, created_at)
           VALUES (?, ?, ?, ?)`
        )
        .run(fork.forkID, fork.sourceID, fork.mode, fork.createdAt)
    })
  }

  async forget(forkID: string): Promise<void> {
    this.db.prepare('DELETE FROM session_forks WHERE fork_id = ?').run(forkID)
  }

  /** Insert filtered legacy rows in order inside the caller's import transaction. */
  importRows(forks: SessionFork[]): void {
    const insert = this.db.prepare(
      `INSERT INTO session_forks (fork_id, source_id, mode, created_at)
       VALUES (?, ?, ?, ?)`
    )
    for (const fork of forks) insert.run(fork.forkID, fork.sourceID, fork.mode, fork.createdAt)
  }
}
