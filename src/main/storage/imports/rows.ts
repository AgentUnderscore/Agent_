import type { ChatParticipant } from '../../../shared/chat-types'
import type { SpendMode } from '../../../shared/spend'
import type { ModelRef } from '../../../shared/types'

/** Narrow one parsed JSON value to a plain object record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Return a finite number or 0 for legacy rows missing timestamps. */
export function finiteNumberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** Require one legacy row to be an object with a non-empty string id. */
export function requireRowId(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${label} row is not an object`)
  if (typeof value.id !== 'string' || value.id.length === 0) {
    throw new Error(`${label} row is missing its id`)
  }
  return value
}

/** Require a non-empty filesystem path field on one legacy row. */
export function requireRowPath(value: unknown, label: string, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} row is missing its ${field}`)
  }
  return value
}

/** Narrow one parsed team or participant row to its shared kind/id/name base. */
export function normalizeMemberBase(
  value: unknown
): { kind: 'agent' | 'opencode'; id: string; name: string } | null {
  if (!isRecord(value)) return null
  if (value.kind !== 'agent' && value.kind !== 'opencode') return null
  if (typeof value.id !== 'string' || typeof value.name !== 'string') return null
  return { kind: value.kind, id: value.id, name: value.name }
}

/**
 * When to use: importing legacy teams/projects/chats snapshot refs; returns
 * undefined when the field is absent and throws when a present value is not a
 * valid ref list so the whole import fails instead of dropping rows.
 */
export function normalizeTeamRefs(
  value: unknown
): Array<{ id: string; name: string }> | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error('Expected a team reference list')
  const refs: Array<{ id: string; name: string }> = []
  for (const item of value) {
    if (!isRecord(item)) throw new Error('Invalid team reference row')
    if (typeof item.id !== 'string' || typeof item.name !== 'string') {
      throw new Error('Invalid team reference row')
    }
    refs.push({ id: item.id, name: item.name })
  }
  return refs
}

/**
 * When to use: importing a legacy chat or project roster row; keeps valid
 * participants and throws for rows missing the fields the app needs.
 */
export function normalizeParticipant(value: unknown): ChatParticipant {
  const base = normalizeMemberBase(value)
  if (!base) throw new Error('Invalid participant row')
  const record = value as Record<string, unknown>
  if (typeof record.handle !== 'string' || record.handle.length === 0) {
    throw new Error('Participant row is missing its handle')
  }
  return {
    ...base,
    handle: record.handle,
    description: typeof record.description === 'string' ? record.description : '',
    ...(record.spendMode === 'free' || record.spendMode === 'paid'
      ? { spendMode: record.spendMode as SpendMode }
      : {}),
    ...(isRecord(record.model) ? { model: record.model as unknown as ModelRef } : {})
  }
}

/** Normalize a list of imported participants, throwing on any invalid row. */
export function normalizeParticipants(value: unknown): ChatParticipant[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('Expected a participant list')
  return value.map(normalizeParticipant)
}
