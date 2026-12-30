import type { DriveDecisionRequest } from '@hyperbolictonic/hypagon-agent'
import type { Primitives } from '@hyperbolictonic/hypagon-browser'
import { describe, expect, it, vi } from 'vitest'
import type { DecisionAnswer } from '../decisions/answers'
import type { DecisionTransport } from '../decisions/port'
import { DecisionService } from '../decisions/service'
import { createDriveDecider, runDriveTask } from './drive'
import type { DriveGuard } from './drive-guard'

function choice(name: string, value: string, confidence = 0.9): DecisionAnswer {
  return {
    type: 'choice',
    name,
    choice: value,
    probabilities: [{ value, probability: confidence }],
    confidence
  }
}

function predicate(name: string, probability: number): DecisionAnswer {
  return { type: 'predicate', name, probability, answer: probability >= 0.5 }
}

function fakePrimitives(text = 'Example page'): {
  primitives: Primitives
  observe: ReturnType<typeof vi.fn>
  act: ReturnType<typeof vi.fn>
  waitFor: ReturnType<typeof vi.fn>
} {
  const observe = vi.fn(async (opts: { as?: string }) =>
    opts.as === 'components'
      ? {
          components: [{ id: 1, role: 'button', name: 'Go', actions: ['click'], state: [] }],
          url: 'https://example.test/',
          title: 'Example'
        }
      : { as: 'text', text }
  )
  const act = vi.fn(async () => ({ ok: true, delta: { urlChanged: false } }))
  const waitFor = vi.fn(async () => ({ ok: true }))
  return {
    primitives: { observe, act, waitFor } as unknown as Primitives,
    observe,
    act,
    waitFor
  }
}

const QUESTIONS: DriveDecisionRequest['questions'] = {
  operation: {
    type: 'choice',
    instructions: 'What next?',
    criteria: { click: 'Click', done: 'Done', blocked: 'Blocked' }
  },
  done: { type: 'predicate', instructions: 'Done?' },
  click_target: { type: 'choice', instructions: 'Click target?', criteria: { '1': 'button: Go' } }
}

const GUARD: DriveGuard = {
  threshold: 0.45,
  components: [{ id: 1, actions: ['click'], name: 'Go' }]
}

describe('createDriveDecider', () => {
  it('forwards the drive request and runs the drive validator and precheck', async () => {
    const decideGuarded = vi.fn(async (request: unknown) => {
      void request
      return {
        ok: true,
        accepted: true,
        answers: { operation: choice('operation', 'done') },
        attempts: 1,
        removed: {},
        rejections: [],
        reasons: [],
        latencyMs: 3
      }
    })
    const decider = createDriveDecider({ decideGuarded })
    const request: DriveDecisionRequest = {
      state: 'Goal: finish',
      questions: QUESTIONS,
      guard: GUARD,
      maxAttempts: 2,
      pageUrl: 'https://example.test/',
      elements: [],
      history: []
    }
    const result = await decider(request)
    expect(result).toMatchObject({ ok: true, accepted: true })
    const passed = decideGuarded.mock.calls[0]?.[0] as unknown as {
      state: string
      questions: unknown
      guard: unknown
      maxAttempts: number
      purpose: string
      validate: (
        answers: Record<string, DecisionAnswer>,
        guard: unknown,
        questions: unknown
      ) => unknown[]
      precheck: () => unknown
    }
    expect(passed.state).toBe('Goal: finish')
    expect(passed.questions).toEqual(QUESTIONS)
    expect(passed.guard).toEqual(GUARD)
    expect(passed.maxAttempts).toBe(2)
    expect(passed.purpose).toBe('browser.drive')
    expect(passed.precheck()).toBeNull()
    expect(
      passed.validate(
        { operation: choice('operation', 'click'), click_target: choice('click_target', '1') },
        GUARD,
        QUESTIONS
      )
    ).toEqual([])
  })

  it('stops on a sensitive gate before the model is asked', async () => {
    const ask = vi.fn(async () => ({ answers: {} }))
    const transport: DecisionTransport = { ask, listModels: vi.fn(async () => []) }
    const service = new DecisionService({ transport })
    const { primitives } = fakePrimitives('Please verify that you are human to continue')
    const result = await runDriveTask(primitives, { goal: 'Sign in', maxSteps: 3 }, service)
    expect(ask).not.toHaveBeenCalled()
    expect(result).toMatchObject({ status: 'human_required', gate: 'captcha' })
  })
})

