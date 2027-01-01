import type {
  EmbeddingJob,
  EmbeddingJobSummary,
  EmbeddingMeta,
  EmbeddingSnapshot,
  MemoryEmbeddingStore,
  StoredEmbedding
} from '../../main/storage/memory-embedding-store'
import type { PostgresDatabase } from './database'
import { pgVectorFromBytes, pgVectorToBytes } from './vector'

interface MetaRow {
  active_fingerprint: string
  endpoint: string
  model: string
  dim: number
  updated_at: number
}

/**
 * When to use: the headless server needs durable memory embedding vectors,
 * outbox jobs and active index metadata on Postgres with pgvector storage.
 */
export class PgMemoryEmbeddingStore implements MemoryEmbeddingStore {
  constructor(private readonly db: PostgresDatabase) {}

  async snapshot(): Promise<EmbeddingSnapshot> {
    const metaResult = await this.db.query<MetaRow>(
      `SELECT active_fingerprint, endpoint, model, dim, updated_at
       FROM memory_embedding_meta WHERE id = 1`
    )
    const recordsResult = await this.db.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM memory_records'
    )
    const embeddingsResult = await this.db.query<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM memory_embeddings'
    )
    const row = metaResult.rows[0]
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
      records: recordsResult.rows[0]?.count ?? 0,
      embeddings: embeddingsResult.rows[0]?.count ?? 0
    }
  }

  async activateIndex(meta: EmbeddingMeta): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO memory_embedding_meta (id, active_fingerprint, endpoint, model, dim, updated_at)
         VALUES (1, $1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
           active_fingerprint = excluded.active_fingerprint,
           endpoint = excluded.endpoint,
           model = excluded.model,
           dim = excluded.dim,
           updated_at = excluded.updated_at`,
        [meta.fingerprint, meta.endpoint, meta.model, meta.dim, meta.updatedAt]
      )
      await tx.query('DELETE FROM memory_embeddings WHERE fingerprint != $1', [meta.fingerprint])
      await tx.query('DELETE FROM memory_embedding_jobs WHERE fingerprint != $1', [
        meta.fingerprint
      ])
    })
  }

  async jobsSummary(fingerprint?: string): Promise<EmbeddingJobSummary> {
    const where = fingerprint === undefined ? 'TRUE' : 'fingerprint = $1'
    const params = fingerprint === undefined ? [] : [fingerprint]
    const { rows } = await this.db.query<{ pending: number; failing: number }>(
      `SELECT COUNT(*)::int AS pending,
              COALESCE(SUM(CASE WHEN attempts > 0 OR last_error IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS failing
       FROM memory_embedding_jobs WHERE ${where}`,
      params
    )
    return { pending: rows[0]?.pending ?? 0, failing: rows[0]?.failing ?? 0 }
  }

  async dueJobs(fingerprint: string, now: number, limit: number): Promise<EmbeddingJob[]> {
    const { rows } = await this.db.query<EmbeddingJob>(
      `SELECT j.record_seq AS seq, j.fingerprint AS fingerprint, j.attempts AS attempts,
              r.text AS text
       FROM memory_embedding_jobs j
       JOIN memory_records r ON r.seq = j.record_seq
       WHERE j.fingerprint = $1 AND j.next_attempt_at <= $2
       ORDER BY j.next_attempt_at ASC, j.record_seq ASC
       LIMIT $3`,
      [fingerprint, now, limit]
    )
    return rows
  }

  async enqueueAll(fingerprint: string, at: number): Promise<number> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ seq: number }>(
        'SELECT seq FROM memory_records ORDER BY seq ASC'
      )
      for (const row of rows) {
        await tx.query(
          `INSERT INTO memory_embedding_jobs
             (record_seq, fingerprint, attempts, next_attempt_at, last_error, created_at, updated_at)
           VALUES ($1, $2, 0, $3, NULL, $4, $5)
           ON CONFLICT (record_seq, fingerprint) DO UPDATE SET
             attempts = 0, next_attempt_at = excluded.next_attempt_at,
             last_error = NULL, updated_at = excluded.updated_at`,
          [row.seq, fingerprint, at, at, at]
        )
      }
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
    await this.db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO memory_embeddings (record_seq, fingerprint, model, dim, vector, updated_at)
         VALUES ($1, $2, $3, $4, $5::vector, $6)
         ON CONFLICT (record_seq, fingerprint) DO UPDATE SET
           model = excluded.model, dim = excluded.dim, vector = excluded.vector,
           updated_at = excluded.updated_at`,
        [
          input.seq,
          input.fingerprint,
          input.model,
          input.dim,
          pgVectorFromBytes(input.vector),
          input.updatedAt
        ]
      )
      await tx.query(
        'DELETE FROM memory_embedding_jobs WHERE record_seq = $1 AND fingerprint = $2',
        [input.seq, input.fingerprint]
      )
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
    await this.db.query(
      `UPDATE memory_embedding_jobs
       SET attempts = $1, next_attempt_at = $2, last_error = $3, updated_at = $4
       WHERE record_seq = $5 AND fingerprint = $6`,
      [
        input.attempts,
        input.nextAttemptAt,
        input.error.slice(0, 500),
        input.updatedAt,
        input.seq,
        input.fingerprint
      ]
    )
  }

  async embeddingsFor(fingerprint: string): Promise<StoredEmbedding[]> {
    const { rows } = await this.db.query<{ seq: number; vector: string }>(
      `SELECT record_seq AS seq, vector::text AS vector FROM memory_embeddings
       WHERE fingerprint = $1 ORDER BY record_seq ASC`,
      [fingerprint]
    )
    return rows.map((row) => ({ seq: row.seq, vector: pgVectorToBytes(row.vector) }))
  }
}
