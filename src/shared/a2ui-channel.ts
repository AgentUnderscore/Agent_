import { z } from 'zod'
import type { MessageDelivery } from './prompt-types'

/** Largest serialized action payload a surface may submit. */
export const A2UI_MAX_ACTION_CHARS = 16_000

/** How many rendered surfaces the feed keeps per session. */
export const A2UI_MAX_SURFACES_PER_SESSION = 30

/** How many submitted actions the feed keeps per session. */
export const A2UI_MAX_ACTIONS_PER_SESSION = 100

/** One validated render call the main-process bridge accepted for a session. */
export interface A2uiSurfaceRecord {
  id: string
  sessionID: string
  title?: string
  messages: Record<string, unknown>[]
  surfaceIds: string[]
  componentCount: number
  createdAt: number
}

/** Delivery state of one structured action. */
export type A2uiActionStatus = 'pending' | 'sent' | 'failed'

/** One structured surface action, persisted and addressed to its owning session. */
export interface A2uiActionRecord {
  id: string
  sessionID: string
  surfaceId: string
  action: string
  context: Record<string, unknown>
  sourceComponentId?: string
  timestamp?: string
  userMessage?: string
  status: A2uiActionStatus
  error?: string
  /** The prompt text delivered to the session, kept for transcript display. */
  promptText: string
  /** Message id supplied to the prompt, so the transcript can match its turn. */
  messageID: string
  createdAt: number
  updatedAt: number
}

/** What the renderer submits when a user acts on a surface. */
export interface A2uiActionSubmission {
  sessionID: string
  id?: string
  surfaceId: string
  action: string
  context: Record<string, unknown>
  sourceComponentId?: string
  timestamp?: string
  userMessage?: string
  delivery?: MessageDelivery
}

const actionID = z
  .string()
  .regex(/^[A-Za-z0-9_-]{6,80}$/)
  .optional()

/** Validate one structured action before the main process accepts it. */
export const a2uiActionSubmissionSchema = z
  .object({
    sessionID: z.string().min(1).max(120),
    id: actionID,
    surfaceId: z.string().min(1).max(120),
    action: z.string().min(1).max(120),
    context: z.record(z.string(), z.unknown()),
    sourceComponentId: z.string().min(1).max(120).optional(),
    timestamp: z.string().max(64).optional(),
    userMessage: z.string().max(2000).optional(),
    delivery: z.enum(['queue', 'steer']).optional()
  })
  .strict()
  .superRefine((value, ctx) => {
    let serialized: string
    try {
      serialized = JSON.stringify(value.context)
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Action context is not JSON-serializable.' })
      return
    }
    if (serialized.length > A2UI_MAX_ACTION_CHARS) {
      ctx.addIssue({
        code: 'custom',
        message: `Action context exceeds ${A2UI_MAX_ACTION_CHARS} characters.`
      })
    }
  })

/** Validate a retry of one failed action. */
export const a2uiActionRetrySchema = z
  .object({
    sessionID: z.string().min(1).max(120),
    actionID: z.string().min(1).max(120)
  })
  .strict()

/** The parts of an action that make up the typed prompt the session receives. */
export type A2uiActionPayload = Pick<
  A2uiActionSubmission,
  'surfaceId' | 'action' | 'context' | 'sourceComponentId' | 'timestamp' | 'userMessage'
>

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical)
  if (!value || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, canonical(record[key])])
  )
}

/**
 * When to use: match a bridge-recorded surface with the inline tool call that
 * rendered the same payload, so the transcript shows it once. Stable across
 * object key order.
 */
export function a2uiSurfaceFingerprint(messages: readonly unknown[]): string {
  try {
    return JSON.stringify(canonical(messages)) ?? ''
  } catch {
    return ''
  }
}

/**
 * When to use: turn a surface action into the typed prompt the owning session
 * receives as its user message. Main writes this when delivering an action;
 * the renderer keeps it for the queue fallback and transcript display.
 */
export function formatA2uiActionPrompt(request: A2uiActionPayload): string {
  const payload: Record<string, unknown> = {
    surfaceId: request.surfaceId,
    action: request.action,
    context: request.context
  }
  if (request.sourceComponentId) payload.sourceComponentId = request.sourceComponentId
  if (request.timestamp) payload.timestamp = request.timestamp
  if (request.userMessage) payload.userMessage = request.userMessage
  const lead = request.userMessage?.trim() ? `${request.userMessage.trim()}\n` : ''
  return `${lead}[A2UI action] ${JSON.stringify(payload)}`
}
