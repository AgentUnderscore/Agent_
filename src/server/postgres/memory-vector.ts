import { toMemoryRecord, type MemoryRecordRow } from '../../main/storage/memory-record-rows'
import type {
  MemoryVectorHit,
  MemoryVectorIndex,
  MemoryVectorSearchInput
} from '../../main/storage/memory-vector-port'
import type { PgQueryable } from './database'
import { memoryRecallWherePg, PG_MEMORY_RECORD_COLUMNS } from './memory-queries'
import { pgVectorFromFloat32 } from './vector'

interface VectorHitRow extends MemoryRecordRow {
  score: number
}

/**
 * When to use: headless memory recall needs pgvector cosine search over the
 * stored embeddings with the same scope/status/expiry filter as desktop.
 */
export class PgMemoryVectorIndex implements MemoryVectorIndex {
  readonly backend = 'pgvector' as const

  constructor(private readonly db: PgQueryable) {}

  // Vectors live in memory_embeddings with cascade deletes, so there is no
  // separate index table to maintain for remove/upsert/rebuild/reconcile.
  remove(): Promise<void> {
    return Promise.resolve()
  }

  upsert(): Promise<void> {
    return Promise.resolve()
  }

  rebuild(): Promise<void> {
    return Promise.resolve()
  }

  reconcile(): Promise<void> {
    return Promise.resolve()
  }

  async search(input: MemoryVectorSearchInput): Promise<MemoryVectorHit[]> {
    if (input.limit <= 0) return []
    const vector = pgVectorFromFloat32(input.query)
    const { clause, params } = memoryRecallWherePg(input.filter, 3)
    const { rows } = await this.db.query<VectorHitRow>(
      `SELECT ${PG_MEMORY_RECORD_COLUMNS},
              1 - (e.vector <=> $1::vector) AS score
       FROM memory_embeddings e
       JOIN memory_records ON memory_records.seq = e.record_seq
       WHERE e.fingerprint = $2 AND ${clause}
       ORDER BY e.vector <=> $1::vector ASC, memory_records.updated_at DESC, memory_records.seq DESC
       LIMIT $${params.length + 3}`,
      [vector, input.fingerprint, ...params, input.limit]
    )
    return rows.map((row) => ({ record: toMemoryRecord(row), score: Number(row.score) }))
  }
}
