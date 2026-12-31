/** Outcome recorded when a runtime turn settles. */
export type RuntimeTurnOutcome = 'completed' | 'failed' | 'canceled' | 'interrupted'

/** Fields present on every normalized runtime event. */
export interface RuntimeEventBase {
  sessionId: string
  turnId?: string
  at: number
  /** Parent tool call id when this event was forwarded from a subagent. */
  parentCallId?: string
  /** Optional raw provider event for diagnostics; consumers must not require it. */
  native?: unknown
}

/** Normalized event stream emitted by every harness adapter. */
export type RuntimeEvent =
  | (RuntimeEventBase & { type: 'turn.started'; turnId: string; input?: string })
  | (RuntimeEventBase & { type: 'turn.ended'; turnId: string; outcome: RuntimeTurnOutcome })
  | (RuntimeEventBase & { type: 'text.delta'; turnId?: string; delta: string })
  | (RuntimeEventBase & { type: 'reasoning.delta'; turnId?: string; delta: string })
  | (RuntimeEventBase & {
      type: 'tool.call'
      turnId?: string
      callId: string
      name: string
      input?: unknown
    })
  | (RuntimeEventBase & {
      type: 'tool.update'
      turnId?: string
      callId: string
      name?: string
      detail?: string
    })
  | (RuntimeEventBase & {
      type: 'tool.result'
      turnId?: string
      callId: string
      name?: string
      output?: unknown
      isError?: boolean
    })
  | (RuntimeEventBase & {
      type: 'approval.requested'
      turnId?: string
      approvalId: string
      title: string
      detail?: string
    })
  | (RuntimeEventBase & {
      type: 'approval.answered'
      turnId?: string
      approvalId: string
      decision: 'approved' | 'denied'
      reason?: string
    })
  | (RuntimeEventBase & {
      type: 'question.requested'
      turnId?: string
      questionId: string
      prompt: string
      options?: string[]
    })
  | (RuntimeEventBase & {
      type: 'question.answered'
      turnId?: string
      questionId: string
      answer: string
    })
  | (RuntimeEventBase & {
      type: 'plan.updated'
      turnId?: string
      steps: Array<{ id: string; title: string; status: 'pending' | 'active' | 'done' }>
    })
  | (RuntimeEventBase & { type: 'diff.updated'; turnId?: string; diff: string })
  | (RuntimeEventBase & {
      type: 'usage'
      turnId?: string
      inputTokens?: number
      outputTokens?: number
      cachedTokens?: number
      cost?: number
      /** Context tokens currently used, when the runtime reports occupancy. */
      contextUsed?: number
      /** Context window size, when the runtime reports occupancy. */
      contextSize?: number
    })
  | (RuntimeEventBase & { type: 'compaction'; turnId?: string; summary?: string })
  | (RuntimeEventBase & {
      type: 'rate.limit'
      status: 'allowed' | 'warning' | 'rejected'
      rateLimitType?: string
      utilization?: number
      resetsAt?: number
    })
  | (RuntimeEventBase & {
      type: 'subagent.started'
      callId: string
      name?: string
      prompt?: string
    })
  | (RuntimeEventBase & { type: 'subagent.ended'; callId: string; isError?: boolean })
  | (RuntimeEventBase & {
      type: 'diagnostics'
      turnId?: string
      level: 'info' | 'warn' | 'error'
      message: string
      code?: string
    })
  | (RuntimeEventBase & {
      type: 'error'
      turnId?: string
      message: string
      code?: string
      fatal?: boolean
    })
