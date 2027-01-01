import type { MemoryRecord } from '../../shared/memory'
import type {
  MemoryInsertOptions,
  MemoryLexicalBackend,
  MemoryLexicalHit,
  MemoryRecallFilter
} from '../../main/storage/memory-store'
import { memoryQueryTerms } from '../../main/storage/memory-query-terms'
import { toMemoryRecord, type MemoryRecordRow } from '../../main/storage/memory-record-rows'
import { memoryInsertValues, MemoryStoreBase } from '../../main/storage/memory-store-base'
import type { PostgresDatabase } from './database'
import {
  listMemoryRecords,
  memoryRecallWherePg,
  PG_MEMORY_RECORD_COLUMNS,
  selectMemoryRow,
  transitionMemoryStatus
} from './memory-queries'

interface MemoryHitRow extends MemoryRecordRow {
  score: number
}

/**
 * When to use: the headless server needs scoped memory storage on Postgres with
 * tsvector lexical recall, pgvector-backed embeddings and tombstoned deletes.
 */
export class PgMemoryStore extends MemoryStoreBase {
  readonly lexicalBackend: MemoryLexicalBackend = 'tsvector'

  constructor(private readonly db: PostgresDatabase) {
    super({
      selectRow: async (id) => selectMemoryRow(db, id),
      listRecords: async (query, options) => listMemoryRecords(db, query, options),
      transitionStatus: async (id, status, now) => transitionMemoryStatus(db, id, status, now)
    })
  }

  async insert(record: MemoryRecord, options: MemoryInsertOptions = {}): Promise<MemoryRecord> {
    const seq = await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ seq: number }>(
        `INSERT INTO memory_records
           (id, scope, scope_id, kind, text, author_kind, author_id, status, confidence,
            source_json, content_hash, supersedes, created_at, updated_at, expires_at, metadata_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16::jsonb)
         RETURNING seq`,
        memoryInsertValues(record)
      )
      const insertedSeq = rows[0].seq
      if (record.supersedes && record.status === 'active') {
        await tx.query(
          `UPDATE memory_records SET status = 'archived', updated_at = $1
           WHERE id = $2 AND scope = $3 AND scope_id = $4 AND status != 'archived'`,
          [record.updatedAt, record.supersedes, record.scope, record.scopeId]
        )
      }
      if (options.queueFingerprint) {
        await tx.query(
          `INSERT INTO memory_embedding_jobs
             (record_seq, fingerprint, attempts, next_attempt_at, last_error, created_at, updated_at)
           VALUES ($1, $2, 0, $3, NULL, $4, $5)
           ON CONFLICT (record_seq, fingerprint) DO UPDATE SET
             attempts = 0, next_attempt_at = excluded.next_attempt_at, last_error = NULL,
             created_at = excluded.created_at, updated_at = excluded.updated_at`,
          [
            insertedSeq,
            options.queueFingerprint,
            record.createdAt,
            record.createdAt,
            record.createdAt
          ]
        )
      }
      return insertedSeq
    })
    return { ...record, seq }
  }

  async deleteById(id: string, deletedAt: number): Promise<MemoryRecord | null> {
    return this.db.transaction(async (tx) => {
      const row = await selectMemoryRow(tx, id)
      if (!row) return null
      await tx.query('DELETE FROM memory_records WHERE seq = $1', [row.seq])
      await tx.query(
        `INSERT INTO memory_tombstones (id, scope, scope_id, deleted_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO UPDATE SET
           scope = excluded.scope, scope_id = excluded.scope_id, deleted_at = excluded.deleted_at`,
        [row.id, row.scope, row.scope_id, deletedAt]
      )
      return toMemoryRecord(row)
    })
  }

  async searchLexical(
    query: string,
    filter: MemoryRecallFilter,
    limit: number
  ): Promise<MemoryLexicalHit[]> {
    if (limit <= 0) return []
    const terms = memoryQueryTerms(query)
    if (terms.length === 0) return []
    const tsquery = terms.map((term) => `'${term.replace(/'/g, "''")}'`).join(' | ')
    const { clause, params } = memoryRecallWherePg(filter, 2)
    const { rows } = await this.db.query<MemoryHitRow>(
      `SELECT ${PG_MEMORY_RECORD_COLUMNS},
              ts_rank_cd(to_tsvector('simple', memory_records.text), to_tsquery('simple', $1)) AS score
       FROM memory_records
       WHERE to_tsvector('simple', memory_records.text) @@ to_tsquery('simple', $1)
         AND ${clause}
       ORDER BY score DESC, memory_records.updated_at DESC, memory_records.seq DESC
       LIMIT $${params.length + 2}`,
      [tsquery, ...params, limit]
    )
    return rows.map((row) => ({ record: toMemoryRecord(row), rank: Number(row.score) }))
  }

  async pruneExpired(now: number): Promise<number> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{
        seq: number
        id: string
        scope: string
        scope_id: string
      }>(
        `SELECT seq, id, scope, scope_id FROM memory_records
         WHERE expires_at IS NOT NULL AND expires_at <= $1 ORDER BY seq ASC`,
        [now]
      )
      for (const row of rows) {
        await tx.query('DELETE FROM memory_records WHERE seq = $1', [row.seq])
        await tx.query(
          `INSERT INTO memory_tombstones (id, scope, scope_id, deleted_at)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE SET
             scope = excluded.scope, scope_id = excluded.scope_id, deleted_at = excluded.deleted_at`,
          [row.id, row.scope, row.scope_id, now]
        )
      }
      return rows.length
    })
  }

  async pruneTombstones(cutoff: number): Promise<number> {
    const result = await this.db.query('DELETE FROM memory_tombstones WHERE deleted_at < $1', [
      cutoff
    ])
    return result.rowCount ?? 0
  }
}
