import type { Receipt, RuntimeResponse } from '../../shared/harness/runtime'

/** Minimal broker shape needed to answer a pending runtime prompt. */
export interface PromptBroker {
  respond(response: RuntimeResponse): { accepted: boolean; turnId?: string; reason?: string }
}

/** Build one rejected runtime command receipt. */
export function rejected(
  commandId: string,
  mode: Receipt['mode'],
  attemptId: string,
  reason: string
): Receipt {
  return { commandId, status: 'rejected', mode, attemptId, reason }
}

/** Build one accepted runtime command receipt. */
export function acceptedReceipt(
  commandId: string,
  mode: Receipt['mode'],
  attemptId: string
): Receipt {
  return { commandId, status: 'accepted', mode, attemptId }
}

/** Allocate a command id and reject early when the session is already closed. */
export function beginCommand(
  state: { idFactory: () => string; closed: boolean; nativeRef: string },
  mode: Receipt['mode']
): { commandId: string; rejection: Receipt | null } {
  const commandId = state.idFactory()
  return {
    commandId,
    rejection: state.closed ? rejected(commandId, mode, state.nativeRef, 'Session is closed') : null
  }
}

/** Minimal session state needed to answer a pending approval or question. */
export interface PromptSessionState {
  idFactory: () => string
  closed: boolean
  nativeRef: string
  broker: PromptBroker
}

/** Resolve after a delay; used by session cleanup timeout races. */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Route one approval/question response through a broker and map it to a receipt. */
export function respondToBroker(input: {
  commandId: string
  closed: boolean
  sessionRef: string
  activeTurnId: string | null
  broker: PromptBroker
  response: RuntimeResponse
}): Receipt {
  if (input.closed) {
    return rejected(input.commandId, 'respond', input.sessionRef, 'Session is closed')
  }
  const result = input.broker.respond(input.response)
  const attemptId = result.turnId ?? input.activeTurnId ?? input.sessionRef
  if (!result.accepted) {
    return rejected(input.commandId, 'respond', attemptId, result.reason ?? 'Response was rejected')
  }
  return acceptedReceipt(input.commandId, 'respond', attemptId)
}

/** Answer a pending prompt for a session state and resolve to its receipt. */
export function respondToSession(
  state: PromptSessionState,
  activeTurnId: string | null,
  response: RuntimeResponse
): Promise<Receipt> {
  return Promise.resolve(
    respondToBroker({
      commandId: state.idFactory(),
      closed: state.closed,
      sessionRef: state.nativeRef,
      activeTurnId,
      broker: state.broker,
      response
    })
  )
}
