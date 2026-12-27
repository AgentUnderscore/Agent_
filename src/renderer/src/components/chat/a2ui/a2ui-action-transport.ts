import type { A2uiActionSubmission } from '../../../../../shared/a2ui-channel'
import {
  createA2uiActionQueue,
  type A2uiActionRequest,
  type A2uiActionSender
} from './a2ui-action-queue'

/** Sends or retries one surface action for the renderer. */
export type A2uiActionSubmitter = (request: A2uiActionRequest) => Promise<void>

/** A fresh id that groups a rendered failure with its retry on the channel. */
export function newA2uiActionID(): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  return `a2a_${random}`.slice(0, 80)
}

/** The main-channel submission for one rendered action request. */
export function toA2uiActionSubmission(request: A2uiActionRequest): A2uiActionSubmission {
  return {
    ...(request.id ? { id: request.id } : {}),
    sessionID: request.sessionID,
    surfaceId: request.surfaceId,
    action: request.action,
    context: request.context,
    ...(request.sourceComponentId ? { sourceComponentId: request.sourceComponentId } : {}),
    ...(request.timestamp ? { timestamp: request.timestamp } : {}),
    ...(request.userMessage ? { userMessage: request.userMessage } : {})
  }
}

/** A submitter that serializes actions in the renderer and sends prompt text. */
export function createQueueSubmitter(send: A2uiActionSender): A2uiActionSubmitter {
  const queue = createA2uiActionQueue(send)
  return (request) => queue.enqueue(request)
}

function missingChannel(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes('No handler registered') || message.includes('not a function')
}

/**
 * When to use: deliver surface actions through the structured main-process
 * channel when the preload exposes it, falling back to the per-session prompt
 * queue when the channel is unavailable.
 */
export function createSurfaceSubmitter(fallback: A2uiActionSender): A2uiActionSubmitter {
  const queued = createQueueSubmitter(fallback)
  return async (request) => {
    if (typeof window === 'undefined' || typeof window.api?.a2uiSubmitAction !== 'function') {
      await queued(request)
      return
    }
    try {
      await window.api.a2uiSubmitAction(toA2uiActionSubmission(request))
    } catch (error) {
      if (missingChannel(error)) {
        await queued(request)
        return
      }
      throw error
    }
  }
}
