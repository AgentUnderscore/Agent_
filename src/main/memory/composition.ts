import type { SettingsService } from '../settings'
import type { AppDatabase } from '../storage/database'
import type { SecretStore } from '../storage/secrets'
import { deleteEmbeddingJobsExcept, latestEmbeddingJobError, SqliteMemoryEmbeddingStore } from '../storage/sqlite/memory-embeddings'
import { SqliteMemoryStore } from '../storage/sqlite/memory'
import { SqliteMemoryVectorIndex } from '../storage/sqlite/memory-vector'
import { EmbeddingKeyResolver } from './embedding-key'
import { MemoryEmbeddingCoordinator } from './embedding-runtime'
import { MemoryService } from './service'
import { MemorySettingsService } from './settings-service'
import { MemoryEmbeddingWorker } from './worker'

/** Memory services assembled once per app composition. */
export interface MemoryStack {
  memory: MemoryService
  memorySettings: MemorySettingsService
  memoryWorker: MemoryEmbeddingWorker
}

/**
 * When to use: `createServices` needs the shared memory store, hybrid recall
 * coordinator, settings/consent service and background embedding worker wired
 * to the app database, settings and SecretStore.
 */
export function createMemoryStack(input: {
  settings: SettingsService
  secrets: SecretStore
  database: AppDatabase
  fetchImpl?: typeof fetch
}): MemoryStack {
  const db = input.database.db
  const vector = new SqliteMemoryVectorIndex(db)
  const embeddings = new SqliteMemoryEmbeddingStore(db)
  const store = new SqliteMemoryStore(db, vector)
  const keyResolver = new EmbeddingKeyResolver({ secrets: input.secrets })
  const runtime = new MemoryEmbeddingCoordinator({
    settings: input.settings,
    embeddings,
    vector,
    keyResolver,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {})
  })
  const memory = new MemoryService({ store, embeddings: runtime })
  const memoryWorker = new MemoryEmbeddingWorker({ store: embeddings, vector, runtime })
  const memorySettings = new MemorySettingsService({
    settings: input.settings,
    secrets: input.secrets,
    embeddings,
    vector,
    store,
    runtime,
    keyResolver,
    clearJobsExcept: async (fingerprint) => {
      deleteEmbeddingJobsExcept(db, fingerprint)
    },
    latestError: async (fingerprint) => latestEmbeddingJobError(db, fingerprint)
  })
  return { memory, memorySettings, memoryWorker }
}
