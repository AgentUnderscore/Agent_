import type {
  ContextBucket,
  ContextBucketItem,
  ContextCacheTokens,
  ContextPromptPart,
  ContextStep,
  ContextUsage
} from '../../../shared/context-types'
import { toModelRef } from './tokens'

type RawRecord = Record<string, unknown>

function record(value: unknown): RawRecord {
  return value && typeof value === 'object' ? (value as RawRecord) : {}
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function optionalCount(value: unknown): { value?: number } {
  return typeof value === 'number' && Number.isFinite(value) ? { value } : {}
}

function cacheTokens(value: unknown): ContextCacheTokens {
  const raw = record(value)
  return {
    input: count(raw.input),
    cacheRead: count(raw.cacheRead),
    cacheWrite: count(raw.cacheWrite)
  }
}

function promptPart(value: unknown): ContextPromptPart {
  const raw = record(value)
  return {
    label: text(raw.label),
    source: text(raw.source),
    chars: count(raw.chars),
    tokens: count(raw.tokens)
  }
}

function bucketItem(value: unknown): ContextBucketItem {
  const raw = record(value)
  return {
    id: text(raw.id),
    label: text(raw.label),
    tokens: count(raw.tokens),
    chars: count(raw.chars)
  }
}

function bucket(value: unknown): ContextBucket | null {
  const raw = record(value)
  const id = text(raw.id)
  if (!id) return null
  return {
    id,
    tokens: count(raw.tokens),
    count: count(raw.count),
    items: list(raw.items).map(bucketItem)
  }
}

function step(value: unknown): ContextStep | null {
  const raw = record(value)
  const messageID = text(raw.messageID)
  if (!messageID) return null
  return {
    seq: count(raw.seq),
    messageID,
    prompt: count(raw.prompt),
    input: count(raw.input),
    output: count(raw.output),
    reasoning: count(raw.reasoning),
    cacheRead: count(raw.cacheRead),
    cacheWrite: count(raw.cacheWrite),
    delta: count(raw.delta),
    label: text(raw.label)
  }
}

/**
 * When to use: project the experimental context-usage payload into the shared
 * shape the renderer's indicator and drawer read. Returns null when the session
 * id is missing.
 */
export function toContextUsage(value: unknown): ContextUsage | null {
  const raw = record(value)
  const sessionID = text(raw.sessionID)
  if (!sessionID) return null
  const windowRaw = record(raw.window)
  const trigger = optionalCount(windowRaw.compactionTrigger)
  const reserve = optionalCount(windowRaw.reserve)
  const model = toModelRef(windowRaw.model)
  const cacheRaw = record(raw.cache)
  const promptRaw = record(raw.prompt)
  return {
    sessionID,
    compacted: raw.compacted === true,
    compactionCount: count(raw.compactionCount),
    estimatedTotal: count(raw.estimatedTotal),
    window: {
      measured: count(windowRaw.measured),
      limit: count(windowRaw.limit),
      ...(trigger.value !== undefined ? { compactionTrigger: trigger.value } : {}),
      ...(reserve.value !== undefined ? { reserve: reserve.value } : {}),
      lastOutput: count(windowRaw.lastOutput),
      lastReasoning: count(windowRaw.lastReasoning),
      ...(model ? { model } : {})
    },
    cache: {
      last: cacheTokens(cacheRaw.last),
      session: cacheTokens(cacheRaw.session),
      misses: count(cacheRaw.misses)
    },
    prompt: {
      source: promptRaw.source === 'estimated' ? 'estimated' : 'live',
      system: list(promptRaw.system).map(promptPart),
      tools: list(promptRaw.tools).map(promptPart)
    },
    buckets: list(raw.buckets)
      .map(bucket)
      .filter((item): item is ContextBucket => item !== null),
    steps: list(raw.steps)
      .map(step)
      .filter((item): item is ContextStep => item !== null)
  }
}
