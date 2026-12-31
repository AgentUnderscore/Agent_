/** Active embedding index metadata recorded beside the vector rows. */
export interface EmbeddingMeta {
  fingerprint: string
  endpoint: string
  model: string
  dim: number
  updatedAt: number
}

/** One due embedding job joined with its canonical record text. */
export interface EmbeddingJob {
  seq: number
  fingerprint: string
  attempts: number
  text: string
}

/** One stored embedding vector row. */
export interface StoredEmbedding {
  seq: number
  vector: Uint8Array
}

/** Job counts for status; optionally scoped to one target fingerprint. */
export interface EmbeddingJobSummary {
  pending: number
  failing: number
}

/** One embedded snapshot: active index metadata and record/embedding counts. */
export interface EmbeddingSnapshot {
  meta: EmbeddingMeta | null
  records: number
  embeddings: number
}

/**
 * When to use: the embedding coordinator/worker needs durable outbox jobs,
 * embedding vectors and active index metadata without knowing SQLite details.
 */
export interface MemoryEmbeddingStore {
  snapshot(): Promise<EmbeddingSnapshot>
  activateIndex(meta: EmbeddingMeta): Promise<void>
  jobsSummary(fingerprint?: string): Promise<EmbeddingJobSummary>
  dueJobs(fingerprint: string, now: number, limit: number): Promise<EmbeddingJob[]>
  enqueueAll(fingerprint: string, at: number): Promise<number>
  saveEmbedding(input: {
    seq: number
    fingerprint: string
    model: string
    dim: number
    vector: Uint8Array
    updatedAt: number
  }): Promise<void>
  failJob(input: {
    seq: number
    fingerprint: string
    attempts: number
    nextAttemptAt: number
    error: string
    updatedAt: number
  }): Promise<void>
  embeddingsFor(fingerprint: string): Promise<StoredEmbedding[]>
}
