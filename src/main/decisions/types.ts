import type { ModelRef } from '../../shared/types'
import type { DecisionAnswer, DecisionUsage } from './answers'

/** When to use: classifying why a decision call or guard stopped. */
export type DecisionFailureCode =
  | 'NOT_CONFIGURED'
  | 'BAD_REQUEST'
  | 'UPSTREAM_ERROR'
  | 'TIMEOUT'
  | 'NO_DECISION'
  | 'HUMAN_REQUIRED'

/**
 * When to use: offering a fixed set of labelled options, such as which next
 * operation or which component to act on. Option order is preserved.
 */
export interface DecisionChoiceQuestion {
  type: 'choice'
  instructions: string
  /** Option value -> one-line description; values must be unique keys. */
  criteria: Record<string, string>
}

/** When to use: a yes/no question; `noul` is accepted as TypeSafe's alias of `predicate`. */
export interface DecisionPredicateQuestion {
  type: 'predicate' | 'noul'
  instructions: string
  criteria?: { true?: string; false?: string }
}

/** When to use: asking for a graded score over named levels. */
export interface DecisionScoreQuestion {
  type: 'score'
  instructions: string
  levels: Array<{ label: string; description?: string }>
}

/** When to use: one typed question in a universal decision request. */
export type DecisionQuestion =
  | DecisionChoiceQuestion
  | DecisionPredicateQuestion
  | DecisionScoreQuestion

/** When to use: the questions of one decision, keyed by the answer id the caller reads. */
export type DecisionQuestions = Record<string, DecisionQuestion>

/** When to use: supplying model input as text, JSON state or a file block. */
export type DecisionInput =
  | { type: 'text'; text: string }
  | { type: 'json'; value: unknown }
  | { type: 'file'; data: string; mime: string; name?: string }

/** When to use: reading the typed failure of a decision call that did not answer. */
export interface DecisionError {
  code: DecisionFailureCode
  message: string
  hint?: string
}

/** When to use: the raw result of DecisionService.decide; inspect ok before reading answers. */
export interface DecisionResult {
  ok: boolean
  protocol: 'opencode'
  model?: ModelRef
  answers?: Record<string, DecisionAnswer>
  usage?: DecisionUsage
  latencyMs: number
  error?: DecisionError
}

/** When to use: a boundary that stops a decision before any model is asked, such as a CAPTCHA. */
export interface DecisionGate {
  kind: 'age_verification' | 'captcha'
  reason: string
  evidence?: string[]
}

/** When to use: calling DecisionService.decide for any feature that needs a typed choice. */
export interface DecisionRequest {
  /** State the questions are about; a string is sent as text, anything else as JSON. */
  state?: unknown
  /** Extra input blocks, appended after state. */
  input?: DecisionInput[]
  /** Typed questions keyed by stable answer name. */
  questions: DecisionQuestions
  /** Extra model-facing instructions appended after the state and input. */
  instructions?: string
  /** Preferred model; omit to use the service's free-first cascade. */
  model?: ModelRef
  /** Per-call deadline in milliseconds (default 30000, clamped 100..120000). */
  timeoutMs?: number
  /** Caller label for diagnostics, such as "browser.drive". */
  purpose?: string
}

/** When to use: naming the question and option a deterministic validator rejected. */
export interface GuardRejection {
  question: string
  option: string
  reason: string
}

/** When to use: checking answers deterministically before they are accepted or eliminated. */
export type DecisionValidator = (
  answers: Record<string, DecisionAnswer>,
  guard: unknown,
  questions: DecisionQuestions
) => GuardRejection[]

/** When to use: stopping on a sensitive boundary before paying for a model call. */
export type DecisionPrecheck = (request: DecisionRequest) => DecisionGate | null

/** When to use: reading a guarded decision; accepted is true only when the validator agreed. */
export interface GuardedDecision {
  ok: boolean
  accepted: boolean
  model?: ModelRef
  answers?: Record<string, DecisionAnswer>
  attempts: number
  removed: Record<string, string[]>
  rejections: GuardRejection[]
  reasons: string[]
  /** True when every candidate was eliminated without an acceptable answer. */
  exhausted?: boolean
  /** Who should decide next when the guard did not accept an answer. */
  fallback?: 'agent' | 'human'
  /** Present when a precheck boundary stopped the call before the model. */
  gate?: DecisionGate['kind']
  latencyMs: number
  error?: DecisionError
}

/** When to use: running a guarded decision with a caller validator and retry budget. */
export interface GuardedDecisionRequest extends DecisionRequest {
  /** Opaque policy data passed to the validator, such as a confidence floor. */
  guard?: unknown
  /** Deterministic answer check; omit to accept the model's answers as they are. */
  validate?: DecisionValidator
  /** Boundary check run before any model call. */
  precheck?: DecisionPrecheck
  /** Model calls allowed, first included (default 1, clamped 1..5). */
  maxAttempts?: number
}
