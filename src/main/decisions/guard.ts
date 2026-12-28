import type {
  DecisionError,
  DecisionGate,
  DecisionQuestions,
  DecisionResult,
  DecisionValidator,
  GuardRejection,
  GuardedDecision
} from './types'

/** When to use: the inputs to one guarded decision loop; the service supplies ask and clock. */
export interface GuardDecisionDeps {
  ask(questions: DecisionQuestions): Promise<DecisionResult>
  questions: DecisionQuestions
  guard?: unknown
  validate?: DecisionValidator
  maxAttempts?: number
  started: number
  now: () => number
}

function clampAttempts(value: unknown): number {
  const number = Math.floor(Number(value ?? 1))
  if (!Number.isFinite(number)) return 1
  return Math.max(1, Math.min(number, 5))
}

function cloneQuestions(questions: DecisionQuestions): DecisionQuestions {
  return JSON.parse(JSON.stringify(questions)) as DecisionQuestions
}

function accepted(
  result: DecisionResult,
  attempt: number,
  removed: Record<string, string[]>,
  rejections: GuardRejection[],
  reasons: string[],
  latencyMs: number
): GuardedDecision {
  return {
    ok: true,
    accepted: true,
    model: result.model,
    answers: result.answers ?? {},
    attempts: attempt,
    removed,
    rejections,
    reasons,
    latencyMs
  }
}

function failure(
  error: DecisionError | undefined,
  attempt: number,
  removed: Record<string, string[]>,
  rejections: GuardRejection[],
  reasons: string[],
  latencyMs: number
): GuardedDecision {
  return {
    ok: false,
    accepted: false,
    attempts: attempt,
    removed,
    rejections,
    reasons: [...reasons, error?.message ?? 'The decision call failed.'],
    latencyMs,
    ...(error ? { error } : {})
  }
}

function exhausted(
  result: DecisionResult | undefined,
  attempt: number,
  removed: Record<string, string[]>,
  rejections: GuardRejection[],
  reasons: string[],
  message: string,
  latencyMs: number
): GuardedDecision {
  return {
    ok: Boolean(result?.ok),
    accepted: false,
    exhausted: true,
    fallback: 'agent',
    model: result?.model,
    answers: result?.answers,
    attempts: attempt,
    removed,
    rejections,
    reasons: [...reasons, message],
    latencyMs
  }
}

function eliminate(
  rejections: GuardRejection[],
  questions: DecisionQuestions,
  removed: Record<string, string[]>,
  reasons: string[]
): string | null {
  for (const rejection of rejections) {
    if (!reasons.includes(rejection.reason)) reasons.push(rejection.reason)
    const question = questions[rejection.question]
    const criteria = question?.type === 'choice' ? question.criteria : undefined
    const already = removed[rejection.question]?.includes(rejection.option)
    if (!criteria || (!already && !Object.prototype.hasOwnProperty.call(criteria, rejection.option))) {
      return `cannot eliminate option "${rejection.option}" from question "${rejection.question}"`
    }
    if (already) continue
    delete criteria[rejection.option]
    ;(removed[rejection.question] ??= []).push(rejection.option)
    if (!Object.keys(criteria).length) {
      return `every option for question "${rejection.question}" was eliminated`
    }
  }
  return null
}

/** When to use: a precheck boundary (CAPTCHA or age wall) stopping a guarded decision for a human. */
export function gateDecision(gate: DecisionGate, latencyMs: number): GuardedDecision {
  const hint = gate.evidence?.length ? `Matched: ${gate.evidence.join(' | ')}` : undefined
  return {
    ok: false,
    accepted: false,
    attempts: 0,
    removed: {},
    rejections: [],
    reasons: [gate.reason, ...(hint ? [hint] : [])],
    fallback: 'human',
    gate: gate.kind,
    latencyMs,
    error: {
      code: 'HUMAN_REQUIRED',
      message: gate.reason,
      ...(hint ? { hint } : {})
    }
  }
}

/**
 * When to use: asking a decision and removing each option a deterministic
 * validator rejects, retrying with the reduced option set up to maxAttempts.
 */
export async function runGuardedDecision(deps: GuardDecisionDeps): Promise<GuardedDecision> {
  const maxAttempts = clampAttempts(deps.maxAttempts)
  const questions = cloneQuestions(deps.questions)
  const removed: Record<string, string[]> = {}
  const rejections: GuardRejection[] = []
  const reasons: string[] = []
  let last: DecisionResult | undefined

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = await deps.ask(questions)
    const latencyMs = deps.now() - deps.started
    last = result
    if (!result.ok) {
      return failure(result.error, attempt, removed, rejections, reasons, latencyMs)
    }
    const answers = result.answers ?? {}
    const verdict = deps.validate ? deps.validate(answers, deps.guard, questions) : []
    if (!verdict.length) return accepted(result, attempt, removed, rejections, reasons, latencyMs)

    rejections.push(...verdict)
    const problem = eliminate(verdict, questions, removed, reasons)
    if (problem) {
      return exhausted(result, attempt, removed, rejections, reasons, problem, latencyMs)
    }
  }

  const latencyMs = deps.now() - deps.started
  return exhausted(
    last,
    maxAttempts,
    removed,
    rejections,
    reasons,
    `${maxAttempts} attempt(s) produced no acceptable answer`,
    latencyMs
  )
}
