import { label } from '../../../../shared/labels'
import type { MemorySettings, MemorySettingsSaveInput } from '../../../../shared/memory-settings'

const ENDPOINT_MAX = 2_048
const MODEL_MAX = 256
const DIMENSIONS_MIN = 1
const DIMENSIONS_MAX = 8_192
const BATCH_MIN = 1
const BATCH_MAX = 256
const API_KEY_MAX = 512
const SHORT_FINGERPRINT_LENGTH = 12

/** One editable memory settings field, used for touch and error tracking. */
export type MemoryField = 'endpoint' | 'model' | 'dimensions' | 'batchSize' | 'apiKey'

/** Fields whose validation has already been requested. */
export type MemoryTouched = Partial<Record<MemoryField, boolean>>

/** Editable copy of the memory provider settings and write-only key edits. */
export interface MemorySettingsDraft {
  endpoint: string
  model: string
  dimensions: string
  batchSize: string
  embeddingsEnabled: boolean
  /** Typed replacement key, never displayed back from the backend. */
  apiKey: string
  /** When true, saving removes the stored key; never combined with a typed key. */
  clearApiKey: boolean
}

/** Per-field validation messages for the memory settings draft. */
export interface MemoryDraftErrors {
  endpoint?: string
  model?: string
  dimensions?: string
  batchSize?: string
  apiKey?: string
}

/** Validated draft values ready for a save payload or comparison. */
export interface NormalizedMemoryDraft {
  settings: MemorySettings
  apiKey: string | null
  clearApiKey: boolean
}

function boundedInteger(raw: string, min: number, max: number): number | null {
  const text = raw.trim()
  if (!/^\d+$/.test(text)) return null
  const value = Number(text)
  if (!Number.isInteger(value) || value < min || value > max) return null
  return value
}

/**
 * When to use: initializing the editable memory settings draft from loaded or saved settings.
 */
export function draftFromMemorySettings(settings: MemorySettings): MemorySettingsDraft {
  return {
    endpoint: settings.endpoint,
    model: settings.model,
    dimensions: String(settings.dimensions),
    batchSize: String(settings.batchSize),
    embeddingsEnabled: settings.embeddingsEnabled,
    apiKey: '',
    clearApiKey: false
  }
}

/**
 * When to use: applying one typed field edit, disarming clear-key when a key is typed.
 */
export function updateMemoryDraftField(
  draft: MemorySettingsDraft,
  field: MemoryField,
  value: string
): MemorySettingsDraft {
  if (field !== 'apiKey') return { ...draft, [field]: value }
  return {
    ...draft,
    apiKey: value,
    clearApiKey: value === '' ? draft.clearApiKey : false
  }
}

/**
 * When to use: arming or disarming the stored-key clear control without touching other edits.
 */
export function toggleMemoryClearKey(draft: MemorySettingsDraft): MemorySettingsDraft {
  if (draft.clearApiKey) return { ...draft, clearApiKey: false }
  return { ...draft, apiKey: '', clearApiKey: true }
}

/**
 * When to use: validating every memory settings field for save gating and error display.
 */
export function memoryDraftErrors(draft: MemorySettingsDraft): MemoryDraftErrors {
  const errors: MemoryDraftErrors = {}
  const endpoint = draft.endpoint.trim()
  const model = draft.model.trim()
  if (endpoint.length < 1 || endpoint.length > ENDPOINT_MAX) {
    errors.endpoint = label('settings.memory.endpointInvalid')
  }
  if (model.length < 1 || model.length > MODEL_MAX) {
    errors.model = label('settings.memory.modelInvalid')
  }
  if (boundedInteger(draft.dimensions, DIMENSIONS_MIN, DIMENSIONS_MAX) === null) {
    errors.dimensions = label('settings.memory.dimensionsInvalid')
  }
  if (boundedInteger(draft.batchSize, BATCH_MIN, BATCH_MAX) === null) {
    errors.batchSize = label('settings.memory.batchSizeInvalid')
  }
  if (draft.apiKey !== '') {
    const key = draft.apiKey.trim()
    if (key.length < 1 || key.length > API_KEY_MAX) {
      errors.apiKey = label('settings.memory.keyInvalid')
    }
  }
  return errors
}

