import type { MemoryRecallFilter } from '../memory-store'

/** Qualified column list shared by SQLite memory queries and vector joins. */
export const MEMORY_RECORD_COLUMNS = `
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

/**
 * When to use: lexical and vector recall share the same allowed-scope,
 * status and expiry SQL predicate; returns the clause and bind parameters.
 */
export function memoryRecallWhere(filter: MemoryRecallFilter): {
  clause: string
  params: Array<string | number>
} {
  const scopeClause = filter.scopes.length
    ? filter.scopes
        .map(() => '(memory_records.scope = ? AND memory_records.scope_id = ?)')
        .join(' OR ')
    : '0'
  const statusClause = filter.includeProposed
    ? "memory_records.status IN ('active','proposed')"
    : "memory_records.status = 'active'"
  const params: Array<string | number> = filter.scopes.flatMap((ref) => [ref.scope, ref.scopeId])
  params.push(filter.now)
  return {
    clause: `((${scopeClause}) AND ${statusClause} AND (memory_records.expires_at IS NULL OR memory_records.expires_at > ?))`,
    params
  }
}
