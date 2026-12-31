import { z } from 'zod'

/** Defaults mirror the repo's anti-slop embedding setup (OpenCode Go Qwen 8B). */
export const EMBEDDING_DEFAULTS = {
  endpoint: 'https://opencode.ai/inference/go/openai/v1/embeddings',
  model: 'qwen3-embedding-8b',
  dimensions: 1024,
  batchSize: 64,
  embeddingsEnabled: true
} as const

/** Non-secret embedding provider settings persisted in `settings.json`. */
export interface MemorySettings {
  endpoint: string
  model: string
  dimensions: number
  batchSize: number
  embeddingsEnabled: boolean
}

const storedMemorySettingsSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .min(1)
    .max(2_048)
    .default(EMBEDDING_DEFAULTS.endpoint),
  model: z.string().trim().min(1).max(256).default(EMBEDDING_DEFAULTS.model),
  dimensions: z.number().int().min(1).max(8_192).default(EMBEDDING_DEFAULTS.dimensions),
  batchSize: z.number().int().min(1).max(256).default(EMBEDDING_DEFAULTS.batchSize),
  embeddingsEnabled: z.boolean().default(EMBEDDING_DEFAULTS.embeddingsEnabled)
})

/** Validation for a complete embedding provider settings object. */
export const memorySettingsSchema = z.object({
  endpoint: z.string().trim().min(1).max(2_048),
  model: z.string().trim().min(1).max(256),
  dimensions: z.number().int().min(1).max(8_192),
  batchSize: z.number().int().min(1).max(256),
  embeddingsEnabled: z.boolean()
})

/** Fresh default memory embedding settings. */
export function defaultMemorySettings(): MemorySettings {
  return { ...EMBEDDING_DEFAULTS }
}

/**
 * When to use: SettingsService reads the stored memory block; malformed or
 * missing fields fall back to the documented defaults without dropping other
 * preferences.
 */
export function resolveMemorySettings(raw: unknown): MemorySettings {
  if (raw === undefined || raw === null) return defaultMemorySettings()
  const parsed = storedMemorySettingsSchema.safeParse(raw)
  return parsed.success ? parsed.data : defaultMemorySettings()
}

/** Where the active embedding credential came from (never its value). */
export type EmbeddingKeySource = 'stored' | 'env' | 'opencode-session' | 'none'

/** Active vector index metadata stored beside embeddings. */
export interface EmbeddingIndexState {
  fingerprint: string
  endpoint: string
  model: string
  dim: number
  updatedAt: number
}

/** Semantic recall status shown in Settings. */
export type MemoryRecallStatus = 'ready' | 'degraded' | 'rebuilding' | 'disabled'

/** Allowlisted degraded-recall reason codes returned over IPC; raw provider errors never leave main. */
export type MemoryDegradedReason = 'no-credential' | 'jobs-failing'

/** Read model for the memory settings page and IPC. */
export interface MemorySettingsState {
  settings: MemorySettings
  apiKeyConfigured: boolean
  keySource: EmbeddingKeySource
  fingerprint: string
  activeIndex: EmbeddingIndexState | null
  rebuildPending: boolean
  recordCount: number
  embeddingCount: number
  jobs: { pending: number; failing: number }
  lexicalBackend: 'fts5' | 'like'
  vectorBackend: 'sqlite-vec' | 'cosine'
  status: MemoryRecallStatus
  degradedReason: MemoryDegradedReason | null
}

/** IPC input to save memory provider settings and/or a write-only API key. */
export interface MemorySettingsSaveInput {
  settings?: MemorySettings
  apiKey?: string
  clearApiKey?: boolean
  confirmRebuild?: boolean
}

/** Validation for saving memory provider settings; the key is write-only. */
export const memorySettingsSaveSchema = z
  .object({
    settings: memorySettingsSchema.optional(),
    apiKey: z.string().trim().min(1).max(512).optional(),
    clearApiKey: z.boolean().optional(),
    confirmRebuild: z.boolean().optional()
  })
  .superRefine((input, context) => {
    if (input.apiKey && input.clearApiKey) {
      context.addIssue({
        code: 'custom',
        path: ['clearApiKey'],
        message: 'An API key and clearApiKey cannot be used together'
      })
    }
  })

/** Result of saving provider settings: saved state or a rebuild consent prompt. */
export type MemorySettingsSaveResult =
  | { saved: true; state: MemorySettingsState }
  | {
      saved: false
      consentRequired: true
      rebuildCount: number
      oldFingerprint: string
      newFingerprint: string
    }
