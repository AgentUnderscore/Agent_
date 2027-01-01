import type { MemoryRecord, MemoryScope, MemoryStatus } from '../../shared/memory'
import { jsonbText } from './json-value'
import { toMemoryRecord, withFeedbackMetadata, type MemoryRecordRow } from './memory-record-rows'
import type {
  MemoryInsertOptions,
  MemoryLexicalBackend,
  MemoryLexicalHit,
  MemoryListOptions,
  MemoryRecallFilter,
  MemoryStore,
  MemoryStatusListOptions
} from './memory-store'

/** Filter for listing memory records with optional scope/status constraints. */
export interface MemoryListQuery {
  scope?: { scope: MemoryScope; scopeId: string }
  statuses?: MemoryStatus[]
}

/** Options for shared atomic memory status transitions. */
export interface MemoryStatusTransitionOptions {
  fromStatus?: MemoryStatus
  requireUnexpired?: boolean
}

/** When to use: both memory adapters bind the same ordered memory_records insert values. */
export function memoryInsertValues(record: MemoryRecord): Array<string | number | null> {
  return [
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
  ]
}

/**
 * When to use: both memory adapters must reject status transitions that do
 * not match the required source status or an unexpired record.
 */
export function memoryTransitionAllowed(
  row: MemoryRecordRow,
  now: number,
  options: MemoryStatusTransitionOptions
): boolean {
  if (options.fromStatus && row.status !== options.fromStatus) return false
  if (options.requireUnexpired && row.expires_at !== null && row.expires_at <= now) return false
  return true
}

/**
 * When to use: both review adapters need the next feedback metadata for an
 * active, unexpired record or null when feedback is not allowed.
 */
export function prepareFeedbackMetadata(
  row: MemoryRecordRow,
  helpful: boolean,
  now: number
): Record<string, unknown> | null {
  if (row.status !== 'active') return null
  if (row.expires_at !== null && row.expires_at <= now) return null
  return withFeedbackMetadata(toMemoryRecord(row).metadata, helpful, now)
}

/** Dialect operations supplied to the shared memory store base class. */
export interface MemoryStoreBackend {
  selectRow(id: string): Promise<MemoryRecordRow | null>
  listRecords(
    query: MemoryListQuery,
    options?: MemoryListOptions | MemoryStatusListOptions
  ): Promise<MemoryRecord[]>
  transitionStatus(id: string, status: MemoryStatus, now: number): Promise<MemoryRecord | null>
}

/**
 * When to use: SQLite and Postgres memory stores share read/list/status
 * behavior while each adapter supplies its own SQL for writes and recall.
 */
export abstract class MemoryStoreBase implements MemoryStore {
  abstract readonly lexicalBackend: MemoryLexicalBackend
  abstract insert(record: MemoryRecord, options?: MemoryInsertOptions): Promise<MemoryRecord>
  abstract deleteById(id: string, deletedAt: number): Promise<MemoryRecord | null>
  abstract searchLexical(
    query: string,
    filter: MemoryRecallFilter,
    limit: number
  ): Promise<MemoryLexicalHit[]>
  abstract pruneExpired(now: number): Promise<number>
  abstract pruneTombstones(cutoff: number): Promise<number>

  protected constructor(private readonly backend: MemoryStoreBackend) {}

  async getById(id: string): Promise<MemoryRecord | null> {
    const row = await this.backend.selectRow(id)
    return row ? toMemoryRecord(row) : null
  }

  async list(
    scope: MemoryScope,
    scopeId: string,
    options: MemoryListOptions = {}
  ): Promise<MemoryRecord[]> {
    return this.backend.listRecords(
      { scope: { scope, scopeId }, ...(options.statuses ? { statuses: options.statuses } : {}) },
      options
    )
  }

  async updateStatus(id: string, status: MemoryStatus, now: number): Promise<MemoryRecord | null> {
    return this.backend.transitionStatus(id, status, now)
  }
}
