import { label, type LabelKey } from '../../../../shared/labels'
import {
  MEMORY_CANDIDATE_LIMIT,
  type MemoryKind,
  type MemoryPrincipalKind,
  type MemoryRecord,
  type MemoryScope
} from '../../../../shared/memory'
import { formatMemoryUpdatedAt } from './memory-settings-model'

const CONTEXT_EXCERPT_MAX = 60
const UNAVAILABLE_KEY = 'settings.memory.candidateUnavailable'

/** Which review action is pending for one candidate row. */
export type CandidateActionKind = 'promote' | 'archive'

/** Safe, renderable source citation for one proposed memory. */
export interface MemoryCandidateSourceView {
  kind: string
  id?: string
  path?: string
  url?: string
}

/** Localized update timestamp with an optional machine-readable value. */
export interface MemoryCandidateUpdatedView {
  text: string
  dateTime: string | null
}

/** Validated helpful and unhelpful feedback counts for one candidate. */
export interface MemoryCandidateFeedbackView {
  helpful: string
  unhelpful: string
}

/** Presentational view model for one proposed memory row. */
export interface MemoryCandidateRow {
  id: string
  text: string
  context: string
  kind: string
  scope: string
  scopeId: string
  author: string
  authorId?: string
  confidence?: string
  source?: MemoryCandidateSourceView
  updated: MemoryCandidateUpdatedView
  feedback?: MemoryCandidateFeedbackView
}

const KIND_KEYS: Record<MemoryKind, LabelKey> = {
  fact: 'settings.memory.candidateKindFact',
  decision: 'settings.memory.candidateKindDecision',
  preference: 'settings.memory.candidateKindPreference',
  summary: 'settings.memory.candidateKindSummary',
  procedure: 'settings.memory.candidateKindProcedure',
  lesson: 'settings.memory.candidateKindLesson',
  artifact: 'settings.memory.candidateKindArtifact',
  note: 'settings.memory.candidateKindNote'
}

const SCOPE_KEYS: Record<MemoryScope, LabelKey> = {
  session: 'settings.memory.candidateScopeSession',
  room: 'settings.memory.candidateScopeRoom',
  agent: 'settings.memory.candidateScopeAgent',
  project: 'settings.memory.candidateScopeProject',
  global: 'settings.memory.candidateScopeGlobal'
}

const AUTHOR_KEYS: Record<MemoryPrincipalKind, LabelKey> = {
  user: 'settings.memory.candidateAuthorUser',
  agent: 'settings.memory.candidateAuthorAgent',
  system: 'settings.memory.candidateAuthorSystem'
}

const SOURCE_KEYS: Record<string, LabelKey> = {
  session: 'settings.memory.candidateSourceSession',
  room: 'settings.memory.candidateSourceRoom',
  task: 'settings.memory.candidateSourceTask',
  file: 'settings.memory.candidateSourceFile',
  web: 'settings.memory.candidateSourceWeb',
  user: 'settings.memory.candidateSourceUser'
}

function unavailable(): string {
  return label(UNAVAILABLE_KEY)
}

function mappedLabel(keys: Record<string, LabelKey>, value: unknown): string {
  if (typeof value === 'string' && Object.hasOwn(keys, value)) {
    return label(keys[value])
  }
  return unavailable()
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/**
 * When to use: building the concise, whitespace-normalized context used to
 * label review actions and announcements so identical excerpts stay distinct.
 */
export function candidateContext(input: { id: string; text: string }): string {
  const normalized = input.text.replace(/\s+/g, ' ').trim()
  const excerpt =
    normalized.length > CONTEXT_EXCERPT_MAX
      ? `${normalized.slice(0, CONTEXT_EXCERPT_MAX).trimEnd()}…`
      : normalized
  return excerpt.length > 0 ? `${excerpt} (${input.id})` : input.id
}

/**
 * When to use: formatting a candidate confidence as a locale-aware percentage,
 * or the localized unavailable text when it is missing or outside 0..1.
 */
export function candidateConfidence(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1) {
    return value.toLocaleString([], { style: 'percent' })
  }
  return unavailable()
}

/**
 * When to use: formatting a candidate update time locale-aware, falling back to
 * the localized unavailable text for malformed timestamps.
 */
export function candidateUpdated(value: unknown): MemoryCandidateUpdatedView {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) {
      return { text: formatMemoryUpdatedAt(value), dateTime: date.toISOString() }
    }
  }
  return { text: unavailable(), dateTime: null }
}

function feedbackCount(value: unknown): string {
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  ) {
    return String(value)
  }
  return unavailable()
}

/**
 * When to use: validating untyped candidate feedback metadata before rendering,
 * omitting absent feedback and showing unavailable for malformed counts.
 */
export function candidateFeedback(metadata: unknown): MemoryCandidateFeedbackView | undefined {
  const record = asRecord(metadata)
  if (record === null || !Object.hasOwn(record, 'feedback')) return undefined
  const feedback = record.feedback
  if (feedback === undefined) return undefined
  const values = asRecord(feedback)
  if (values === null) return { helpful: unavailable(), unhelpful: unavailable() }
  return { helpful: feedbackCount(values.helpful), unhelpful: feedbackCount(values.unhelpful) }
}

/**
 * When to use: rendering a candidate source citation safely, including each
 * available id, path and URL while omitting absent optional fields.
 */
export function candidateSource(value: unknown): MemoryCandidateSourceView | undefined {
  if (value === undefined || value === null) return undefined
  const record = asRecord(value)
  if (record === null) return { kind: unavailable() }
  const source: MemoryCandidateSourceView = { kind: mappedLabel(SOURCE_KEYS, record.kind) }
  const id = optionalText(record.id)
  const path = optionalText(record.path)
  const url = optionalText(record.url)
  if (id !== undefined) source.id = id
  if (path !== undefined) source.path = path
  if (url !== undefined) source.url = url
  return source
}

/**
 * When to use: turning one untyped proposed memory record into the safe row
 * model the settings candidate review section renders.
 */
export function candidateRow(record: MemoryRecord): MemoryCandidateRow {
  const raw = record as unknown as Record<string, unknown>
  const id = typeof raw.id === 'string' ? raw.id : ''
  const text = typeof raw.text === 'string' ? raw.text : ''
  const author = asRecord(raw.author)
  const row: MemoryCandidateRow = {
    id,
    text,
    context: candidateContext({ id, text }),
    kind: mappedLabel(KIND_KEYS, raw.kind),
    scope: mappedLabel(SCOPE_KEYS, raw.scope),
    scopeId: typeof raw.scopeId === 'string' ? raw.scopeId : '',
    author: mappedLabel(AUTHOR_KEYS, author?.kind),
    updated: candidateUpdated(raw.updatedAt)
  }
  const authorId = optionalText(author?.id)
  if (authorId !== undefined) row.authorId = authorId
  if (raw.confidence !== undefined) row.confidence = candidateConfidence(raw.confidence)
  const source = candidateSource(raw.source)
  if (source !== undefined) row.source = source
  const feedback = candidateFeedback(raw.metadata)
  if (feedback !== undefined) row.feedback = feedback
  return row
}

/**
 * When to use: deciding whether a candidate response hit the review list cap
 * and the limit notice should be shown under the list.
 */
export function candidateLimitReached(records: MemoryRecord[]): boolean {
  return records.length >= MEMORY_CANDIDATE_LIMIT.max
}
