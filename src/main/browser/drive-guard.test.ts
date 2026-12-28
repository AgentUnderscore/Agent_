import { describe, expect, it } from 'vitest'
import type { DecisionAnswer, DecisionChoiceAnswer } from '../decisions/answers'
import type { DecisionQuestions, GuardRejection } from '../decisions/types'
import { validateDriveAnswers, type DriveGuard } from './drive-guard'

const QUESTIONS: DecisionQuestions = {
  operation: {
    type: 'choice',
    instructions: 'What next?',
    criteria: {
      click: 'Click',
      type_text: 'Type',
      select: 'Select',
      scroll_down: 'Scroll',
      wait: 'Wait',
      done: 'Done',
      blocked: 'Blocked'
    }
  },
  done: { type: 'predicate', instructions: 'Done?' },
  click_target: {
    type: 'choice',
    instructions: 'Click target?',
    criteria: { '1': 'button: Go', '2': 'textbox: Email', '4': 'textbox: Name', '5': 'button: Pick' }
  },
  type_text_target: {
    type: 'choice',
    instructions: 'Type target?',
    criteria: { '2': 'textbox: Email', '1': 'button: Go' }
  },
  select_target: {
    type: 'choice',
    instructions: 'Select target?',
    criteria: {
      '3:1': 'select: Country -> United States',
      '3:2': 'select: Country -> Canada',
      '3:3': 'select: Country -> Disabled',
      '1:1': 'button: Go -> option'
    }
  }
}

const GUARD: DriveGuard = {
  threshold: 0.45,
  components: [
    { id: 1, actions: ['click'], name: 'Go' },
    { id: 2, actions: ['type', 'click'], name: 'Email' },
    { id: 3, actions: ['select', 'click'], name: 'Country', options: [
      { index: 1, label: 'United States', value: 'US' },
      { index: 2, label: 'Canada', value: 'CA' },
      { index: 3, label: 'Disabled', value: 'XX', disabled: true }
    ] },
    { id: 4, actions: ['type'], name: 'Name' },
    { id: 5, actions: ['click'], name: 'Pick' }
  ]
}

function pick(name: string, value: string, confidence = 0.9): DecisionChoiceAnswer {
  return {
    type: 'choice',
    name,
    choice: value,
    probabilities: [{ value, probability: confidence }],
    confidence
  }
}

function done(probability: number): DecisionAnswer {
  return { type: 'predicate', name: 'done', probability, answer: probability >= 0.5 }
}

function check(
  answers: Record<string, DecisionAnswer>,
  guard: unknown = GUARD,
  questions = QUESTIONS
): GuardRejection[] {
  return validateDriveAnswers(answers, guard, questions)
}