/**
 * When to use: showing a field error only after that field was touched or Save was attempted.
 */
export function visibleMemoryErrors(
  draft: MemorySettingsDraft,
  touched: MemoryTouched,
  attempted: boolean
): MemoryDraftErrors {
  const errors = memoryDraftErrors(draft)
  if (attempted) return errors
  const visible: MemoryDraftErrors = {}
  if (touched.endpoint && errors.endpoint) visible.endpoint = errors.endpoint
  if (touched.model && errors.model) visible.model = errors.model
  if (touched.dimensions && errors.dimensions) visible.dimensions = errors.dimensions
  if (touched.batchSize && errors.batchSize) visible.batchSize = errors.batchSize
  if (touched.apiKey && errors.apiKey) visible.apiKey = errors.apiKey
  return visible
}

/**
 * When to use: trimming, parsing and validating a draft before comparing or saving it.
 */
export function normalizeMemoryDraft(draft: MemorySettingsDraft): NormalizedMemoryDraft | null {
  if (Object.keys(memoryDraftErrors(draft)).length > 0) return null
  const dimensions = boundedInteger(draft.dimensions, DIMENSIONS_MIN, DIMENSIONS_MAX)
  const batchSize = boundedInteger(draft.batchSize, BATCH_MIN, BATCH_MAX)
  if (dimensions === null || batchSize === null) return null
  const apiKey = draft.apiKey === '' ? null : draft.apiKey.trim()
  return {
    settings: {
      endpoint: draft.endpoint.trim(),
      model: draft.model.trim(),
      dimensions,
      batchSize,
      embeddingsEnabled: draft.embeddingsEnabled
    },
    apiKey,
    clearApiKey: apiKey === null && draft.clearApiKey
  }
}

/**
 * When to use: reading the normalized settings object from a valid memory settings draft.
 */
export function normalizedMemorySettings(draft: MemorySettingsDraft): MemorySettings | null {
  return normalizeMemoryDraft(draft)?.settings ?? null
}

function sameMemorySettings(left: MemorySettings, right: MemorySettings): boolean {
  return (
    left.endpoint === right.endpoint &&
    left.model === right.model &&
    left.dimensions === right.dimensions &&
    left.batchSize === right.batchSize &&
    left.embeddingsEnabled === right.embeddingsEnabled
  )
}

/**
 * When to use: deciding whether Save and Discard should be available for the draft.
 */
export function isMemoryDraftDirty(draft: MemorySettingsDraft, baseline: MemorySettings): boolean {
  const normalized = normalizeMemoryDraft(draft)
  if (normalized === null) return true
  if (!sameMemorySettings(normalized.settings, baseline)) return true
  return normalized.apiKey !== null || normalized.clearApiKey
}

/**
 * When to use: constructing the save payload, omitting settings for key-only edits and never combining key operations.
 */
export function buildMemorySaveInput(
  draft: MemorySettingsDraft,
  baseline: MemorySettings,
  confirmRebuild = false
): MemorySettingsSaveInput | null {
  const normalized = normalizeMemoryDraft(draft)
  if (normalized === null) return null
  const changed = !sameMemorySettings(normalized.settings, baseline)
  const hasKeyOp = normalized.apiKey !== null || normalized.clearApiKey
  if (!changed && !hasKeyOp) return null
  const input: MemorySettingsSaveInput = {}
  if (changed) input.settings = normalized.settings
  if (normalized.apiKey !== null) input.apiKey = normalized.apiKey
  else if (normalized.clearApiKey) input.clearApiKey = true
  if (confirmRebuild) input.confirmRebuild = true
  return input
}

/**
 * When to use: showing a compact active-index fingerprint while keeping the full value available.
 */
export function shortFingerprint(fingerprint: string): string {
  return fingerprint.length > SHORT_FINGERPRINT_LENGTH
    ? fingerprint.slice(0, SHORT_FINGERPRINT_LENGTH)
    : fingerprint
}

/**
 * When to use: showing the active index update time in the user's localized date and time format.
 */
export function formatMemoryUpdatedAt(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}
