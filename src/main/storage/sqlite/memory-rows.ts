import type {
  MemoryKind,
  MemoryPrincipalKind,
  MemoryRecord,
  MemoryScope,
  MemorySource,
  MemoryStatus
} from '../../../shared/memory'
import type { MemoryRecallFilter } from '../memory-store'
import { parseJsonText } from './jsonb'

/** Raw SQLite row shape for one memory_records row with decoded JSON text. */
export interface MemoryRecordRow {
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

/** Qualified column list shared by memory queries and vector joins. */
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

/** Map one selected memory row to the shared record shape. */
export function toMemoryRecord(row: MemoryRecordRow): MemoryRecord {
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
