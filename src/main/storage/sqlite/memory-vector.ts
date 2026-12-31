import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord } from '../../../shared/memory'
import type { EmbeddingMeta, StoredEmbedding } from '../memory-embedding-store'
import type { MemoryRecallFilter } from '../memory-store'
import { MEMORY_RECORD_COLUMNS, memoryRecallWhere, toMemoryRecord, type MemoryRecordRow } from './memory-rows'
import { inTransaction } from './sql'
import { loadSqliteVec } from './vector-helpers'

/** Vector KNN recall implementation selected at runtime. */
export type MemoryVectorBackend = 'sqlite-vec' | 'cosine'

/** One vector search result ordered best-first by the index. */
export interface MemoryVectorHit {
  record: MemoryRecord
  score: number
}

interface VectorRow extends MemoryRecordRow {
  vector?: Uint8Array
}

interface VecHitRow extends MemoryRecordRow {
  distance: number
}

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name)
  return Boolean(row)
}

function float32Bytes(values: Float32Array): Uint8Array {
  return new Uint8Array(values.buffer, values.byteOffset, values.byteLength)
}

function bytesToFloat32(bytes: Uint8Array): Float32Array {
  const copy = new Uint8Array(bytes)
  return new Float32Array(copy.buffer)
}

function cosineSimilarity(left: Float32Array, right: Float32Array): number {
  if (left.length !== right.length) return 0
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index]
    leftNorm += left[index] * left[index]
    rightNorm += right[index] * right[index]
  }
  const denominator = Math.sqrt(leftNorm) * Math.sqrt(rightNorm)
  return denominator === 0 ? 0 : dot / denominator
}

/**
 * When to use: memory recall needs a vector KNN index beside records; loads
 * sqlite-vec when available (`memory_vec` vec0 table) and otherwise falls back
 * to brute-force cosine over `memory_embeddings` BLOBs with the same contract.
 */
export class SqliteMemoryVectorIndex {
  readonly backend: MemoryVectorBackend

  constructor(
    private readonly db: DatabaseSync,
    options: { loadVec?: (db: DatabaseSync) => boolean } = {}
  ) {
    this.backend = (options.loadVec ?? loadSqliteVec)(db) ? 'sqlite-vec' : 'cosine'
  }

  /** Remove one record's vec0 row inside the caller's delete transaction. */
  remove(seq: number): void {
    if (this.backend !== 'sqlite-vec' || !tableExists(this.db, 'memory_vec')) return
    this.db.prepare('DELETE FROM memory_vec WHERE rowid = ?').run(BigInt(seq))
  }

  /** Upsert one active-index vector after its embedding row is saved. */
  upsert(seq: number, vector: Uint8Array): void {
    if (this.backend !== 'sqlite-vec' || !tableExists(this.db, 'memory_vec')) return
    this.db.prepare('DELETE FROM memory_vec WHERE rowid = ?').run(BigInt(seq))
    this.db
      .prepare('INSERT INTO memory_vec(rowid, embedding) VALUES (?, ?)')
      .run(BigInt(seq), vector)
  }

  /** Recreate the active vec0 table for one dimension and populate it. */
  rebuild(meta: Pick<EmbeddingMeta, 'dim'>, embeddings: StoredEmbedding[]): void {
    if (this.backend !== 'sqlite-vec') return
    const dim = meta.dim
    if (!Number.isInteger(dim) || dim <= 0) {
      throw new Error(`Invalid embedding dimension for vector index: ${dim}`)
    }
    inTransaction(this.db, () => {
      this.db.exec('DROP TABLE IF EXISTS memory_vec')
      this.db.exec(`CREATE VIRTUAL TABLE memory_vec USING vec0(embedding float[${dim}])`)
      const insert = this.db.prepare('INSERT INTO memory_vec(rowid, embedding) VALUES (?, ?)')
      for (const embedding of embeddings) {
        if (embedding.vector.byteLength !== dim * 4) {
          throw new Error(`Embedding dimension mismatch for record ${embedding.seq}`)
        }
        insert.run(BigInt(embedding.seq), embedding.vector)
      }
    })
  }

  /**
   * When to use: startup after embedding tables open; rebuilds `memory_vec`
   * from active embeddings (or drops stale rows) so crash leftovers reconcile.
   */
  reconcile(meta: EmbeddingMeta | null, embeddings: StoredEmbedding[]): void {
    if (this.backend !== 'sqlite-vec') return
    if (!meta || embeddings.length === 0) {
      if (tableExists(this.db, 'memory_vec')) this.db.exec('DROP TABLE memory_vec')
      return
    }
    this.rebuild(meta, embeddings)
  }

  /**
   * When to use: hybrid recall needs vectors for the same allowed scopes,
   * status and expiry filter; returns records ordered best-first.
   */
  async search(input: {
    query: Float32Array
    filter: MemoryRecallFilter
    limit: number
    fingerprint: string
  }): Promise<MemoryVectorHit[]> {
    if (input.limit <= 0) return []
    if (this.backend === 'sqlite-vec') {
      if (!tableExists(this.db, 'memory_vec')) return []
      return this.searchVec(input.query, input.filter, input.limit)
    }
    return this.searchCosine(input.query, input.filter, input.limit, input.fingerprint)
  }

  private searchVec(query: Float32Array, filter: MemoryRecallFilter, limit: number): MemoryVectorHit[] {
    const totalRow = this.db.prepare('SELECT COUNT(*) AS count FROM memory_vec').get() as {
      count: number
    }
    const total = totalRow.count
    if (total === 0) return []
    const { clause, params } = memoryRecallWhere(filter)
    const statement = this.db.prepare(
      `SELECT ${MEMORY_RECORD_COLUMNS}, knn.distance AS distance
       FROM (SELECT rowid, distance FROM memory_vec WHERE embedding MATCH ? AND k = ?) knn
       JOIN memory_records ON memory_records.seq = knn.rowid
       WHERE ${clause}
       ORDER BY knn.distance ASC, memory_records.updated_at DESC, memory_records.seq DESC
       LIMIT ?`
    )
    // vec0 KNN has no scope predicate inside k, so expand k until enough
    // allowed rows are found or every vector has been considered.
    const queryBytes = float32Bytes(query)
    let k = Math.min(total, Math.max(limit * 8, 16))
    for (;;) {
      const rows = statement.all(queryBytes, BigInt(k), ...params, limit) as unknown as VecHitRow[]
      if (rows.length >= limit || k >= total) {
        return rows.map((row) => ({
          record: toMemoryRecord(row),
          score: 1 - row.distance
        }))
      }
      k = Math.min(total, k * 4)
    }
  }

  private searchCosine(
    query: Float32Array,
    filter: MemoryRecallFilter,
    limit: number,
    fingerprint: string
  ): MemoryVectorHit[] {
    const { clause, params } = memoryRecallWhere(filter)
    const rows = this.db
      .prepare(
        `SELECT ${MEMORY_RECORD_COLUMNS}, e.vector AS vector
         FROM memory_embeddings e
         JOIN memory_records ON memory_records.seq = e.record_seq
         WHERE e.fingerprint = ? AND ${clause}`
      )
      .all(fingerprint, ...params) as unknown as VectorRow[]
    const scored = rows
      .map((row) => {
        const vector = row.vector ? bytesToFloat32(row.vector) : new Float32Array()
        return { record: toMemoryRecord(row), score: cosineSimilarity(query, vector) }
      })
      .sort(
        (left, right) =>
          right.score - left.score ||
          right.record.updatedAt - left.record.updatedAt ||
          right.record.seq - left.record.seq
      )
    return scored.slice(0, limit)
  }
}
