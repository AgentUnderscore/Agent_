import type { DatabaseSync } from 'node:sqlite'
import type {
  MemoryKind,
  MemoryPrincipalKind,
  MemoryRecord,
  MemoryScope,
  MemorySource,
  MemoryStatus
} from '../../../shared/memory'
import type {
  MemoryInsertOptions,
  MemoryLexicalBackend,
  MemoryLexicalHit,
  MemoryListOptions,
  MemoryRecallFilter,
  MemoryStore
} from '../memory-store'
import { jsonbText, parseJsonText } from './jsonb'
import { inTransaction } from './sql'

interface MemoryRow {
  seq: number
  id: string
  scope: string
  scope_id: string
  kind: string
  text: string
  author_kind: string
  author_id: string | null
  status: string
  confidence: number | null
  source_json: string | null
  content_hash: string
  supersedes: string | null
  created_at: number
  updated_at: number
  expires_at: number | null
  metadata_json: string | null
}

interface MemoryHitRow extends MemoryRow {
  score: number
}

const COLUMNS = `
  memory_records.seq AS seq, memory_records.id AS id, memory_records.scope AS scope,
  memory_records.scope_id AS scope_id, memory_records.kind AS kind,
  memory_records.text AS text, memory_records.author_kind AS author_kind,
  memory_records.author_id AS author_id, memory_records.status AS status,
  memory_records.confidence AS confidence, memory_records.content_hash AS content_hash,
  memory_records.supersedes AS supersedes, memory_records.created_at AS created_at,
  memory_records.updated_at AS updated_at, memory_records.expires_at AS expires_at,
  json(memory_records.source_json) AS source_json,
  json(memory_records.metadata_json) AS metadata_json
`

function toRecord(row: MemoryRow): MemoryRecord {
  const source = parseJsonText<MemorySource>(row.source_json)
  const metadata = parseJsonText<Record<string, unknown>>(row.metadata_json)
  return {
    seq: row.seq,
    id: row.id,
    scope: row.scope as MemoryScope,
    scopeId: row.scope_id,
    kind: row.kind as MemoryKind,
    text: row.text,
    author: {
      kind: row.author_kind as MemoryPrincipalKind,
      ...(row.author_id !== null ? { id: row.author_id } : {})
    },
    status: row.status as MemoryStatus,
    ...(row.confidence !== null ? { confidence: row.confidence } : {}),
    ...(source !== undefined ? { source } : {}),
    contentHash: row.content_hash,
    ...(row.supersedes !== null ? { supersedes: row.supersedes } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.expires_at !== null ? { expiresAt: row.expires_at } : {}),
    ...(metadata !== undefined ? { metadata } : {})
  }
}

function hasTable(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name)
  return Boolean(row)
}

function scopeSql(scopes: MemoryRecallFilter['scopes']): {
  clause: string
  params: Array<string>
} {
  const clause = scopes.length
    ? scopes.map(() => '(memory_records.scope = ? AND memory_records.scope_id = ?)').join(' OR ')
    : '0'
  const params = scopes.flatMap((ref) => [ref.scope, ref.scopeId])
  return { clause: `(${clause})`, params }
}

function recallSql(filter: MemoryRecallFilter): {
  clause: string
  params: Array<string | number>
} {
  const scopes = scopeSql(filter.scopes)
  const statuses = filter.includeProposed
    ? "memory_records.status IN ('active','proposed')"
    : "memory_records.status = 'active'"
  const clause = `${scopes.clause} AND ${statuses} AND (memory_records.expires_at IS NULL OR memory_records.expires_at > ?)`
  return { clause, params: [...scopes.params, filter.now] }
}

/** Split a free-text query into safe FTS5 quoted terms or LIKE tokens. */
function queryTerms(query: string): string[] {
  const terms = query.match(/[\p{L}\p{N}_]+/gu) ?? []
  return [...new Set(terms.map((term) => term.toLowerCase()))]
}

