import type { CompactionReason } from '../../../shared/context-types'
import type { AppEvent, ToolUpdate } from '../../../shared/events'
import type { RunFailure } from '../../../shared/run-failure'
import type { ToolStatus } from '../../../shared/types'
import { textFromContent } from './content'
import { pendingContent, toDelivery } from './inbox'
import { toApprovalPart } from './session'
import { toModelRef, toTokenCounts } from './tokens'
import type { RawEvent, RawToolState } from './types'

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined
}

function textDelta(kind: 'text' | 'reasoning', data: Record<string, unknown>): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const messageID = asString(data.assistantMessageID)
  const delta = asString(data.delta)
  if (!sessionID || !messageID || delta === undefined) return null
  const ordinal = asNumber(data.ordinal) ?? 0
  if (kind === 'text') {
    return { type: 'text.delta', sessionID, messageID, ordinal, delta }
  }
  return { type: 'reasoning.delta', sessionID, messageID, ordinal, delta }
}

function textEnded(kind: 'text' | 'reasoning', data: Record<string, unknown>): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const messageID = asString(data.assistantMessageID)
  if (!sessionID || !messageID) return null
  if (kind === 'text') return { type: 'text.ended', sessionID, messageID }
  return { type: 'reasoning.ended', sessionID, messageID }
}

function toolUpdate(
  data: Record<string, unknown>,
  status: ToolStatus,
  extra: Partial<ToolUpdate> = {}
): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const messageID = asString(data.assistantMessageID)
  const id = asString(data.id)
  if (!sessionID || !messageID || !id) return null
  const part: ToolUpdate = { id, status, name: asString(data.name), ...extra }
  return { type: 'tool.update', sessionID, messageID, part }
}

function permissionAsked(data: Record<string, unknown>): AppEvent | null {
  const id = asString(data.id)
  const sessionID = asString(data.sessionID)
  const action = asString(data.action)
  if (!id || !sessionID || !action) return null
  return {
    type: 'approval.requested',
    approval: toApprovalPart({
      id,
      sessionID,
      action,
      resources: Array.isArray(data.resources)
        ? data.resources.filter((item): item is string => typeof item === 'string')
        : [],
      message: asString(data.message)
    })
  }
}

function permissionReplied(data: Record<string, unknown>): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const requestID = asString(data.requestID)
  if (!sessionID || !requestID) return null
  return {
    type: 'approval.resolved',
    sessionID,
    requestID,
    decision: asString(data.decision) === 'reject' ? 'deny' : 'allow'
  }
}

function statusNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** The failure object OpenCode attaches to a failed execution. */
function runFailure(value: unknown): RunFailure | undefined {
  if (!value || typeof value !== 'object') return undefined
  const error = value as Record<string, unknown>
  const type = asString(error.type)
  const message = asString(error.message)
  if (!type || !message) return undefined
  return {
    type,
    message,
    ...(statusNumber(error.status) !== undefined ? { status: statusNumber(error.status) } : {}),
    ...(statusNumber(error.retryAfterMs) !== undefined
      ? { retryAfterMs: statusNumber(error.retryAfterMs) }
      : {})
  }
}

function runStatus(
  data: Record<string, unknown>,
  status: 'running' | 'succeeded' | 'failed' | 'interrupted'
): AppEvent | null {
  const sessionID = asString(data.sessionID)
  if (!sessionID) return null
  const error = status === 'failed' ? runFailure(data.error) : undefined
  return { type: 'run.status', sessionID, status, ...(error ? { error } : {}) }
}

function inboxEnqueued(data: Record<string, unknown>): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const inboxID = asString(data.inboxID)
  const content = pendingContent(data.item)
  if (!sessionID || !inboxID || !content) return null
  return {
    type: 'inbox.enqueued',
    sessionID,
    inboxID,
    delivery: content.delivery,
    message: { text: content.text, ...(content.files ? { files: content.files } : {}) }
  }
}

function inboxDeliveryChanged(data: Record<string, unknown>): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const inboxID = asString(data.inboxID)
  if (!sessionID || !inboxID) return null
  return {
    type: 'inbox.delivery.changed',
    sessionID,
    inboxID,
    delivery: toDelivery(data.delivery)
  }
}

function inboxRemoved(
  type: 'inbox.delivered' | 'inbox.cancelled',
  data: Record<string, unknown>
): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const inboxID = asString(data.inboxID)
  if (!sessionID || !inboxID) return null
  return { type, sessionID, inboxID }
}

function toolSucceeded(data: Record<string, unknown>): AppEvent | null {
  return toolUpdate(data, 'completed', {
    output: textFromContent(data.content as RawToolState['content'])
  })
}

