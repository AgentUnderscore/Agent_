import type { MemoryEmbeddingStore } from '../storage/memory-embedding-store'
import type { SqliteMemoryVectorIndex } from '../storage/sqlite/memory-vector'
import type { MemoryEmbeddingCoordinator } from './embedding-runtime'

/** Outcome of one worker pass; `skipped` leaves queued jobs untouched. */
export interface MemoryWorkerRunResult {
  processed: number
  failed: number
  skipped?: 'disabled' | 'no-provider'
}

/** Inputs for the background embedding outbox worker. */
export interface MemoryEmbeddingWorkerDeps {
  store: MemoryEmbeddingStore
  vector: SqliteMemoryVectorIndex
  runtime: MemoryEmbeddingCoordinator
  now?: () => number
  intervalMs?: number
  retryBaseMs?: number
  retryCapMs?: number
  log?: (message: string) => void
}

function float32Bytes(values: number[]): Uint8Array {
  const floats = new Float32Array(values)
  return new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * When to use: main starts this single background worker after startup secrets
 * settle; it drains `memory_embedding_jobs` with retry/backoff and swaps the
 * active vector index when a rebuild completes. A disabled provider or missing
 * credential leaves jobs untouched for a later pass.
 */
export class MemoryEmbeddingWorker {
  private timer: ReturnType<typeof setInterval> | null = null
  private inFlight: Promise<void> | null = null
  private readonly now: () => number
  private readonly log: (message: string) => void

  constructor(private readonly deps: MemoryEmbeddingWorkerDeps) {
    this.now = deps.now ?? Date.now
    this.log = deps.log ?? ((message: string) => console.warn(message))
  }

  /** Process one batch of due jobs; deterministic entry point for tests. */
  async runOnce(now: number = this.now()): Promise<MemoryWorkerRunResult> {
    const { settings, fingerprint } = await this.deps.runtime.current()
    if (!settings.embeddingsEnabled) return { processed: 0, failed: 0, skipped: 'disabled' }
    const { provider } = await this.deps.runtime.providerFor(settings)
    if (!provider) return { processed: 0, failed: 0, skipped: 'no-provider' }
    const due = await this.deps.store.dueJobs(
      fingerprint,
      now,
      Math.max(1, Math.min(256, settings.batchSize))
    )
    if (due.length === 0) {
      await this.swapIfComplete(fingerprint, now)
      return { processed: 0, failed: 0 }
    }
    let vectors: number[][]
    try {
      vectors = await provider.embed(due.map((job) => job.text))
      if (vectors.length !== due.length) {
        throw new Error(
          `Embedding response returned ${vectors.length} vectors for ${due.length} inputs`
        )
      }
    } catch (error) {
      const message = messageOf(error)
      for (const job of due) {
        const attempts = job.attempts + 1
        const base = this.deps.retryBaseMs ?? 5_000
        const cap = this.deps.retryCapMs ?? 60 * 60 * 1000
        const delay = Math.min(cap, base * 2 ** Math.min(attempts - 1, 12))
        await this.deps.store.failJob({
          seq: job.seq,
          fingerprint,
          attempts,
          nextAttemptAt: now + delay,
          error: message,
          updatedAt: now
        })
      }
      return { processed: 0, failed: due.length }
    }
    const fresh = await this.deps.runtime.current()
    if (fresh.fingerprint !== fingerprint || !fresh.settings.embeddingsEnabled) {
      return { processed: 0, failed: 0 }
    }
    const { meta } = await this.deps.store.snapshot()
    const activeMatches = meta?.fingerprint === fingerprint
    for (let index = 0; index < due.length; index += 1) {
      const vector = float32Bytes(vectors[index])
      await this.deps.store.saveEmbedding({
        seq: due[index].seq,
        fingerprint,
        model: fresh.settings.model,
        dim: fresh.settings.dimensions,
        vector,
        updatedAt: now
      })
      if (activeMatches) this.deps.vector.upsert(due[index].seq, vector)
    }
    await this.swapIfComplete(fingerprint, now)
    return { processed: due.length, failed: 0 }
  }

  /** Start the unref'd polling timer; safe to call once after app ready. */
  start(): void {
    if (this.timer) return
    const interval = this.deps.intervalMs ?? 5_000
    this.timer = setInterval(() => this.schedule(), interval)
    this.timer.unref?.()
    this.schedule()
  }

  /** Stop polling and wait for an in-flight pass so the database can close safely. */
  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    await this.inFlight
  }

  private schedule(): void {
    if (this.inFlight) return
    this.inFlight = this.tick().finally(() => {
      this.inFlight = null
    })
  }

  private async tick(): Promise<void> {
    try {
      await this.runOnce()
    } catch (error) {
      this.log(`[memory] embedding worker failed: ${messageOf(error)}`)
    }
  }

  private async swapIfComplete(fingerprint: string, now: number): Promise<void> {
    const current = await this.deps.runtime.current()
    if (current.fingerprint !== fingerprint || !current.settings.embeddingsEnabled) return
    const pending = await this.deps.store.jobsSummary(fingerprint)
    if (pending.pending > 0) return
    const snapshot = await this.deps.store.snapshot()
    if (snapshot.meta?.fingerprint === fingerprint) return
    if (snapshot.records === 0) return
    const embeddings = await this.deps.store.embeddingsFor(fingerprint)
    if (embeddings.length === 0) return
    const nextMeta = {
      fingerprint,
      endpoint: current.settings.endpoint,
      model: current.settings.model,
      dim: current.settings.dimensions,
      updatedAt: now
    }
    this.deps.vector.rebuild(nextMeta, embeddings)
    await this.deps.store.activateIndex(nextMeta)
  }
}
