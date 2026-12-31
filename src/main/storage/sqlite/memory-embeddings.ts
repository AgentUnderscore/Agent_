import type { DatabaseSync } from 'node:sqlite'
import type {
  EmbeddingJob,
  EmbeddingJobSummary,
  EmbeddingMeta,
  EmbeddingSnapshot,
  MemoryEmbeddingStore,
  StoredEmbedding
} from '../memory-embedding-store'
import { inTransaction } from './sql'

interface MetaRow {
  active_fingerprint: string
  endpoint: string
  model: string
  dim: number
  updated_at: number
}

/**
 * When to use: the settings service changed the embedding provider and stale
 * outbox jobs for other fingerprints must not compete with the new target.
 */
export function deleteEmbeddingJobsExcept(db: DatabaseSync, fingerprint: string): number {
  const result = db
    .prepare('DELETE FROM memory_embedding_jobs WHERE fingerprint != ?')
    .run(fingerprint)
  return Number(result.changes)
}

/** Most recent job error for one fingerprint, surfaced as degraded status. */
export function latestEmbeddingJobError(db: DatabaseSync, fingerprint: string): string | null {
  const row = db
    .prepare(
      `SELECT last_error FROM memory_embedding_jobs
       WHERE fingerprint = ? AND last_error IS NOT NULL
       ORDER BY updated_at DESC, record_seq DESC LIMIT 1`
    )
    .get(fingerprint) as { last_error: string | null } | undefined
  return row?.last_error ?? null
}

/**
 * When to use: memory writes and the embedding worker need durable vectors
 * and outbox jobs; `activateIndex` swaps active metadata and drops every row
 * belonging to the previous model/fingerprint in one transaction.
 */
export class SqliteMemoryEmbeddingStore implements MemoryEmbeddingStore {
  constructor(private readonly db: DatabaseSync) {}

  async snapshot(): Promise<EmbeddingSnapshot> {
    const row = this.db
      .prepare(
        `SELECT active_fingerprint, endpoint, model, dim, updated_at
         FROM memory_embedding_meta WHERE id = 1`
      )
      .get() as unknown as MetaRow | undefined
    const records = this.db.prepare('SELECT COUNT(*) AS count FROM memory_records').get() as {
      count: number
    }
    const embeddings = this.db
      .prepare('SELECT COUNT(*) AS count FROM memory_embeddings')
      .get() as { count: number }
    return {
      meta: row
        ? {
            fingerprint: row.active_fingerprint,
            endpoint: row.endpoint,
            model: row.model,
            dim: row.dim,
            updatedAt: row.updated_at
          }
        : null,
      records: records.count,
      embeddings: embeddings.count
    }
  }

  async activateIndex(meta: EmbeddingMeta): Promise<void> {
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO memory_embedding_meta (id, active_fingerprint, endpoint, model, dim, updated_at)
           VALUES (1, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             active_fingerprint = excluded.active_fingerprint,
             endpoint = excluded.endpoint,
             model = excluded.model,
             dim = excluded.dim,
             updated_at = excluded.updated_at`
        )
        .run(meta.fingerprint, meta.endpoint, meta.model, meta.dim, meta.updatedAt)
      this.db
        .prepare('DELETE FROM memory_embeddings WHERE fingerprint != ?')
        .run(meta.fingerprint)
      this.db
        .prepare('DELETE FROM memory_embedding_jobs WHERE fingerprint != ?')
        .run(meta.fingerprint)
    })
  }

  async jobsSummary(fingerprint?: string): Promise<EmbeddingJobSummary> {
    const where = fingerprint === undefined ? '1' : 'fingerprint = ?'
    const params = fingerprint === undefined ? [] : [fingerprint]
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS pending,
                COALESCE(SUM(CASE WHEN attempts > 0 OR last_error IS NOT NULL THEN 1 ELSE 0 END), 0) AS failing
         FROM memory_embedding_jobs WHERE ${where}`
      )
      .get(...params) as { pending: number; failing: number }
    return { pending: row.pending, failing: row.failing }
  }

  async dueJobs(fingerprint: string, now: number, limit: number): Promise<EmbeddingJob[]> {
    const rows = this.db
      .prepare(
        `SELECT j.record_seq AS seq, j.fingerprint AS fingerprint, j.attempts AS attempts,
                r.text AS text
         FROM memory_embedding_jobs j
         JOIN memory_records r ON r.seq = j.record_seq
         WHERE j.fingerprint = ? AND j.next_attempt_at <= ?
         ORDER BY j.next_attempt_at ASC, j.record_seq ASC
         LIMIT ?`
      )
      .all(fingerprint, now, limit) as unknown as EmbeddingJob[]
    return rows
  }

  async enqueueAll(fingerprint: string, at: number): Promise<number> {
    return inTransaction(this.db, () => {
      const rows = this.db
        .prepare('SELECT seq FROM memory_records ORDER BY seq ASC')
        .all() as unknown as Array<{ seq: number }>
      const insert = this.db.prepare(
        `INSERT INTO memory_embedding_jobs
           (record_seq, fingerprint, attempts, next_attempt_at, last_error, created_at, updated_at)
         VALUES (?, ?, 0, ?, NULL, ?, ?)
         ON CONFLICT(record_seq, fingerprint) DO UPDATE SET
           attempts = 0, next_attempt_at = excluded.next_attempt_at,
           last_error = NULL, updated_at = excluded.updated_at`
      )
      for (const row of rows) insert.run(row.seq, fingerprint, at, at, at)
      return rows.length
    })
  }

  async saveEmbedding(input: {
    seq: number
    fingerprint: string
    model: string
    dim: number
    vector: Uint8Array
    updatedAt: number
  }): Promise<void> {
    inTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO memory_embeddings (record_seq, fingerprint, model, dim, vector, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(record_seq, fingerprint) DO UPDATE SET
             model = excluded.model, dim = excluded.dim, vector = excluded.vector,
             updated_at = excluded.updated_at`
        )
        .run(
          input.seq,
          input.fingerprint,
          input.model,
          input.dim,
          input.vector,
          input.updatedAt
        )
      this.db
        .prepare('DELETE FROM memory_embedding_jobs WHERE record_seq = ? AND fingerprint = ?')
        .run(input.seq, input.fingerprint)
    })
  }

  async failJob(input: {
    seq: number
    fingerprint: string
    attempts: number
    nextAttemptAt: number
    error: string
    updatedAt: number
  }): Promise<void> {
    this.db
      .prepare(
        `UPDATE memory_embedding_jobs
         SET attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
         WHERE record_seq = ? AND fingerprint = ?`
      )
      .run(
        input.attempts,
        input.nextAttemptAt,
        input.error.slice(0, 500),
        input.updatedAt,
        input.seq,
        input.fingerprint
      )
  }

  async embeddingsFor(fingerprint: string): Promise<StoredEmbedding[]> {
    const rows = this.db
      .prepare(
        `SELECT record_seq AS seq, vector AS vector FROM memory_embeddings
         WHERE fingerprint = ? ORDER BY record_seq ASC`
      )
      .all(fingerprint) as unknown as Array<{ seq: number; vector: Uint8Array }>
    return rows
  }
}
