import { describe, expect, it, vi } from 'vitest'
import { DecisionCallError } from './errors'
import type { DecisionTransport, DecisionTransportCall } from './port'
import { DecisionService } from './service'
import type { DecisionAnswer } from './answers'
import type { DecisionQuestions, DecisionValidator } from './types'

const MODEL_A = { providerID: 'opencode', id: 'jev-free' }
const MODEL_B = { providerID: 'opencode', id: 'jev-paid' }

const QUESTIONS: DecisionQuestions = {
  pick: { type: 'choice', instructions: 'Pick one', criteria: { a: 'A', b: 'B' } }
}

function choice(name: string, value: string, confidence = 0.9): DecisionAnswer {
  return {
    type: 'choice',
    name,
    choice: value,
    probabilities: [{ value, probability: confidence }],
    confidence
  }
}

function serviceWith(
  ask: (call: DecisionTransportCall) => Promise<{ answers: Record<string, DecisionAnswer>; usage?: { input?: number } }>,
  options: { models?: typeof MODEL_A[]; now?: () => number; timeoutMs?: number } = {}
): { service: DecisionService; ask: ReturnType<typeof vi.fn> } {
  const mock = vi.fn(ask)
  const transport: DecisionTransport = {
    ask: mock,
    listModels: vi.fn(async () => [
      {
        providerID: 'opencode',
        id: 'jev-free',
        name: 'Jev Free',
        type: 'decision'
      }
    ])
  }
  return {
    service: new DecisionService({
      transport,
      models: options.models ?? [MODEL_A, MODEL_B],
      ...(options.now ? { now: options.now } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {})
    }),
    ask: mock
  }
}

describe('DecisionService.decide', () => {
  it('sends typed questions to the first model and wraps answers, usage and latency', async () => {
    let time = 10
    const { service, ask } = serviceWith(
      async () => {
        time += 25
        return { answers: { pick: choice('pick', 'b') }, usage: { input: 12 } }
      },
      { now: () => time }
    )
    const result = await service.decide({ state: 'page', questions: QUESTIONS })
    expect(ask).toHaveBeenCalledWith({
      model: MODEL_A,
      input: [{ type: 'text', text: 'page' }],
      questions: QUESTIONS,
      signal: expect.any(AbortSignal)
    })
    expect(result).toEqual({
      ok: true,
      protocol: 'opencode',
      model: MODEL_A,
      answers: { pick: choice('pick', 'b') },
      usage: { input: 12 },
      latencyMs: 25
    })
  })

  it('falls through a free-first cascade when a model is unavailable', async () => {
    const { service, ask } = serviceWith(async (call) => {
      if (call.model.id === MODEL_A.id) {
        throw new DecisionCallError('UPSTREAM_ERROR', 'Model not found: opencode/jev-free')
      }
      return { answers: { pick: choice('pick', 'a') } }
    })
    const result = await service.decide({ state: 'page', questions: QUESTIONS })
    expect(ask.mock.calls.map(([call]) => call.model)).toEqual([MODEL_A, MODEL_B])
    expect(result).toMatchObject({ ok: true, model: MODEL_B })
  })

  it('tries only the requested model when one is named', async () => {
    const { service, ask } = serviceWith(async () => ({ answers: { pick: choice('pick', 'a') } }))
    const result = await service.decide({ state: 'page', questions: QUESTIONS, model: MODEL_B })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]?.[0].model).toEqual(MODEL_B)
    expect(result.model).toEqual(MODEL_B)
  })

  it('returns TIMEOUT when the model does not answer inside the deadline', async () => {
    const { service, ask } = serviceWith(
      (call) =>
        new Promise((_, reject) => {
          call.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        }),
      { timeoutMs: 100 }
    )
    const result = await service.decide({ state: 'page', questions: QUESTIONS })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } })
  })

  it('combines failures from every model and keeps NOT_CONFIGURED when none is usable', async () => {
    const unavailable = serviceWith(async () => {
      throw new DecisionCallError('UPSTREAM_ERROR', 'Model not found')
    })
    const failed = await unavailable.service.decide({ state: 'page', questions: QUESTIONS })
    expect(failed).toMatchObject({
      ok: false,
      error: { code: 'UPSTREAM_ERROR', message: expect.stringContaining('All decision models failed') }
    })

    const unconfigured = serviceWith(async () => {
      throw new DecisionCallError('NOT_CONFIGURED', 'Could not connect to the OpenCode service.', 'Start it')
    })
    const missing = await unconfigured.service.decide({ state: 'page', questions: QUESTIONS })
    expect(missing).toMatchObject({
      ok: false,
      error: { code: 'NOT_CONFIGURED', hint: 'Start it' }
    })
  })

  it('rejects an invalid request with BAD_REQUEST before touching the transport', async () => {
    const { service, ask } = serviceWith(async () => ({ answers: { pick: choice('pick', 'a') } }))
    const result = await service.decide({
      state: 'page',
      questions: { pick: { type: 'choice', instructions: 'Pick', criteria: {} } }
    })
    expect(result).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } })
    expect(ask).not.toHaveBeenCalled()
  })

  it('lists decision-capable models through the transport', async () => {
    const { service } = serviceWith(async () => ({ answers: { pick: choice('pick', 'a') } }))
    await expect(service.listModels()).resolves.toMatchObject([
      { providerID: 'opencode', id: 'jev-free', type: 'decision' }
    ])
  })
})

