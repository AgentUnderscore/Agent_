import type {
  MemoryKind,
  MemoryPrincipalKind,
  MemoryRecord,
  MemoryScope,
  MemorySource,
  MemoryStatus
} from '../../shared/memory'
import { parseJsonText } from './json-value'

/** Raw row shape for one memory_records row with decoded JSON text columns. */
export interface MemoryRecordRow {
  seq: number
  id: string
  scope: string
  scope_id: string
  kind: string
  text: string
  author_kind: string
  author_id: string | null
  status: string
  confidence: number | null
  source_json: string | null
  content_hash: string
  supersedes: string | null
  created_at: number
  updated_at: number
  expires_at: number | null
  metadata_json: string | null
}

/** Feedback counters stored inside a memory record's metadata. */
export interface FeedbackCounts {
  helpful: number
  unhelpful: number
}

/**
 * When to use: every memory adapter reads a memory_records row and needs the
 * canonical shared MemoryRecord shape with optional fields omitted when null.
 */
export function toMemoryRecord(row: MemoryRecordRow): MemoryRecord {
  const source = parseJsonText<MemorySource>(row.source_json)
  const metadata = parseJsonText<Record<string, unknown>>(row.metadata_json)
  return {
    seq: row.seq,
    id: row.id,
    scope: row.scope as MemoryScope,
    scopeId: row.scope_id,
    kind: row.kind as MemoryKind,
    text: row.text,
    author: {
      kind: row.author_kind as MemoryPrincipalKind,
      ...(row.author_id !== null ? { id: row.author_id } : {})
    },
    status: row.status as MemoryStatus,
    ...(row.confidence !== null ? { confidence: row.confidence } : {}),
    ...(source !== undefined ? { source } : {}),
    contentHash: row.content_hash,
    ...(row.supersedes !== null ? { supersedes: row.supersedes } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.expires_at !== null ? { expiresAt: row.expires_at } : {}),
    ...(metadata !== undefined ? { metadata } : {})
  }
}

/** When to use: feedback updates need the prior counters stored in metadata. */
export function feedbackCounts(metadata: Record<string, unknown> | undefined): FeedbackCounts {
  const raw = metadata?.feedback
  if (!raw || typeof raw !== 'object') return { helpful: 0, unhelpful: 0 }
  const value = raw as { helpful?: unknown; unhelpful?: unknown }
  return {
    helpful: typeof value.helpful === 'number' ? value.helpful : 0,
    unhelpful: typeof value.unhelpful === 'number' ? value.unhelpful : 0
  }
}

/**
 * When to use: both memory review adapters record one helpful/unhelpful signal
 * into the existing metadata document without losing other keys.
 */
export function withFeedbackMetadata(
  metadata: Record<string, unknown> | undefined,
  helpful: boolean,
  now: number
): Record<string, unknown> {
  const prior = feedbackCounts(metadata)
  return {
    ...(metadata ?? {}),
    feedback: {
      helpful: prior.helpful + (helpful ? 1 : 0),
      unhelpful: prior.unhelpful + (helpful ? 0 : 1),
      lastAt: now
    }
  }
}