function ftsQuery(query: string): string | null {
  const terms = queryTerms(query)
  if (terms.length === 0) return null
  return terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(' OR ')
}

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`
}

function searchFts(
  db: DatabaseSync,
  query: string,
  filter: MemoryRecallFilter,
  limit: number
): MemoryLexicalHit[] {
  const match = ftsQuery(query)
  if (!match) return []
  const { clause, params } = recallSql(filter)
  const rows = db
    .prepare(
      `SELECT ${COLUMNS}, bm25(memory_fts) AS score
       FROM memory_fts
       JOIN memory_records ON memory_records.seq = memory_fts.rowid
       WHERE memory_fts MATCH ? AND ${clause}
       ORDER BY bm25(memory_fts) ASC, memory_records.updated_at DESC, memory_records.seq DESC
       LIMIT ?`
    )
    .all(match, ...params, limit) as unknown as MemoryHitRow[]
  return rows.map((row) => ({ record: toRecord(row), rank: -row.score }))
}

function searchLike(
  db: DatabaseSync,
  query: string,
  filter: MemoryRecallFilter,
  limit: number
): MemoryLexicalHit[] {
  const terms = queryTerms(query)
  if (terms.length === 0) return []
  const { clause, params } = recallSql(filter)
  const likeClause = terms.map(() => "lower(memory_records.text) LIKE ? ESCAPE '\\'").join(' OR ')
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM memory_records
       WHERE ${clause} AND (${likeClause})
       ORDER BY memory_records.updated_at DESC, memory_records.seq DESC
       LIMIT ?`
    )
    .all(...params, ...terms.map(likePattern), limit) as unknown as MemoryRow[]
  return rows.map((row) => ({ record: toRecord(row), rank: 0 }))
}

function deleteSeq(db: DatabaseSync, hasFts: boolean, seq: number): void {
  if (hasFts) db.prepare('DELETE FROM memory_fts WHERE rowid = ?').run(seq)
  db.prepare('DELETE FROM memory_records WHERE seq = ?').run(seq)
}

function insertTombstone(
  db: DatabaseSync,
  id: string,
  scope: string,
  scopeId: string,
  deletedAt: number
): void {
  db.prepare(
    `INSERT INTO memory_tombstones (id, scope, scope_id, deleted_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET scope = excluded.scope, scope_id = excluded.scope_id, deleted_at = excluded.deleted_at`
  ).run(id, scope, scopeId, deletedAt)
}

/**
 * When to use: app composition and tests need the SQLite memory adapter; FTS5
 * rows stay keyed by `rowid = seq`, with a deterministic LIKE fallback when
 * the FTS table is unavailable. All deletes write a content-free tombstone.
 */
export class SqliteMemoryStore implements MemoryStore {
  readonly lexicalBackend: MemoryLexicalBackend
  private readonly hasFts: boolean

  constructor(private readonly db: DatabaseSync) {
    this.hasFts = hasTable(db, 'memory_fts')
    this.lexicalBackend = this.hasFts ? 'fts5' : 'like'
  }

  async insert(record: MemoryRecord, options: MemoryInsertOptions = {}): Promise<MemoryRecord> {
    const seq = inTransaction(this.db, () => {
      const info = this.db
        .prepare(
          `INSERT INTO memory_records
             (id, scope, scope_id, kind, text, author_kind, author_id, status, confidence,
              source_json, content_hash, supersedes, created_at, updated_at, expires_at, metadata_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, jsonb(?), ?, ?, ?, ?, ?, jsonb(?))`
        )
        .run(
          record.id,
          record.scope,
          record.scopeId,
          record.kind,
          record.text,
          record.author.kind,
          record.author.id ?? null,
          record.status,
          record.confidence ?? null,
          record.source === undefined ? null : jsonbText(record.source),
          record.contentHash,
          record.supersedes ?? null,
          record.createdAt,
          record.updatedAt,
          record.expiresAt ?? null,
          record.metadata === undefined ? null : jsonbText(record.metadata)
        )
      const insertedSeq = Number(info.lastInsertRowid)
      if (record.supersedes) {
        this.db
          .prepare(
            `UPDATE memory_records SET status = 'archived', updated_at = ?
             WHERE id = ? AND scope = ? AND scope_id = ? AND status != 'archived'`
          )
          .run(record.updatedAt, record.supersedes, record.scope, record.scopeId)
      }
      if (this.hasFts) {
        this.db
          .prepare('INSERT INTO memory_fts(rowid, seq, text) VALUES (?, ?, ?)')
          .run(insertedSeq, insertedSeq, record.text)
      }
      if (options.queueFingerprint) {
        this.db
          .prepare(
            `INSERT OR REPLACE INTO memory_embedding_jobs
               (record_seq, fingerprint, attempts, next_attempt_at, last_error, created_at, updated_at)
             VALUES (?, ?, 0, ?, NULL, ?, ?)`
          )
          .run(
            insertedSeq,
            options.queueFingerprint,
            record.createdAt,
            record.createdAt,
            record.createdAt
          )
      }
      return insertedSeq
    })
    return { ...record, seq }
  }

