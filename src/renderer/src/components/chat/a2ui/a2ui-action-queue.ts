import { formatA2uiActionPrompt } from '../../../../../shared/a2ui-channel'

/** One structured interaction a user performed on an A2UI surface. */
export interface A2uiActionRequest {
  /** Stable id for the structured channel, kept across retries. */
  id?: string
  /** Session that owns the surface and receives the answer. */
  sessionID: string
  surfaceId: string
  action: string
  context: Record<string, unknown>
  sourceComponentId?: string
  timestamp?: string
  userMessage?: string
}

/** Sends one prompt to a session; resolves once the session accepted it. */
export type A2uiActionSender = (sessionID: string, text: string) => Promise<void>

/** Per-session serial queue for A2UI actions. */
export interface A2uiActionQueue {
  /** Queue one action behind earlier actions for the same session. */
  enqueue(request: A2uiActionRequest): Promise<void>
  /** Actions still waiting or sending for a session. */
  pending(sessionID: string): number
}

/** Turn one surface action into the structured prompt the owning session receives. */
export function formatA2uiAction(request: A2uiActionRequest): string {
  return formatA2uiActionPrompt(request)
}

/**
 * When to use: route A2UI surface actions back to their session without losing
 * any. Actions for one session run strictly in click order even when an earlier
 * send fails; a failure rejects only its own promise, so the caller can show a
 * retry and the next queued action still goes out.
 */
export function createA2uiActionQueue(send: A2uiActionSender): A2uiActionQueue {
  const tails = new Map<string, Promise<void>>()
  const counts = new Map<string, number>()

  const decrement = (sessionID: string): void => {
    const left = (counts.get(sessionID) ?? 1) - 1
    if (left > 0) counts.set(sessionID, left)
    else counts.delete(sessionID)
  }

  return {
    enqueue(request) {
      const previous = tails.get(request.sessionID) ?? Promise.resolve()
      counts.set(request.sessionID, (counts.get(request.sessionID) ?? 0) + 1)
      const run = previous
        .catch(() => undefined)
        .then(async () => {
          try {
            await send(request.sessionID, formatA2uiAction(request))
          } finally {
            decrement(request.sessionID)
          }
        })
      tails.set(request.sessionID, run)
      const clear = (): void => {
        if (tails.get(request.sessionID) === run) tails.delete(request.sessionID)
      }
      void run.then(clear, clear)
      return run
    },
    pending(sessionID) {
      return counts.get(sessionID) ?? 0
    }
  }
}