describe('runDriveTask', () => {
  it('clicks through one decision then stops when the model reports done', async () => {
    const answers: Array<Record<string, DecisionAnswer>> = [
      {
        operation: choice('operation', 'click'),
        click_target: choice('click_target', '1'),
        done: predicate('done', 0.1)
      },
      { operation: choice('operation', 'done'), done: predicate('done', 0.95) }
    ]
    let call = 0
    const ask = vi.fn(async (): Promise<{ answers: Record<string, DecisionAnswer> }> => ({
      answers: answers[Math.min(call++, answers.length - 1)] ?? {}
    }))
    const service = new DecisionService({
      transport: { ask, listModels: vi.fn(async () => []) }
    })
    const { primitives, act } = fakePrimitives()
    const result = await runDriveTask(primitives, { goal: 'Press Go', maxSteps: 5 }, service)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(act).toHaveBeenCalledWith({
      markId: 1,
      action: 'click',
      text: undefined,
      clearFirst: false
    })
    expect(result).toMatchObject({
      status: 'done',
      goal: 'Press Go',
      steps: [{ step: 1, operation: 'click', target: 1, ok: true }]
    })
  })

  it('returns blocked before starting when the user already controls the browser', async () => {
    const ask = vi.fn(async () => ({ answers: {} }))
    const service = new DecisionService({
      transport: { ask, listModels: vi.fn(async () => []) }
    })
    const { primitives, observe, act } = fakePrimitives()
    const result = await runDriveTask(
      primitives,
      { goal: 'Press Go', maxSteps: 3 },
      service,
      () => true
    )
    expect(result).toMatchObject({
      status: 'blocked',
      goal: 'Press Go',
      steps: []
    })
    expect(result.message).toMatch(/took over/i)
    expect(ask).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    expect(act).not.toHaveBeenCalled()
  })

  it('stops before asking the decision model when takeover lands after observe', async () => {
    let takenOver = false
    const ask = vi.fn(async () => ({ answers: {} }))
    const service = new DecisionService({
      transport: { ask, listModels: vi.fn(async () => []) }
    })
    const fake = fakePrimitives()
    const observe = vi.fn(async (opts: { as?: string }) => {
      const real = fake.observe as unknown as (input: { as?: string }) => Promise<unknown>
      const result = await real(opts)
      takenOver = true
      return result
    })
    const primitives = { ...fake.primitives, observe } as unknown as Primitives
    const result = await runDriveTask(
      primitives,
      { goal: 'Press Go', maxSteps: 3 },
      service,
      () => takenOver
    )
    expect(result).toMatchObject({ status: 'blocked', goal: 'Press Go', steps: [] })
    expect(observe).toHaveBeenCalledTimes(1)
    expect(ask).not.toHaveBeenCalled()
    expect(fake.act).not.toHaveBeenCalled()
  })

  it('returns blocked when takeover lands during a decision that reports done', async () => {
    let takenOver = false
    const ask = vi.fn(async () => {
      takenOver = true
      return {
        answers: {
          operation: choice('operation', 'done'),
          done: predicate('done', 0.95)
        }
      }
    })
    const service = new DecisionService({
      transport: { ask, listModels: vi.fn(async () => []) }
    })
    const { primitives, act } = fakePrimitives()
    const result = await runDriveTask(
      primitives,
      { goal: 'Press Go', maxSteps: 3 },
      service,
      () => takenOver
    )
    expect(result).toMatchObject({ status: 'blocked', goal: 'Press Go', steps: [] })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(act).not.toHaveBeenCalled()
  })

  it('stops the loop with blocked when the user takes over mid-drive', async () => {
    let takenOver = false
    const ask = vi.fn(async () => {
      takenOver = true
      return {
        answers: {
          operation: choice('operation', 'click'),
          click_target: choice('click_target', '1'),
          done: predicate('done', 0.1)
        }
      }
    })
    const service = new DecisionService({
      transport: { ask, listModels: vi.fn(async () => []) }
    })
    const { primitives, observe, act } = fakePrimitives()
    const result = await runDriveTask(
      primitives,
      { goal: 'Press Go', maxSteps: 5 },
      service,
      () => takenOver
    )
    expect(result).toMatchObject({ status: 'blocked', goal: 'Press Go', steps: [] })
    expect(observe).toHaveBeenCalled()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(act).not.toHaveBeenCalled()
  })

  it('returns needs_input when a type step has no supplied value', async () => {
    let call = 0
    const ask = vi.fn(async (): Promise<{ answers: Record<string, DecisionAnswer> }> => ({
      answers:
        call++ === 0
          ? {
              operation: choice('operation', 'type_text'),
              type_text_target: choice('type_text_target', '2')
            }
          : {}
    }))
    const service = new DecisionService({
      transport: { ask, listModels: vi.fn(async () => []) }
    })
    const observe = vi.fn(async (opts: { as?: string }) =>
      opts.as === 'components'
        ? {
            components: [{ id: 2, role: 'textbox', name: 'Email', actions: ['type'], state: [] }],
            url: 'https://example.test/',
            title: 'Example'
          }
        : { as: 'text', text: '' }
    )
    const waitFor = vi.fn(async () => ({ ok: true }))
    const primitives = {
      observe,
      act: vi.fn(async () => ({ ok: true, delta: {} })),
      waitFor
    } as unknown as Primitives
    const result = await runDriveTask(primitives, { goal: 'Enter an email', maxSteps: 2 }, service)
    expect(result).toMatchObject({
      status: 'needs_input',
      field: { id: 2, name: 'Email', tag: undefined }
    })
  })
})