  async getById(id: string): Promise<MemoryRecord | null> {
    const row = this.db
      .prepare(`SELECT ${COLUMNS} FROM memory_records WHERE id = ?`)
      .get(id) as unknown as MemoryRow | undefined
    return row ? toRecord(row) : null
  }

  async list(
    scope: MemoryScope,
    scopeId: string,
    options: MemoryListOptions = {}
  ): Promise<MemoryRecord[]> {
    const params: Array<string | number> = [scope, scopeId]
    let sql = `SELECT ${COLUMNS} FROM memory_records WHERE scope = ? AND scope_id = ?`
    if (options.statuses?.length) {
      sql += ` AND status IN (${options.statuses.map(() => '?').join(',')})`
      params.push(...options.statuses)
    }
    if (!options.includeExpired) {
      sql += ' AND (expires_at IS NULL OR expires_at > ?)'
      params.push(options.now ?? Date.now())
    }
    sql += ' ORDER BY updated_at DESC, seq DESC'
    if (options.limit !== undefined) {
      sql += ' LIMIT ?'
      params.push(options.limit)
    }
    const rows = this.db.prepare(sql).all(...params) as unknown as MemoryRow[]
    return rows.map(toRecord)
  }

  async updateStatus(
    id: string,
    status: MemoryStatus,
    now: number
  ): Promise<MemoryRecord | null> {
    const result = this.db
      .prepare('UPDATE memory_records SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, now, id)
    if (Number(result.changes) === 0) return null
    return this.getById(id)
  }

  async deleteById(id: string, deletedAt: number): Promise<MemoryRecord | null> {
    return inTransaction(this.db, () => {
      const row = this.db
        .prepare(`SELECT ${COLUMNS} FROM memory_records WHERE id = ?`)
        .get(id) as unknown as MemoryRow | undefined
      if (!row) return null
      deleteSeq(this.db, this.hasFts, row.seq)
      insertTombstone(this.db, row.id, row.scope, row.scope_id, deletedAt)
      return toRecord(row)
    })
  }

  async searchLexical(
    query: string,
    filter: MemoryRecallFilter,
    limit: number
  ): Promise<MemoryLexicalHit[]> {
    if (limit <= 0) return []
    return this.hasFts
      ? searchFts(this.db, query, filter, limit)
      : searchLike(this.db, query, filter, limit)
  }

  async pruneExpired(now: number): Promise<number> {
    return inTransaction(this.db, () => {
      const rows = this.db
        .prepare(
          'SELECT seq, id, scope, scope_id FROM memory_records WHERE expires_at IS NOT NULL AND expires_at <= ? ORDER BY seq ASC'
        )
        .all(now) as unknown as Array<{
        seq: number
        id: string
        scope: string
        scope_id: string
      }>
      for (const row of rows) {
        deleteSeq(this.db, this.hasFts, row.seq)
        insertTombstone(this.db, row.id, row.scope, row.scope_id, now)
      }
      return rows.length
    })
  }

  async pruneTombstones(cutoff: number): Promise<number> {
    const result = this.db.prepare('DELETE FROM memory_tombstones WHERE deleted_at < ?').run(cutoff)
    return Number(result.changes)
  }
}
