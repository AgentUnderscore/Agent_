import type { ModelOption, ModelRef } from '../../shared/types'
import { DecisionCallError } from './errors'
import { gateDecision, runGuardedDecision } from './guard'
import type { DecisionTransport } from './port'
import { buildDecisionInput, toWireQuestions } from './questions'
import type {
  DecisionError,
  DecisionInput,
  DecisionQuestions,
  DecisionRequest,
  DecisionResult,
  GuardedDecision,
  GuardedDecisionRequest
} from './types'

/** When to use: the free-first decision model cascade used when a request names no model. */
export const DEFAULT_DECISION_MODELS: readonly ModelRef[] = [
  { providerID: 'opencode', id: 'jev-1.13-free' },
  { providerID: 'opencode', id: 'jev-1.16' }
]

const DEFAULT_TIMEOUT_MS = 30_000

/** When to use: constructing the app's one DecisionService, or faking its transport in tests. */
export interface DecisionServiceDeps {
  transport: DecisionTransport
  /** Model cascade used when a request names no model; free-first by default. */
  models?: readonly ModelRef[]
  timeoutMs?: number
  now?: () => number
}

interface PreparedDecision {
  input: DecisionInput[]
  questions: DecisionQuestions
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function errorOf(error: unknown): DecisionError {
  if (error instanceof DecisionCallError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.hint ? { hint: error.hint } : {})
    }
  }
  return { code: 'UPSTREAM_ERROR', message: messageOf(error) }
}

function timeoutFor(value: number | undefined, fallback: number): number {
  const raw = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : fallback
  return Math.max(100, Math.min(raw, 120_000))
}

function prepareDecision(request: DecisionRequest): PreparedDecision {
  const input = buildDecisionInput(request)
  toWireQuestions(request.questions)
  return { input, questions: request.questions }
}

function failed(error: DecisionError, latencyMs: number): DecisionResult {
  return { ok: false, protocol: 'opencode', latencyMs, error }
}

function combineFailures(failures: DecisionError[], latencyMs: number): DecisionResult {
  if (!failures.length) {
    return failed({ code: 'NOT_CONFIGURED', message: 'No decision model is configured.' }, latencyMs)
  }
  const last =
    [...failures].reverse().find((item) => item.code !== 'NOT_CONFIGURED') ??
    failures[failures.length - 1]
  const message =
    failures.length === 1
      ? last.message
      : `All decision models failed: ${failures.map((item) => item.message).join(' | ')}`.slice(
          0,
          1000
        )
  return failed(
    { code: last.code, message, ...(last.hint ? { hint: last.hint } : {}) },
    latencyMs
  )
}

function baseRequest(request: GuardedDecisionRequest): DecisionRequest {
  return {
    ...(request.state !== undefined ? { state: request.state } : {}),
    ...(request.input !== undefined ? { input: request.input } : {}),
    questions: request.questions,
    ...(request.instructions !== undefined ? { instructions: request.instructions } : {}),
    ...(request.model !== undefined ? { model: request.model } : {}),
    ...(request.timeoutMs !== undefined ? { timeoutMs: request.timeoutMs } : {}),
    ...(request.purpose !== undefined ? { purpose: request.purpose } : {})
  }
}

/**
 * When to use: the one main-process entry point for decision models. Any
 * feature asks typed questions, gets normalized answers or a typed failure,
 * and never talks to OpenCode's decision endpoint or a provider directly.
 */
export class DecisionService {
  private readonly models: readonly ModelRef[]
  private readonly timeoutMs: number
  private readonly now: () => number

  constructor(private readonly deps: DecisionServiceDeps) {
    this.models = deps.models?.length ? deps.models : DEFAULT_DECISION_MODELS
    this.timeoutMs = timeoutFor(deps.timeoutMs, DEFAULT_TIMEOUT_MS)
    this.now = deps.now ?? (() => Date.now())
  }

  /** Decision-capable models the signed-in OpenCode service currently reports. */
  listModels(): Promise<ModelOption[]> {
    return this.deps.transport.listModels()
  }

  /** Ask one typed decision; failures become typed results instead of throws. */
  async decide(request: DecisionRequest): Promise<DecisionResult> {
    const started = this.now()
    let prepared: PreparedDecision
    try {
      prepared = prepareDecision(request)
    } catch (error) {
      return failed(errorOf(error), this.now() - started)
    }
    const models = request.model ? [request.model] : this.models
    if (!models.length) {
      return failed(
        {
          code: 'NOT_CONFIGURED',
          message: 'No decision models are configured.',
          hint: 'Sign in to OpenCode or pass a model.'
        },
        this.now() - started
      )
    }
    const timeoutMs = timeoutFor(request.timeoutMs, this.timeoutMs)
    const failures: DecisionError[] = []
    for (const model of models) {
      const outcome = await this.askModel(model, prepared, timeoutMs)
      if (outcome.ok) {
        return { ...outcome, model, latencyMs: this.now() - started }
      }
      const error = outcome.error ?? {
        code: 'UPSTREAM_ERROR' as const,
        message: 'The decision call failed.'
      }
      failures.push(error)
      if (error.code === 'TIMEOUT' || error.code === 'BAD_REQUEST') break
    }
    return combineFailures(failures, this.now() - started)
  }

  /** Ask with a deterministic validator that eliminates rejected options and retries. */
  async decideGuarded(request: GuardedDecisionRequest): Promise<GuardedDecision> {
    const started = this.now()
    if (request.precheck) {
      const gate = request.precheck(request)
      if (gate) return gateDecision(gate, this.now() - started)
    }
    const base = baseRequest(request)
    return runGuardedDecision({
      ask: (questions) => this.decide({ ...base, questions }),
      questions: request.questions,
      guard: request.guard,
      validate: request.validate,
      maxAttempts: request.maxAttempts,
      started,
      now: this.now
    })
  }

  /** Call one model under an abort deadline and map its outcome to a DecisionResult. */
  private async askModel(
    model: ModelRef,
    prepared: PreparedDecision,
    timeoutMs: number
  ): Promise<DecisionResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    timer.unref?.()
    try {
      const result = await this.deps.transport.ask({
        model,
        input: prepared.input,
        questions: prepared.questions,
        signal: controller.signal
      })
      return {
        ok: true,
        protocol: 'opencode',
        answers: result.answers,
        ...(result.usage ? { usage: result.usage } : {}),
        latencyMs: 0
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return failed(
          {
            code: 'TIMEOUT',
            message: `Decision model did not answer within ${timeoutMs} ms.`
          },
          0
        )
      }
      return failed(errorOf(error), 0)
    } finally {
      clearTimeout(timer)
    }
  }
}
