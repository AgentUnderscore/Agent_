import { describe, expect, it } from 'vitest'
import {
  buildDecisionInput,
  normalizeDecisionAnswers,
  toWireQuestions
} from './questions'
import type { DecisionQuestions } from './types'

describe('buildDecisionInput', () => {
  it('turns state, input and instructions into ordered blocks', () => {
    expect(buildDecisionInput({ state: { job: 'x' } })).toEqual([
      { type: 'json', value: { job: 'x' } }
    ])
    expect(
      buildDecisionInput({
        state: 'page text',
        input: [{ type: 'json', value: { id: 1 } }],
        instructions: 'Pick one.'
      })
    ).toEqual([
      { type: 'text', text: 'page text' },
      { type: 'json', value: { id: 1 } },
      { type: 'text', text: 'Pick one.' }
    ])
  })

  it('rejects empty or malformed input blocks', () => {
    expect(() => buildDecisionInput({})).toThrow(/state, input or instructions/)
    expect(() => buildDecisionInput({ input: [{ type: 'text', text: 1 } as never] })).toThrow(
      /string "text"/
    )
    expect(() => buildDecisionInput({ input: 'nope' as never })).toThrow(/must be an array/)
    expect(() => buildDecisionInput({ instructions: '   ' })).toThrow(
      /state, input or instructions/
    )
    expect(buildDecisionInput({ state: 'ok', instructions: '   ' })).toEqual([
      { type: 'text', text: 'ok' }
    ])
  })
})

describe('toWireQuestions', () => {
  it('maps choice, noul/predicate and score questions into the wire array shape', () => {
    const questions: DecisionQuestions = {
      operation: {
        type: 'choice',
        instructions: 'What next?',
        criteria: { click: 'Click a control', done: '' }
      },
      done: { type: 'noul', instructions: 'Is the goal met?' },
      sure: {
        type: 'predicate',
        instructions: 'Certain?',
        criteria: { true: 'Yes', false: 'No' }
      },
      confidence: {
        type: 'score',
        instructions: 'How sure?',
        levels: [{ label: 'low' }, { label: 'high', description: 'Very sure' }]
      }
    }
    expect(toWireQuestions(questions)).toEqual([
      {
        type: 'choice',
        name: 'operation',
        instructions: 'What next?',
        choices: [
          { value: 'click', description: 'Click a control' },
          { value: 'done' }
        ]
      },
      { type: 'predicate', name: 'done', instructions: 'Is the goal met?' },
      {
        type: 'predicate',
        name: 'sure',
        instructions: 'Certain?',
        criteria: { true: 'Yes', false: 'No' }
      },
      {
        type: 'score',
        name: 'confidence',
        instructions: 'How sure?',
        levels: [{ label: 'low' }, { label: 'high', description: 'Very sure' }]
      }
    ])
  })

  it('rejects malformed questions as BAD_REQUEST', () => {
    const bad = (questions: unknown): void => {
      expect(() => toWireQuestions(questions as DecisionQuestions)).toThrow(
        expect.objectContaining({ code: 'BAD_REQUEST' })
      )
    }
    bad({})
    bad([])
    bad({ q: { type: 'choice', instructions: ' ', criteria: { a: 'A' } } })
    bad({ q: { type: 'choice', instructions: 'x', criteria: {} } })
    bad({ q: { type: 'choice', instructions: 'x', criteria: { a: 1 } } })
    bad({ q: { type: 'predicate', instructions: 'x', criteria: { true: 1 } } })
    bad({ q: { type: 'score', instructions: 'x', levels: [] } })
    bad({ q: { type: 'nope', instructions: 'x' } })
    bad({ ' ': { type: 'predicate', instructions: 'x' } })
  })
})

describe('normalizeDecisionAnswers', () => {
  it('keys array answers by name and normalizes probabilities, confidence and usage', () => {
    const result = normalizeDecisionAnswers({
      answers: [
        {
          type: 'choice',
          name: 'pick',
          choice: 'a',
          probabilities: [
            { value: 'a', probability: 0.8 },
            { value: 'b', probability: 0.2 }
          ],
          confidence: 0.6
        },
        { type: 'predicate', name: 'done', probability: 0.7 },
        {
          type: 'score',
          name: 'sure',
          score: 0.4,
          probabilities: [{ value: 1, label: 'high', probability: 0.9 }]
        }
      ],
      cost: 0.001,
      tokens: { input: 12, output: 3 }
    })
    expect(result.answers).toEqual({
      pick: {
        type: 'choice',
        name: 'pick',
        choice: 'a',
        probabilities: [
          { value: 'a', probability: 0.8 },
          { value: 'b', probability: 0.2 }
        ],
        confidence: 0.6
      },
      done: { type: 'predicate', name: 'done', probability: 0.7, answer: true },
      sure: {
        type: 'score',
        name: 'sure',
        score: 0.4,
        probabilities: [{ value: 1, label: 'high', probability: 0.9 }],
        confidence: 0.9
      }
    })
    expect(result.usage).toEqual({ input: 12, output: 3, cost: 0.001 })
  })

  it('accepts an object answer map and falls back to the top probability for confidence', () => {
    const result = normalizeDecisionAnswers({
      answers: {
        pick: {
          type: 'choice',
          choice: 'a',
          probabilities: [{ value: 'a', probability: 0.83 }]
        }
      }
    })
    expect(result.answers.pick).toMatchObject({ type: 'choice', confidence: 0.83 })
    expect(result.usage).toBeUndefined()
  })

  it('maps error answers and malformed responses to UPSTREAM_ERROR', () => {
    const bad = (raw: unknown): void => {
      expect(() => normalizeDecisionAnswers(raw)).toThrow(
        expect.objectContaining({ code: 'UPSTREAM_ERROR' })
      )
    }
    bad(null)
    bad({})
    bad({ answers: [] })
    bad({ answers: [{ type: 'error', name: 'pick', reason: 'boom' }] })
    bad({ answers: [{ type: 'choice', name: 'pick', choice: 3 }] })
    bad({ answers: [{ type: 'predicate', name: 'done' }] })
    bad({ answers: [{ type: 'weird', name: 'x' }] })
  })
})
