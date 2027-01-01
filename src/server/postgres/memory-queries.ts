import type { MemoryRecord, MemoryStatus } from '../../shared/memory'
import type {
  MemoryListOptions,
  MemoryRecallFilter,
  MemoryStatusListOptions
} from '../../main/storage/memory-store'
import {
  memoryTransitionAllowed,
  type MemoryListQuery,
  type MemoryStatusTransitionOptions
} from '../../main/storage/memory-store-base'
import { toMemoryRecord, type MemoryRecordRow } from '../../main/storage/memory-record-rows'
import type { PgQueryable, PostgresTransactor } from './database'

/** Qualified Postgres column list with JSON documents selected as text. */
export const PG_MEMORY_RECORD_COLUMNS = `
  memory_records.seq AS seq, memory_records.id AS id, memory_records.scope AS scope,
  memory_records.scope_id AS scope_id, memory_records.kind AS kind,
  memory_records.text AS text, memory_records.author_kind AS author_kind,
  memory_records.author_id AS author_id, memory_records.status AS status,
  memory_records.confidence AS confidence, memory_records.content_hash AS content_hash,
  memory_records.supersedes AS supersedes, memory_records.created_at AS created_at,
  memory_records.updated_at AS updated_at, memory_records.expires_at AS expires_at,
  memory_records.source_json::text AS source_json,
  memory_records.metadata_json::text AS metadata_json
`

/**
 * When to use: Postgres lexical and vector recall share the allowed-scope,
 * status and expiry predicate with numbered bind parameters.
 */
export function memoryRecallWherePg(
  filter: MemoryRecallFilter,
  startIndex = 1
): { clause: string; params: Array<string | number> } {
  let next = startIndex
  const params: Array<string | number> = []
  const scopeClause = filter.scopes.length
    ? filter.scopes
        .map((ref) => {
          const scopeParam = `$${next++}`
          const idParam = `$${next++}`
          params.push(ref.scope, ref.scopeId)
          return `(memory_records.scope = ${scopeParam} AND memory_records.scope_id = ${idParam})`
        })
        .join(' OR ')
    : 'FALSE'
  const statusClause = filter.includeProposed
    ? "memory_records.status IN ('active','proposed')"
    : "memory_records.status = 'active'"
  const nowParam = `$${next++}`
  params.push(filter.now)
  return {
    clause: `((${scopeClause}) AND ${statusClause} AND (memory_records.expires_at IS NULL OR memory_records.expires_at > ${nowParam}))`,
    params
  }
}

/**
 * When to use: Postgres memory store operations need one raw row by public id;
 * transactions that read-modify-write pass `forUpdate` to lock the row.
 */
export async function selectMemoryRow(
  db: PgQueryable,
  id: string,
  options: { forUpdate?: boolean } = {}
): Promise<MemoryRecordRow | null> {
  const { rows } = await db.query<MemoryRecordRow>(
    `SELECT ${PG_MEMORY_RECORD_COLUMNS} FROM memory_records WHERE id = $1${
      options.forUpdate ? ' FOR UPDATE' : ''
    }`,
    [id]
  )
  return rows[0] ?? null
}

/**
 * When to use: Postgres memory stores need the shared non-expired, newest-first
 * list query for one scoped list or cross-scope status listing.
 */
export async function listMemoryRecords(
  db: PgQueryable,
  query: MemoryListQuery,
  options: MemoryListOptions | MemoryStatusListOptions = {}
): Promise<MemoryRecord[]> {
  const params: Array<string | number> = []
  const clauses: string[] = []
  if (query.scope) {
    params.push(query.scope.scope, query.scope.scopeId)
    clauses.push(`scope = $${params.length - 1} AND scope_id = $${params.length}`)
  }
  if (query.statuses?.length) {
    const placeholders = query.statuses.map((status) => {
      params.push(status)
      return `$${params.length}`
    })
    clauses.push(`status IN (${placeholders.join(',')})`)
  }
  let sql = `SELECT ${PG_MEMORY_RECORD_COLUMNS} FROM memory_records`
  if (clauses.length > 0) sql += ` WHERE ${clauses.join(' AND ')}`
  if (!options.includeExpired) {
    params.push(options.now ?? Date.now())
    sql += `${clauses.length > 0 ? ' AND' : ' WHERE'} (expires_at IS NULL OR expires_at > $${params.length})`
  }
  sql += ' ORDER BY updated_at DESC, seq DESC'
  if (options.limit !== undefined) {
    params.push(options.limit)
    sql += ` LIMIT $${params.length}`
  }
  const { rows } = await db.query<MemoryRecordRow>(sql, params)
  return rows.map(toMemoryRecord)
}

/**
 * When to use: Postgres status updates and candidate review need one atomic
 * transition that optionally checks current status/expiry and archives
 * superseded records.
 */
export async function transitionMemoryStatus(
  db: PostgresTransactor,
  id: string,
  status: MemoryStatus,
  now: number,
  options: MemoryStatusTransitionOptions = {}
): Promise<MemoryRecord | null> {
  return db.transaction(async (tx) => {
    const row = await selectMemoryRow(tx, id, { forUpdate: true })
    if (!row) return null
    if (!memoryTransitionAllowed(row, now, options)) return null
    const update = options.fromStatus
      ? await tx.query(
          'UPDATE memory_records SET status = $1, updated_at = $2 WHERE id = $3 AND status = $4',
          [status, now, id, options.fromStatus]
        )
      : await tx.query('UPDATE memory_records SET status = $1, updated_at = $2 WHERE id = $3', [
          status,
          now,
          id
        ])
    if ((update.rowCount ?? 0) === 0) return null
    if (status === 'active' && row.supersedes) {
      await tx.query(
        `UPDATE memory_records SET status = 'archived', updated_at = $1
         WHERE id = $2 AND scope = $3 AND scope_id = $4 AND status != 'archived'`,
        [now, row.supersedes, row.scope, row.scope_id]
      )
    }
    const updated = await selectMemoryRow(tx, id)
    return updated ? toMemoryRecord(updated) : null
  })
}
