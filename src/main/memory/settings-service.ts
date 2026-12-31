import {
  memorySettingsSaveSchema,
  resolveMemorySettings,
  type MemoryRecallStatus,
  type MemorySettingsSaveResult,
  type MemorySettingsState
} from '../../shared/memory-settings'
import type { SettingsService } from '../settings'
import type { SecretStore } from '../storage/secrets'
import type { MemoryEmbeddingStore } from '../storage/memory-embedding-store'
import type { MemoryStore } from '../storage/memory-store'
import type { SqliteMemoryVectorIndex } from '../storage/sqlite/memory-vector'
import { EMBEDDING_SECRET_KEY, type EmbeddingKeyResolver } from './embedding-key'
import type { MemoryEmbeddingCoordinator } from './embedding-runtime'
import { embeddingFingerprint } from './embedding-provider'

/** Inputs for the memory settings/status service and rebuild consent flow. */
export interface MemorySettingsServiceDeps {
  settings: Pick<SettingsService, 'read' | 'setPreference'>
  secrets: Pick<SecretStore, 'get' | 'set' | 'delete'>
  embeddings: MemoryEmbeddingStore
  vector: SqliteMemoryVectorIndex
  store: Pick<MemoryStore, 'lexicalBackend'>
  runtime: MemoryEmbeddingCoordinator
  keyResolver: EmbeddingKeyResolver
  now?: () => number
  /** Drop queued jobs for other fingerprints after a provider change. */
  clearJobsExcept?: (fingerprint: string) => Promise<void>
  /** Latest failed job message for degraded status. */
  latestError?: (fingerprint: string) => Promise<string | null>
}

/**
 * When to use: the Settings page and IPC call this for memory embedding
 * status and saves; changing endpoint/model/dimension with existing embeddings
 * requires explicit consent and queues a background rebuild that keeps the
 * old index until the new one completes.
 */
export class MemorySettingsService {
  private readonly now: () => number

  constructor(private readonly deps: MemorySettingsServiceDeps) {
    this.now = deps.now ?? Date.now
  }

  /** Rebuild the active vec0 table from stored embeddings after a restart. */
  async reconcile(): Promise<void> {
    if (this.deps.vector.backend !== 'sqlite-vec') return
    const { meta } = await this.deps.embeddings.snapshot()
    if (!meta) {
      this.deps.vector.reconcile(null, [])
      return
    }
    this.deps.vector.reconcile(meta, await this.deps.embeddings.embeddingsFor(meta.fingerprint))
  }

  /** Current read model: provider config, key source, active index and jobs. */
  async getSettings(): Promise<MemorySettingsState> {
    const raw = await this.deps.settings.read()
    const settings = resolveMemorySettings(raw.memory)
    const identity = {
      endpoint: settings.endpoint,
      model: settings.model,
      dimensions: settings.dimensions
    }
    const fingerprint = embeddingFingerprint(identity)
    const key = await this.deps.keyResolver.resolve()
    const {
      meta,
      records: recordCount,
      embeddings: embeddingCount
    } = await this.deps.embeddings.snapshot()
    const jobs = await this.deps.embeddings.jobsSummary()
    const rebuildPending = meta !== null && meta.fingerprint !== fingerprint
    const apiKeyConfigured = key.key !== null
    let status: MemoryRecallStatus = 'ready'
    let degradedReason: string | null = null
    if (!settings.embeddingsEnabled) {
      status = 'disabled'
    } else if (!apiKeyConfigured) {
      status = 'degraded'
      degradedReason =
        'No embedding credential is configured. Semantic recall is using lexical search only.'
    } else if (jobs.failing > 0) {
      status = 'degraded'
      degradedReason =
        (await this.deps.latestError?.(fingerprint)) ??
        'Embedding jobs are failing and will retry automatically.'
    } else if (rebuildPending) {
      status = 'rebuilding'
    }
    return {
      settings,
      apiKeyConfigured,
      keySource: key.source,
      fingerprint,
      activeIndex: meta,
      rebuildPending,
      recordCount,
      embeddingCount,
      jobs,
      lexicalBackend: this.deps.store.lexicalBackend,
      vectorBackend: this.deps.vector.backend,
      status,
      degradedReason
    }
  }

  /**
   * Save provider settings and/or a write-only API key. A vector-space change
   * with existing embeddings returns a consent prompt unless `confirmRebuild`
   * is set; Cancel writes nothing. Key-only changes never require consent.
   */
  async saveSettings(input: unknown): Promise<MemorySettingsSaveResult> {
    const parsed = memorySettingsSaveSchema.parse(input)
    const raw = await this.deps.settings.read()
    const current = resolveMemorySettings(raw.memory)
    const proposed = parsed.settings ?? current
    const oldFingerprint = embeddingFingerprint({
      endpoint: current.endpoint,
      model: current.model,
      dimensions: current.dimensions
    })
    const newFingerprint = embeddingFingerprint({
      endpoint: proposed.endpoint,
      model: proposed.model,
      dimensions: proposed.dimensions
    })
    const fingerprintChanged = oldFingerprint !== newFingerprint
    const initial = await this.deps.embeddings.snapshot()
    if (fingerprintChanged && initial.embeddings > 0 && !parsed.confirmRebuild) {
      return {
        saved: false,
        consentRequired: true,
        rebuildCount: initial.records,
        oldFingerprint,
        newFingerprint
      }
    }
    if (parsed.settings !== undefined) {
      await this.deps.settings.setPreference({ memory: proposed })
    }
    if (parsed.clearApiKey) {
      await this.deps.secrets.delete(EMBEDDING_SECRET_KEY)
    } else if (parsed.apiKey) {
      await this.deps.secrets.set(EMBEDDING_SECRET_KEY, parsed.apiKey)
    }
    if (parsed.clearApiKey || parsed.apiKey) this.deps.keyResolver.invalidate()
    if (fingerprintChanged) {
      await this.deps.clearJobsExcept?.(newFingerprint)
      const { meta: active } = await this.deps.embeddings.snapshot()
      if (active?.fingerprint !== newFingerprint) {
        await this.deps.embeddings.enqueueAll(newFingerprint, this.now())
      }
    }
    return { saved: true, state: await this.getSettings() }
  }
}
