import type { MemoryRecord } from '../../shared/memory'
import {
  resolveMemorySettings,
  type EmbeddingKeySource,
  type MemorySettings
} from '../../shared/memory-settings'
import type { SettingsService } from '../settings'
import type { MemoryEmbeddingStore } from '../storage/memory-embedding-store'
import type { MemoryRecallFilter } from '../storage/memory-store'
import type { SqliteMemoryVectorIndex } from '../storage/sqlite/memory-vector'
import type { EmbeddingKeyResolver } from './embedding-key'
import { embeddingFingerprint, OpenAiEmbeddingProvider } from './embedding-provider'

/** Narrow surface MemoryService uses for queueing and vector recall. */
export interface MemoryEmbeddingRuntime {
  queueFingerprint(): Promise<string>
  vectorRecall(input: {
    query: string
    filter: MemoryRecallFilter
    limit: number
  }): Promise<MemoryRecord[] | null>
}

/** Resolved provider and credential status for one settings snapshot. */
export interface ProviderResolution {
  provider: OpenAiEmbeddingProvider | null
  keySource: EmbeddingKeySource
  reason: string | null
}

/** Inputs for the runtime that resolves settings/keys and embeds recall queries. */
export interface MemoryEmbeddingCoordinatorDeps {
  settings: Pick<SettingsService, 'read'>
  embeddings: MemoryEmbeddingStore
  vector: SqliteMemoryVectorIndex
  keyResolver: EmbeddingKeyResolver
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/**
 * When to use: MemoryService writes and recall need the configured embedding
 * fingerprint and optional query embeddings; this coordinator owns settings
 * reads, key resolution and graceful degradation to lexical-only recall.
 */
export class MemoryEmbeddingCoordinator implements MemoryEmbeddingRuntime {
  constructor(private readonly deps: MemoryEmbeddingCoordinatorDeps) {}

  /** Current memory settings and vector-space fingerprint from settings.json. */
  async current(): Promise<{ settings: MemorySettings; fingerprint: string }> {
    const raw = await this.deps.settings.read()
    const settings = resolveMemorySettings(raw.memory)
    return {
      settings,
      fingerprint: embeddingFingerprint({
        endpoint: settings.endpoint,
        model: settings.model,
        dimensions: settings.dimensions
      })
    }
  }

  /** Resolve a provider when embeddings are enabled and a credential exists. */
  async providerFor(settings: MemorySettings): Promise<ProviderResolution> {
    const key = await this.deps.keyResolver.resolve()
    if (!key.key) {
      return {
        provider: null,
        keySource: key.source,
        reason:
          'No embedding credential is configured. Add an API key, set OPENCODE_API_KEY, or sign in with OpenCode.'
      }
    }
    return {
      provider: new OpenAiEmbeddingProvider({
        endpoint: settings.endpoint,
        model: settings.model,
        dimensions: settings.dimensions,
        apiKey: key.key,
        batchSize: settings.batchSize,
        ...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}),
        ...(this.deps.timeoutMs ? { timeoutMs: this.deps.timeoutMs } : {})
      }),
      keySource: key.source,
      reason: null
    }
  }

  async queueFingerprint(): Promise<string> {
    return (await this.current()).fingerprint
  }

  /**
   * Embed the recall query and search the active vector index only when the
   * configured provider matches the active index fingerprint; returns null on
   * any degradation so callers fall back to lexical recall.
   */
  async vectorRecall(input: {
    query: string
    filter: MemoryRecallFilter
    limit: number
  }): Promise<MemoryRecord[] | null> {
    const { settings, fingerprint } = await this.current()
    if (!settings.embeddingsEnabled) return null
    const { provider } = await this.providerFor(settings)
    if (!provider) return null
    const { meta } = await this.deps.embeddings.snapshot()
    if (!meta || meta.fingerprint !== fingerprint) return null
    try {
      const [vector] = await provider.embed([input.query])
      if (!vector || vector.length !== meta.dim) return null
      const hits = await this.deps.vector.search({
        query: new Float32Array(vector),
        filter: input.filter,
        limit: input.limit,
        fingerprint: meta.fingerprint
      })
      return hits.map((hit) => hit.record)
    } catch {
      return null
    }
  }
}