describe('DecisionService.decideGuarded', () => {
  const rejectA: DecisionValidator = (answers, guard, questions) => {
    const answer = answers.pick
    if (answer?.type === 'choice' && answer.choice === (guard as { reject: string }).reject) {
      expect(Object.keys(questions.pick && (questions.pick as { criteria: Record<string, string> }).criteria)).toContain(answer.choice)
      return [{ question: 'pick', option: String(answer.choice), reason: 'rejected a' }]
    }
    return []
  }

  it('stops on a precheck gate before any model call', async () => {
    const { service, ask } = serviceWith(async () => ({ answers: { pick: choice('pick', 'a') } }))
    const result = await service.decideGuarded({
      state: 'captcha page',
      questions: QUESTIONS,
      precheck: () => ({ kind: 'captcha', reason: 'Verify you are human', evidence: ['Verify'] })
    })
    expect(ask).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      ok: false,
      accepted: false,
      fallback: 'human',
      gate: 'captcha',
      reasons: ['Verify you are human', 'Matched: Verify'],
      error: { code: 'HUMAN_REQUIRED' }
    })
  })

  it('eliminates a rejected option and accepts the next attempt', async () => {
    const { service, ask } = serviceWith(async (call) => {
      const criteria = (call.questions.pick as { criteria: Record<string, string> }).criteria
      return { answers: { pick: choice('pick', Object.keys(criteria)[0] ?? 'a') } }
    })
    const result = await service.decideGuarded({
      state: 'page',
      questions: QUESTIONS,
      guard: { reject: 'a' },
      validate: rejectA,
      maxAttempts: 2
    })
    expect(ask).toHaveBeenCalledTimes(2)
    const second = ask.mock.calls[1]?.[0].questions.pick as { criteria: Record<string, string> }
    expect(Object.keys(second.criteria)).toEqual(['b'])
    expect(result).toMatchObject({
      ok: true,
      accepted: true,
      attempts: 2,
      removed: { pick: ['a'] },
      answers: { pick: choice('pick', 'b') }
    })
    expect(result.reasons).toEqual(['rejected a'])
  })

  it('stops as exhausted when a rejected option was the last one', async () => {
    const { service } = serviceWith(async () => ({ answers: { pick: choice('pick', 'a') } }))
    const result = await service.decideGuarded({
      state: 'page',
      questions: {
        pick: { type: 'choice', instructions: 'Pick one', criteria: { a: 'A' } }
      },
      guard: { reject: 'a' },
      validate: rejectA,
      maxAttempts: 3
    })
    expect(result).toMatchObject({
      ok: true,
      accepted: false,
      exhausted: true,
      fallback: 'agent',
      attempts: 1,
      removed: { pick: ['a'] }
    })
    expect(result.reasons).toContain('every option for question "pick" was eliminated')
  })

  it('accepts without a validator and surfaces a terminal model failure', async () => {
    const accepted = await serviceWith(async () => ({
      answers: { pick: choice('pick', 'a') }
    })).service.decideGuarded({ state: 'page', questions: QUESTIONS })
    expect(accepted).toMatchObject({ ok: true, accepted: true, attempts: 1 })

    const failed = await serviceWith(async () => {
      throw new DecisionCallError('UPSTREAM_ERROR', 'Model down')
    }).service.decideGuarded({ state: 'page', questions: QUESTIONS })
    expect(failed).toMatchObject({
      ok: false,
      accepted: false,
      attempts: 1,
      error: { code: 'UPSTREAM_ERROR', message: expect.stringContaining('Model down') }
    })
  })
})
