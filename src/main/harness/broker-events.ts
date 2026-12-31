import type { RuntimeEvent } from '../../shared/harness/events'

/** Identity, clock and sink shared by request-broker event emitters. */
export interface BrokerEventContext {
  sessionId: string
  now: () => number
  emit: (event: RuntimeEvent) => void
}

function emitTyped(
  context: BrokerEventContext,
  event: { type: RuntimeEvent['type'] } & Record<string, unknown>
): void {
  context.emit({
    sessionId: context.sessionId,
    at: context.now(),
    ...event
  } as unknown as RuntimeEvent)
}

/** Build the input for an `approval.requested` event from broker fields. */
export function approvalRequestInput(
  approvalId: string,
  title: string,
  detail?: string,
  turnId?: string
): { approvalId: string; title: string; detail?: string; turnId?: string } {
  return {
    approvalId,
    title,
    ...(detail ? { detail } : {}),
    ...(turnId ? { turnId } : {})
  }
}

/** Emit an `approval.requested` event for a pending tool approval. */
export function emitApprovalRequested(
  context: BrokerEventContext,
  input: { approvalId: string; title: string; detail?: string; turnId?: string }
): void {
  emitTyped(context, {
    type: 'approval.requested',
    approvalId: input.approvalId,
    title: input.title,
    ...(input.detail ? { detail: input.detail } : {}),
    ...(input.turnId ? { turnId: input.turnId } : {})
  })
}

/** Emit an `approval.answered` event once a pending approval is decided. */
export function emitApprovalAnswered(
  context: BrokerEventContext,
  input: {
    approvalId: string
    decision: 'approved' | 'denied'
    reason?: string
    turnId?: string
  }
): void {
  emitTyped(context, {
    type: 'approval.answered',
    approvalId: input.approvalId,
    decision: input.decision,
    ...(input.reason ? { reason: input.reason } : {}),
    ...(input.turnId ? { turnId: input.turnId } : {})
  })
}

/** Emit a `question.requested` event for one prompt in a clarifying-question group. */
export function emitQuestionRequested(
  context: BrokerEventContext,
  input: { questionId: string; prompt: string; options?: string[]; turnId?: string }
): void {
  emitTyped(context, {
    type: 'question.requested',
    questionId: input.questionId,
    prompt: input.prompt,
    ...(input.options && input.options.length > 0 ? { options: input.options } : {}),
    ...(input.turnId ? { turnId: input.turnId } : {})
  })
}

/** Emit a `question.answered` event once a clarifying prompt receives an answer. */
export function emitQuestionAnswered(
  context: BrokerEventContext,
  input: { questionId: string; answer: string; turnId?: string }
): void {
  emitTyped(context, {
    type: 'question.answered',
    questionId: input.questionId,
    answer: input.answer,
    ...(input.turnId ? { turnId: input.turnId } : {})
  })
}

/** Build the accepted result for a settled approval or question response. */
export function answeredResult(turnId?: string): { accepted: true; turnId?: string } {
  return { accepted: true, ...(turnId ? { turnId } : {}) }
}

/** Emit `approval.answered` and build the broker result for a settled approval. */
export function finishApprovalAnswered(
  context: BrokerEventContext,
  response: { approvalId: string; decision: 'approved' | 'denied'; reason?: string },
  pending: { turnId?: string }
): { accepted: true; turnId?: string } {
  emitApprovalAnswered(context, {
    approvalId: response.approvalId,
    decision: response.decision,
    ...(response.reason ? { reason: response.reason } : {}),
    ...(pending.turnId ? { turnId: pending.turnId } : {})
  })
  return answeredResult(pending.turnId)
}
