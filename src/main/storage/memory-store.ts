import type { MemoryRecord, MemoryScope, MemoryScopeRef, MemoryStatus } from '../../shared/memory'

/** Which lexical recall implementation the active memory store uses. */
export type MemoryLexicalBackend = 'fts5' | 'like' | 'tsvector'

/** Allowed scopes/status window for one recall query. */
export interface MemoryRecallFilter {
  scopes: MemoryScopeRef[]
  includeProposed: boolean
  now: number
}

/** One lexical candidate with its raw relevance rank (higher is better). */
export interface MemoryLexicalHit {
  record: MemoryRecord
  rank: number
}

/** Options applied when inserting a record beside its FTS row. */
export interface MemoryInsertOptions {
  /** Embedding fingerprint to queue a background embedding job for. */
  queueFingerprint?: string
}

/** Removes one record from an optional vector index inside a delete transaction. */
export interface MemoryVectorRemover {
  remove(seq: number): void
}

/** Options for listing records in one exact scope. */
export interface MemoryListOptions {
  statuses?: MemoryStatus[]
  includeExpired?: boolean
  now?: number
  limit?: number
}

/** Options for listing records across scopes by lifecycle status. */
export interface MemoryStatusListOptions {
  includeExpired?: boolean
  now?: number
  limit?: number
}

/**
 * When to use: the memory service needs durable scoped records, tombstoned
 * deletion and lexical recall without knowing SQLite/FTS details; Postgres and
 * test doubles implement the same async port.
 */
export interface MemoryStore {
  readonly lexicalBackend: MemoryLexicalBackend
  insert(record: MemoryRecord, options?: MemoryInsertOptions): Promise<MemoryRecord>
  getById(id: string): Promise<MemoryRecord | null>
  list(scope: MemoryScope, scopeId: string, options?: MemoryListOptions): Promise<MemoryRecord[]>
  updateStatus(id: string, status: MemoryStatus, now: number): Promise<MemoryRecord | null>
  deleteById(id: string, deletedAt: number): Promise<MemoryRecord | null>
  searchLexical(
    query: string,
    filter: MemoryRecallFilter,
    limit: number
  ): Promise<MemoryLexicalHit[]>
  pruneExpired(now: number): Promise<number>
  pruneTombstones(cutoff: number): Promise<number>
}

/**
 * When to use: candidate review needs cross-scope status listings and metadata
 * updates (usage feedback) without growing the core scoped memory port.
 */
export interface MemoryReviewStore {
  listByStatus(status: MemoryStatus, options?: MemoryStatusListOptions): Promise<MemoryRecord[]>
  /**
   * When to use: candidate review must only promote/archive a record that is
   * still proposed, applying any supersedes archive in the same transaction.
   */
  transitionProposed(
    id: string,
    status: 'active' | 'archived',
    now: number
  ): Promise<MemoryRecord | null>
  /**
   * When to use: feedback signals must increment metadata counters atomically
   * on an active, non-expired record; returns null when it is unavailable.
   */
  recordFeedback(id: string, helpful: boolean, now: number): Promise<MemoryRecord | null>
}