function toolFailed(data: Record<string, unknown>): AppEvent | null {
  const error = data.error as { message?: string } | undefined
  return toolUpdate(data, 'error', {
    error: error?.message ?? 'Tool failed',
    output: textFromContent(data.content as RawToolState['content'])
  })
}

function compactionReason(value: unknown): CompactionReason | undefined {
  return value === 'auto' || value === 'manual' ? value : undefined
}

function usageUpdated(data: Record<string, unknown>): AppEvent | null {
  const sessionID = asString(data.sessionID)
  if (!sessionID) return null
  const cost = asNumber(data.cost)
  const tokens = toTokenCounts(data.tokens)
  if (cost === undefined && !tokens) return null
  return {
    type: 'usage.updated',
    sessionID,
    cost: cost ?? 0,
    tokens: tokens ?? { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }
  }
}

function compactionStarted(data: Record<string, unknown>, at: number): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const reason = compactionReason(data.reason)
  if (!sessionID || !reason) return null
  const id = asString(data.inputID)
  return { type: 'compaction.started', sessionID, reason, ...(id ? { id } : {}), at }
}

function compactionDelta(data: Record<string, unknown>): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const text = asString(data.text)
  if (!sessionID || text === undefined) return null
  return { type: 'compaction.delta', sessionID, text }
}

function compactionEnded(data: Record<string, unknown>, at: number): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const reason = compactionReason(data.reason)
  const text = asString(data.text)
  if (!sessionID || !reason || text === undefined) return null
  const model = toModelRef(data.model)
  const cost = asNumber(data.cost)
  const tokens = toTokenCounts(data.tokens)
  return {
    type: 'compaction.ended',
    sessionID,
    reason,
    text,
    ...(model ? { model } : {}),
    ...(cost !== undefined ? { cost } : {}),
    ...(tokens ? { tokens } : {}),
    at
  }
}

function compactionFailed(data: Record<string, unknown>, at: number): AppEvent | null {
  const sessionID = asString(data.sessionID)
  const reason = compactionReason(data.reason)
  if (!sessionID || !reason) return null
  const raw = data.error && typeof data.error === 'object' ? (data.error as Record<string, unknown>) : {}
  const cost = asNumber(data.cost)
  const tokens = toTokenCounts(data.tokens)
  return {
    type: 'compaction.failed',
    sessionID,
    reason,
    error: {
      type: asString(raw.type) ?? 'CompactionError',
      message: asString(raw.message) ?? 'Compaction failed'
    },
    ...(cost !== undefined ? { cost } : {}),
    ...(tokens ? { tokens } : {}),
    at
  }
}

/** Map one OpenCode event to one app event, or null when irrelevant. */
export function normalizeEvent(raw: RawEvent): AppEvent | null {
  const data = raw.data ?? {}
  const at = statusNumber(raw.created) ?? Date.now()
  switch (raw.type) {
    case 'session.text.delta':
      return textDelta('text', data)
    case 'session.text.ended':
      return textEnded('text', data)
    case 'session.reasoning.delta':
      return textDelta('reasoning', data)
    case 'session.reasoning.ended':
      return textEnded('reasoning', data)
    case 'session.tool.input.started':
    case 'session.tool.input.delta':
      return toolUpdate(data, 'streaming')
    case 'session.tool.called':
      return toolUpdate(data, 'running', { input: data.input })
    case 'session.tool.success':
      return toolSucceeded(data)
    case 'session.tool.failed':
      return toolFailed(data)
    case 'permission.asked':
      return permissionAsked(data)
    case 'permission.replied':
      return permissionReplied(data)
    case 'session.execution.started':
      return runStatus(data, 'running')
    case 'session.execution.succeeded':
      return runStatus(data, 'succeeded')
    case 'session.execution.failed':
      return runStatus(data, 'failed')
    case 'session.execution.interrupted':
      return runStatus(data, 'interrupted')
    case 'session.inbox.enqueued':
      return inboxEnqueued(data)
    case 'session.inbox.delivery.changed':
      return inboxDeliveryChanged(data)
    case 'session.inbox.delivered':
      return inboxRemoved('inbox.delivered', data)
    case 'session.inbox.cancelled':
      return inboxRemoved('inbox.cancelled', data)
    case 'session.usage.updated':
      return usageUpdated(data)
    case 'session.compaction.started':
      return compactionStarted(data, at)
    case 'session.compaction.delta':
      return compactionDelta(data)
    case 'session.compaction.ended':
      return compactionEnded(data, at)
    case 'session.compaction.failed':
      return compactionFailed(data, at)
    case 'session.created':
    case 'session.renamed':
    case 'session.updated':
    case 'session.deleted':
    case 'session.archived':
    case 'session.unarchived':
      return { type: 'sessions.changed' }
    default:
      return null
  }
}
