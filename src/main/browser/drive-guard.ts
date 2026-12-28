import type { DecisionChoiceAnswer } from '../decisions/answers'
import type { DecisionQuestions, DecisionValidator, GuardRejection } from '../decisions/types'

/** When to use: one observed component as drive passes it to the decision guard. */
export interface DriveGuardComponent {
  id: string | number
  actions?: string[]
  name?: string
  value?: string
  state?: string[]
  options?: Array<{
    index?: number
    label?: string
    value?: string
    selected?: boolean
    disabled?: boolean
  }>
}

/** When to use: the deterministic policy drive attaches to each decision call. */
export interface DriveGuard {
  threshold?: number
  operations?: string[]
  components?: DriveGuardComponent[]
}

const TARGET_OPERATIONS = new Set(['click', 'type_text', 'select'])

function choiceAnswer(
  answers: Record<string, unknown>,
  key: string
): DecisionChoiceAnswer | undefined {
  const answer = answers[key] as { type?: string } | undefined
  return answer?.type === 'choice' ? (answer as DecisionChoiceAnswer) : undefined
}

function predicateProbability(
  answers: Record<string, unknown>,
  key: string
): number | undefined {
  const answer = answers[key] as { type?: string; probability?: unknown } | undefined
  return answer?.type === 'predicate' && typeof answer.probability === 'number'
    ? answer.probability
    : undefined
}

function offeredOperations(questions: DecisionQuestions): string[] {
  const question = questions.operation
  return question?.type === 'choice' ? Object.keys(question.criteria) : []
}

function offeredOptions(questions: DecisionQuestions, key: string): string[] | undefined {
  const question = questions[key]
  return question?.type === 'choice' ? Object.keys(question.criteria) : undefined
}

function asGuard(value: unknown): DriveGuard {
  return typeof value === 'object' && value !== null ? (value as DriveGuard) : {}
}

function confidenceOf(guard: DriveGuard): number {
  if (typeof guard.threshold !== 'number' || !Number.isFinite(guard.threshold)) return 0
  return Math.max(0, Math.min(guard.threshold, 1))
}

function lowConfidence(
  question: string,
  option: string,
  answer: DecisionChoiceAnswer,
  threshold: number
): GuardRejection | null {
  if (threshold <= 0 || answer.confidence >= threshold) return null
  return {
    question,
    option,
    reason: `confidence ${answer.confidence.toFixed(2)} for "${option}" is below the ${threshold.toFixed(2)} threshold`
  }
}

function componentFor(
  components: DriveGuardComponent[],
  id: string
): DriveGuardComponent | undefined {
  return components.find((component) => String(component.id) === id)
}

function actionProblem(
  operation: 'click' | 'type_text' | 'select',
  option: string,
  components: DriveGuardComponent[]
): string | null {
  if (operation === 'select') return selectProblem(option, components)
  const component = componentFor(components, option)
  if (!component) return `component ${option} was not offered`
  const required = operation === 'type_text' ? 'type' : 'click'
  const actions = Array.isArray(component.actions) ? component.actions.map(String) : []
  if (!actions.includes(required)) {
    return `component ${option} does not accept "${operation}" (actions: ${actions.join(', ')})`
  }
  return null
}

function selectProblem(option: string, components: DriveGuardComponent[]): string | null {
  const parts = option.split(':')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return `select target "${option}" is not an id:option pair`
  }
  const [id, index] = parts
  const component = componentFor(components, id)
  if (!component) return `component ${id} was not offered`
  const actions = Array.isArray(component.actions) ? component.actions.map(String) : []
  if (!actions.includes('select')) {
    return `component ${id} does not accept "select" (actions: ${actions.join(', ')})`
  }
  const wanted = Number(index)
  const found = (component.options ?? []).find((item) => item.index === wanted)
  if (!found) return `select target "${option}" has no offered option`
  if (found.disabled === true) return `select target "${option}" is disabled`
  return null
}

function targetRejections(
  operation: string,
  answers: Record<string, unknown>,
  guard: DriveGuard,
  questions: DecisionQuestions,
  threshold: number
): GuardRejection[] {
  const key = `${operation}_target`
  const answer = choiceAnswer(answers, key)
  if (!answer) {
    return [{ question: key, option: '', reason: `decision chose ${operation} without a target` }]
  }
  const option = String(answer.choice)
  const offered = offeredOptions(questions, key)
  if (!offered) {
    return [{ question: key, option, reason: `no ${key} question was offered` }]
  }
  if (!offered.includes(option)) {
    return [{ question: key, option, reason: `target "${option}" was not offered for ${operation}` }]
  }
  const rejections: GuardRejection[] = []
  const low = lowConfidence(key, option, answer, threshold)
  if (low) rejections.push(low)
  if (guard.components) {
    const problem = actionProblem(
      operation as 'click' | 'type_text' | 'select',
      option,
      guard.components
    )
    if (problem) rejections.push({ question: key, option, reason: problem })
  }
  return rejections
}

function dedupe(rejections: GuardRejection[]): GuardRejection[] {
  const seen = new Set<string>()
  return rejections.filter((item) => {
    const key = `${item.question}\u0000${item.option}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * When to use: the validator passed to DecisionService.decideGuarded for
 * browser_drive. It checks the chosen operation and only the target head that
 * operation needs; speculative answers on other target heads are ignored.
 */
export const validateDriveAnswers: DecisionValidator = (answers, rawGuard, questions) => {
  const guard = asGuard(rawGuard)
  const operationAnswer = choiceAnswer(answers, 'operation')
  if (!operationAnswer) {
    return [{ question: 'operation', option: '', reason: 'decision did not choose an operation' }]
  }
  const operation = String(operationAnswer.choice)
  const allowed = guard.operations?.length ? guard.operations : offeredOperations(questions)
  if (!allowed.includes(operation)) {
    return [{ question: 'operation', option: operation, reason: `operation "${operation}" was not offered` }]
  }
  const threshold = confidenceOf(guard)
  const rejections: GuardRejection[] = []
  const low = lowConfidence('operation', operation, operationAnswer, threshold)
  if (low) rejections.push(low)
  const done = predicateProbability(answers, 'done')
  if (done !== undefined && done >= 0.5 && operation !== 'done') {
    rejections.push({
      question: 'operation',
      option: operation,
      reason: `"done" question is true while the operation is "${operation}"`
    })
  }
  if (TARGET_OPERATIONS.has(operation)) {
    rejections.push(...targetRejections(operation, answers, guard, questions, threshold))
  }
  return dedupe(rejections)
}

