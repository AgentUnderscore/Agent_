import type { DatabaseSync } from 'node:sqlite'
import type { SessionFork, SessionForkMode } from '../../../shared/fork-types'
import type { SessionForkRepository } from '../domain-ports'
import { inTransaction } from './sql'

interface ForkRow {
  fork_id: string
  source_id: string
  mode: string
  created_at: number
}

function toFork(row: ForkRow): SessionFork {
  return {
    forkID: row.fork_id,
    sourceID: row.source_id,
    mode: row.mode as SessionForkMode,
    createdAt: row.created_at
  }
}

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
      .all() as unknown as ForkRow[]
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
