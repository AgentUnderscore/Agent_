import type { SessionFork } from '../../shared/fork-types'
import { toFork, type ForkRow } from '../../main/storage/domain-rows'
import type { SessionForkRepository } from '../../main/storage/domain-ports'
import type { PostgresDatabase } from './database'

/**
 * When to use: the headless server needs fork-link storage on Postgres with
 * the same append-order replacement semantics as the desktop SQLite store.
 */
export class PgForkRepository implements SessionForkRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async list(): Promise<SessionFork[]> {
    const { rows } = await this.db.query<ForkRow>(
      `SELECT fork_id, source_id, mode, created_at
       FROM session_forks ORDER BY seq ASC`
    )
    return rows.map(toFork)
  }

  async record(fork: SessionFork): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query('DELETE FROM session_forks WHERE fork_id = $1', [fork.forkID])
      await tx.query(
        `INSERT INTO session_forks (fork_id, source_id, mode, created_at)
         VALUES ($1, $2, $3, $4)`,
        [fork.forkID, fork.sourceID, fork.mode, fork.createdAt]
      )
    })
  }

  async forget(forkID: string): Promise<void> {
    await this.db.query('DELETE FROM session_forks WHERE fork_id = $1', [forkID])
  }
}
