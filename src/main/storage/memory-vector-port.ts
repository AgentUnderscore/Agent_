import type { MemoryRecord } from '../../shared/memory'
import type { MemoryRecallFilter } from './memory-store'
import type { EmbeddingMeta, StoredEmbedding } from './memory-embedding-store'

/** Vector KNN recall implementation selected at runtime. */
export type MemoryVectorBackend = 'sqlite-vec' | 'cosine' | 'pgvector'

/** One vector search result ordered best-first by the index. */
export interface MemoryVectorHit {
  record: MemoryRecord
  score: number
}

/** Inputs for one scope-filtered vector search. */
export interface MemoryVectorSearchInput {
  query: Float32Array
  filter: MemoryRecallFilter
  limit: number
  fingerprint: string
}

/**
 * When to use: hybrid memory recall needs a vector index port so the desktop
 * SQLite index and the headless pgvector index can both serve the coordinator
 * and embedding worker without exposing driver details.
 */
export interface MemoryVectorIndex {
  readonly backend: MemoryVectorBackend
  remove(seq: number): Promise<void> | void
  upsert(seq: number, vector: Uint8Array): Promise<void> | void
  rebuild(meta: Pick<EmbeddingMeta, 'dim'>, embeddings: StoredEmbedding[]): Promise<void> | void
  reconcile(meta: EmbeddingMeta | null, embeddings: StoredEmbedding[]): Promise<void> | void
  search(input: MemoryVectorSearchInput): Promise<MemoryVectorHit[]>
}
