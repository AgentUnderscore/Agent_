import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MemoryScope, MemoryStatus } from '../../../shared/memory'
import type { MemoryListOptions, MemoryStatusListOptions } from '../memory-store'
import { MEMORY_RECORD_COLUMNS, toMemoryRecord, type MemoryRecordRow } from './memory-rows'
import { inTransaction } from './sql'

/**
 * When to use: store operations need one raw memory row by public id before
 * mutating or deleting it, without duplicating the select shape.
 */
export function selectMemoryRow(db: DatabaseSync, id: string): MemoryRecordRow | undefined {
  return db
    .prepare(`SELECT ${MEMORY_RECORD_COLUMNS} FROM memory_records WHERE id = ?`)
    .get(id) as unknown as MemoryRecordRow | undefined
}

/** Filter for listing memory records with optional scope/status constraints. */
export interface MemoryListQuery {
  scope?: { scope: MemoryScope; scopeId: string }
  statuses?: MemoryStatus[]
}

/**
 * When to use: memory stores need the shared non-expired, newest-first list
 * query for one scoped list or cross-scope status listing.
 */
export function listMemoryRecords(
  db: DatabaseSync,
  query: MemoryListQuery,
  options: MemoryListOptions | MemoryStatusListOptions = {}
): MemoryRecord[] {
  const params: Array<string | number> = []
  const clauses: string[] = []
  if (query.scope) {
    clauses.push('scope = ? AND scope_id = ?')
    params.push(query.scope.scope, query.scope.scopeId)
  }
  if (query.statuses?.length) {
    clauses.push(`status IN (${query.statuses.map(() => '?').join(',')})`)
    params.push(...query.statuses)
  }
  let sql = `SELECT ${MEMORY_RECORD_COLUMNS} FROM memory_records`
  if (clauses.length > 0) sql += ` WHERE ${clauses.join(' AND ')}`
  if (!options.includeExpired) {
    sql += `${clauses.length > 0 ? ' AND' : ' WHERE'} (expires_at IS NULL OR expires_at > ?)`
    params.push(options.now ?? Date.now())
  }
  sql += ' ORDER BY updated_at DESC, seq DESC'
  if (options.limit !== undefined) {
    sql += ' LIMIT ?'
    params.push(options.limit)
  }
  const rows = db.prepare(sql).all(...params) as unknown as MemoryRecordRow[]
  return rows.map(toMemoryRecord)
}

/** Options for shared atomic memory status transitions. */
export interface MemoryStatusTransitionOptions {
  /** Only transition when the current status matches. */
  fromStatus?: MemoryStatus
  /** Reject records whose expiry is at or before the transition time. */
  requireUnexpired?: boolean
}

/**
 * When to use: status updates and candidate review need one atomic transition
 * that optionally checks current status/expiry and applies `supersedes` archives.
 */
export function transitionMemoryStatus(
  db: DatabaseSync,
  id: string,
  status: MemoryStatus,
  now: number,
  options: MemoryStatusTransitionOptions = {}
): MemoryRecord | null {
  return inTransaction(db, () => {
    const row = selectMemoryRow(db, id)
    if (!row) return null
    if (options.fromStatus && row.status !== options.fromStatus) return null
    if (options.requireUnexpired && row.expires_at !== null && row.expires_at <= now) return null
    if (options.fromStatus) {
      db.prepare(
        'UPDATE memory_records SET status = ?, updated_at = ? WHERE id = ? AND status = ?'
      ).run(status, now, id, options.fromStatus)
    } else {
      db.prepare('UPDATE memory_records SET status = ?, updated_at = ? WHERE id = ?').run(
        status,
        now,
        id
      )
    }
    if (status === 'active' && row.supersedes) {
      db.prepare(
        `UPDATE memory_records SET status = 'archived', updated_at = ?
         WHERE id = ? AND scope = ? AND scope_id = ? AND status != 'archived'`
      ).run(now, row.supersedes, row.scope, row.scope_id)
    }
    const updated = selectMemoryRow(db, id)
    return updated ? toMemoryRecord(updated) : null
  })
}