describe('validateDriveAnswers', () => {
  it('accepts a valid click, type and select step', () => {
    expect(
      check({ operation: pick('operation', 'click'), click_target: pick('click_target', '1') })
    ).toEqual([])
    expect(
      check({
        operation: pick('operation', 'type_text'),
        type_text_target: pick('type_text_target', '2')
      })
    ).toEqual([])
    expect(
      check({
        operation: pick('operation', 'select'),
        select_target: pick('select_target', '3:2')
      })
    ).toEqual([])
  })

  it('ignores speculative target heads for terminal and targetless operations', () => {
    expect(
      check({
        operation: pick('operation', 'done'),
        done: done(0.9),
        click_target: pick('click_target', '1'),
        type_text_target: pick('type_text_target', '2')
      })
    ).toEqual([])
    expect(
      check({ operation: pick('operation', 'scroll_down'), click_target: pick('click_target', '1') })
    ).toEqual([])
    expect(check({ operation: pick('operation', 'blocked'), done: done(0.1) })).toEqual([])
    expect(check({ operation: pick('operation', 'wait') })).toEqual([])
  })

  it('rejects a missing or unoffered operation', () => {
    expect(check({})).toEqual([
      { question: 'operation', option: '', reason: 'decision did not choose an operation' }
    ])
    expect(check({ operation: pick('operation', 'hover') })).toEqual([
      { question: 'operation', option: 'hover', reason: 'operation "hover" was not offered' }
    ])
  })

  it('rejects low confidence on the operation and its target only', () => {
    expect(check({ operation: pick('operation', 'done', 0.2), done: done(0.9) })).toEqual([
      {
        question: 'operation',
        option: 'done',
        reason: 'confidence 0.20 for "done" is below the 0.45 threshold'
      }
    ])
    expect(
      check({
        operation: pick('operation', 'click'),
        click_target: pick('click_target', '1', 0.1),
        type_text_target: pick('type_text_target', '2', 0.1)
      })
    ).toEqual([
      {
        question: 'click_target',
        option: '1',
        reason: 'confidence 0.10 for "1" is below the 0.45 threshold'
      }
    ])
  })

  it('rejects a target head that was not offered or does not fit the operation', () => {
    expect(check({ operation: pick('operation', 'click') })).toEqual([
      { question: 'click_target', option: '', reason: 'decision chose click without a target' }
    ])
    expect(
      check({ operation: pick('operation', 'click'), click_target: pick('click_target', '9') })
    ).toEqual([
      {
        question: 'click_target',
        option: '9',
        reason: 'target "9" was not offered for click'
      }
    ])
    expect(
      check({ operation: pick('operation', 'click'), click_target: pick('click_target', '4') })
    ).toEqual([
      {
        question: 'click_target',
        option: '4',
        reason: 'component 4 does not accept "click" (actions: type)'
      }
    ])
    expect(
      check({
        operation: pick('operation', 'type_text'),
        type_text_target: pick('type_text_target', '1')
      })
    ).toEqual([
      {
        question: 'type_text_target',
        option: '1',
        reason: 'component 1 does not accept "type_text" (actions: click)'
      }
    ])
  })

  it('validates select targets as id:index against the component and its enabled options', () => {
    expect(
      check({ operation: pick('operation', 'select'), select_target: pick('select_target', '3:1') })
    ).toEqual([])
    expect(
      check({ operation: pick('operation', 'select'), select_target: pick('select_target', '3:9') })
    ).toEqual([
      {
        question: 'select_target',
        option: '3:9',
        reason: 'target "3:9" was not offered for select'
      }
    ])
    expect(
      check(
        { operation: pick('operation', 'select'), select_target: pick('select_target', '3:3') },
        GUARD,
        {
          ...QUESTIONS,
          select_target: {
            type: 'choice',
            instructions: 'Select target?',
            criteria: { '3:3': 'select: Country -> Disabled' }
          }
        }
      )
    ).toEqual([
      {
        question: 'select_target',
        option: '3:3',
        reason: 'select target "3:3" is disabled'
      }
    ])
    expect(
      check(
        { operation: pick('operation', 'select'), select_target: pick('select_target', '3-2') },
        GUARD,
        {
          ...QUESTIONS,
          select_target: {
            type: 'choice',
            instructions: 'Select target?',
            criteria: { '3-2': 'bad key' }
          }
        }
      )
    ).toEqual([
      {
        question: 'select_target',
        option: '3-2',
        reason: 'select target "3-2" is not an id:option pair'
      }
    ])
  })

  it('rejects a non-select component and a select on an actionless component', () => {
    expect(
      check(
        { operation: pick('operation', 'select'), select_target: pick('select_target', '1:1') },
        GUARD,
        {
          ...QUESTIONS,
          select_target: {
            type: 'choice',
            instructions: 'Select target?',
            criteria: { '1:1': 'button: Go -> option' }
          }
        }
      )
    ).toEqual([
      {
        question: 'select_target',
        option: '1:1',
        reason: 'component 1 does not accept "select" (actions: click)'
      }
    ])
  })

  it('rejects a non-done operation when the done predicate is true', () => {
    expect(
      check({
        operation: pick('operation', 'click'),
        click_target: pick('click_target', '1'),
        done: done(0.8)
      })
    ).toEqual([
      {
        question: 'operation',
        option: 'click',
        reason: '"done" question is true while the operation is "click"'
      }
    ])
  })

  it('applies a guard operations allow-list and accepts any confidence without a threshold', () => {
    expect(
      check(
        { operation: pick('operation', 'scroll_down') },
        { operations: ['done', 'blocked'], components: GUARD.components }
      )
    ).toEqual([
      { question: 'operation', option: 'scroll_down', reason: 'operation "scroll_down" was not offered' }
    ])
    expect(
      check(
        { operation: pick('operation', 'click', 0.01), click_target: pick('click_target', '1', 0.01) },
        { components: GUARD.components }
      )
    ).toEqual([])
  })
})
