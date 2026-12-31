import type { RuntimeEvent, RuntimeTurnOutcome } from '../../shared/harness/events'
import type { Receipt, RuntimeInput, RuntimeResponse } from '../../shared/harness/runtime'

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

/** Minimal session state used by shared turn and cancellation commands. */
export interface TurnRecordState {
  id: string
  nativeRef: string
  closed: boolean
  idFactory: () => string
  now: () => number
  queue: { push(event: RuntimeEvent): void }
  mapper: { beginTurn(turnId: string): void; endTurn(): void }
  broker: PromptBroker & { cancelPending(): void }
  turnId: string | null
  interruptMode: 'interrupt' | 'cancel' | null
  queued: RuntimeInput[]
}

/** Mark a turn active and emit the normalized turn.started event. */
export function beginTurnRecord(state: TurnRecordState, turnId: string, input: RuntimeInput): void {
  state.turnId = turnId
  state.interruptMode = null
  state.mapper.beginTurn(turnId)
  state.queue.push({
    sessionId: state.id,
    turnId,
    at: state.now(),
    type: 'turn.started',
    input: input.text
  })
}

/** Emit the normalized turn.ended event and clear active turn tracking. */
export function endTurnRecord(
  state: TurnRecordState,
  turnId: string,
  outcome: RuntimeTurnOutcome
): void {
  state.queue.push({
    sessionId: state.id,
    turnId,
    at: state.now(),
    type: 'turn.ended',
    outcome
  })
  state.turnId = null
  state.interruptMode = null
  state.mapper.endTurn()
}

/**
 * Apply the shared interrupt/cancel command flow around a harness-specific
 * cancellation call, cancelling pending approvals and restoring the mode on error.
 */
export async function interruptSession(
  state: TurnRecordState,
  mode: 'interrupt' | 'cancel',
  cancel: () => Promise<void>
): Promise<Receipt> {
  const { commandId, rejection } = beginCommand(state, mode)
  if (rejection) return rejection
  const turnId = state.turnId
  if (!turnId) {
    if (mode === 'cancel') state.queued = []
    return rejected(commandId, mode, state.nativeRef, 'No active turn')
  }
  const previous = state.interruptMode
  state.interruptMode = mode
  try {
    await cancel()
    if (state.turnId === turnId) {
      state.broker.cancelPending()
      if (mode === 'cancel') state.queued = []
    }
    return acceptedReceipt(commandId, mode, turnId)
  } catch (error) {
    if (state.turnId === turnId && state.interruptMode === mode) state.interruptMode = previous
    return rejected(commandId, mode, turnId, error instanceof Error ? error.message : String(error))
  }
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
