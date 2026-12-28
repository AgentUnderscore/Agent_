import type { DecisionAnswer, DecisionUsage } from './answers'
import { DecisionCallError } from './errors'
import type {
  DecisionInput,
  DecisionQuestions,
  DecisionRequest
} from './types'

/** When to use: one question in the OpenCode decision wire shape (typed array with names). */
export type DecisionWireQuestion =
  | {
      type: 'predicate'
      name: string
      instructions: string
      criteria?: { true?: string; false?: string }
    }
  | {
      type: 'choice'
      name: string
      instructions: string
      choices: Array<{ value: string | boolean; description?: string }>
    }
  | {
      type: 'score'
      name: string
      instructions: string
      levels: Array<{ label: string; description?: string }>
    }

/** When to use: the normalized answers and usage returned by a provider transport. */
export interface NormalizedDecision {
  answers: Record<string, DecisionAnswer>
  usage?: DecisionUsage
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function badRequest(message: string): never {
  throw new DecisionCallError('BAD_REQUEST', message)
}

function upstreamError(message: string): never {
  throw new DecisionCallError('UPSTREAM_ERROR', message)
}

function checkedInput(block: unknown): DecisionInput {
  if (!isRecord(block)) badRequest('Each input block must be an object.')
  if (block.type === 'text') {
    if (typeof block.text !== 'string') badRequest('A text input block needs a string "text".')
    return { type: 'text', text: block.text }
  }
  if (block.type === 'json') {
    if (!('value' in block)) badRequest('A json input block needs a "value".')
    return { type: 'json', value: block.value }
  }
  if (block.type === 'file') {
    if (typeof block.data !== 'string' || typeof block.mime !== 'string') {
      badRequest('A file input block needs string "data" and "mime".')
    }
    if (block.name !== undefined && typeof block.name !== 'string') {
      badRequest('A file input block "name" must be a string.')
    }
    return {
      type: 'file',
      data: block.data,
      mime: block.mime,
      ...(block.name !== undefined ? { name: block.name } : {})
    }
  }
  return badRequest('Unknown input block type; use text, json or file.')
}

/** When to use: turning a request's state, input and instructions into wire input blocks. */
export function buildDecisionInput(
  request: Pick<DecisionRequest, 'state' | 'input' | 'instructions'>
): DecisionInput[] {
  const blocks: DecisionInput[] = []
  if (request.state !== undefined) {
    blocks.push(
      typeof request.state === 'string'
        ? { type: 'text', text: request.state }
        : { type: 'json', value: request.state }
    )
  }
  if (request.input !== undefined) {
    if (!Array.isArray(request.input)) badRequest('"input" must be an array of blocks.')
    for (const block of request.input) blocks.push(checkedInput(block))
  }
  if (request.instructions !== undefined) {
    if (typeof request.instructions !== 'string') {
      badRequest('"instructions" must be a string.')
    }
    if (request.instructions.trim()) blocks.push({ type: 'text', text: request.instructions })
  }
  if (!blocks.length) badRequest('A decision needs state, input or instructions.')
  return blocks
}

function wireChoice(
  name: string,
  instructions: string,
  criteria: unknown
): DecisionWireQuestion {
  if (!isRecord(criteria)) badRequest(`Question "${name}" needs a "criteria" object.`)
  const entries = Object.entries(criteria)
  if (!entries.length) badRequest(`Question "${name}" needs at least one choice.`)
  const choices = entries.map(([value, description]) => {
    if (!value.trim()) badRequest(`Question "${name}" has an empty choice value.`)
    if (typeof description !== 'string') {
      badRequest(`Choice "${value}" in question "${name}" needs a description string.`)
    }
    return description.trim() ? { value, description } : { value }
  })
  return { type: 'choice', name, instructions, choices }
}

function wirePredicate(
  name: string,
  instructions: string,
  criteria: unknown
): DecisionWireQuestion {
  if (criteria === undefined) return { type: 'predicate', name, instructions }
  if (!isRecord(criteria)) badRequest(`Question "${name}" criteria must be an object.`)
  const out: { true?: string; false?: string } = {}
  for (const key of ['true', 'false'] as const) {
    const value = criteria[key]
    if (value === undefined) continue
    if (typeof value !== 'string') {
      badRequest(`Question "${name}" criteria.${key} must be a string.`)
    }
    out[key] = value
  }
  return Object.keys(out).length
    ? { type: 'predicate', name, instructions, criteria: out }
    : { type: 'predicate', name, instructions }
}

function wireScore(
  name: string,
  instructions: string,
  levels: unknown
): DecisionWireQuestion {
  if (!Array.isArray(levels) || !levels.length) {
    badRequest(`Question "${name}" needs a non-empty "levels" array.`)
  }
  const out = levels.map((level) => {
    if (!isRecord(level) || typeof level.label !== 'string' || !level.label.trim()) {
      badRequest(`Question "${name}" levels need a non-empty "label".`)
    }
    if (level.description !== undefined && typeof level.description !== 'string') {
      badRequest(`Level "${level.label}" in question "${name}" has a non-string description.`)
    }
    return {
      label: level.label,
      ...(level.description !== undefined ? { description: level.description } : {})
    }
  })
  return { type: 'score', name, instructions, levels: out }
}

function wireQuestion(name: string, question: unknown): DecisionWireQuestion {
  if (!name.trim()) badRequest('Question names must not be empty.')
  if (!isRecord(question)) badRequest(`Question "${name}" must be an object.`)
  const instructions = question.instructions
  if (typeof instructions !== 'string' || !instructions.trim()) {
    badRequest(`Question "${name}" needs non-empty "instructions".`)
  }
  switch (question.type) {
    case 'choice':
      return wireChoice(name, instructions, question.criteria)
    case 'predicate':
    case 'noul':
      return wirePredicate(name, instructions, question.criteria)
    case 'score':
      return wireScore(name, instructions, question.levels)
    default:
      return badRequest(
        `Question "${name}" has unknown type "${String(question.type)}"; use choice, predicate or score.`
      )
  }
}

/** When to use: converting canonical typed questions to the OpenCode decision request array. */
export function toWireQuestions(questions: DecisionQuestions): DecisionWireQuestion[] {
  if (!isRecord(questions)) badRequest('"questions" must be an object keyed by answer name.')
  const entries = Object.entries(questions)
  if (!entries.length) badRequest('A decision needs at least one question.')
  return entries.map(([name, question]) => wireQuestion(name, question))
}

function answerList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (isRecord(value)) {
    return Object.entries(value).map(([name, answer]) =>
      isRecord(answer) ? { name, ...answer } : answer
    )
  }
  return upstreamError('Decision provider returned no answers.')
}

function requireName(entry: Record<string, unknown>): string {
  if (typeof entry.name !== 'string' || !entry.name.trim()) {
    upstreamError('Decision provider returned an answer without a name.')
  }
  return entry.name
}

function mapProbabilities<T extends { probability: number }>(
  raw: unknown,
  parse: (item: Record<string, unknown>) => T | null
): T[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (!isRecord(item)) return []
    const parsed = parse(item)
    return parsed ? [parsed] : []
  })
}

function confidenceOf(
  entry: Record<string, unknown>,
  probabilities: Array<{ probability: number }>
): number {
  const top = probabilities.reduce((best, item) => Math.max(best, item.probability), 0)
  return finiteNumber(entry.confidence) ?? top
}

function normalizeChoice(entry: Record<string, unknown>, name: string): DecisionAnswer {
  const choice = entry.choice
  if (typeof choice !== 'string' && typeof choice !== 'boolean') {
    upstreamError(`Choice answer "${name}" has no valid choice.`)
  }
  const probabilities = mapProbabilities(entry.probabilities, (item) => {
    const value = item.value
    const probability = finiteNumber(item.probability)
    if ((typeof value !== 'string' && typeof value !== 'boolean') || probability === undefined) {
      return null
    }
    return { value, probability }
  })
  return {
    type: 'choice',
    name,
    choice,
    probabilities,
    confidence: confidenceOf(entry, probabilities)
  }
}

function normalizePredicate(entry: Record<string, unknown>, name: string): DecisionAnswer {
  const probability = finiteNumber(entry.probability)
  if (probability === undefined) upstreamError(`Predicate answer "${name}" has no probability.`)
  return { type: 'predicate', name, probability, answer: probability >= 0.5 }
}

function normalizeScore(entry: Record<string, unknown>, name: string): DecisionAnswer {
  const score = finiteNumber(entry.score)
  if (score === undefined) upstreamError(`Score answer "${name}" has no score.`)
  const probabilities = mapProbabilities(entry.probabilities, (item) => {
    const value = finiteNumber(item.value)
    const probability = finiteNumber(item.probability)
    if (value === undefined || probability === undefined) return null
    return { value, label: String(item.label ?? ''), probability }
  })
  return {
    type: 'score',
    name,
    score,
    probabilities,
    confidence: confidenceOf(entry, probabilities)
  }
}

function normalizeAnswer(entry: unknown): DecisionAnswer {
  if (!isRecord(entry)) upstreamError('Decision provider returned a malformed answer.')
  if (entry.type === 'error') {
    upstreamError(String(entry.message || entry.reason || 'Decision question failed.'))
  }
  const name = requireName(entry)
  if (entry.type === 'choice') return normalizeChoice(entry, name)
  if (entry.type === 'predicate') return normalizePredicate(entry, name)
  if (entry.type === 'score') return normalizeScore(entry, name)
  return upstreamError(`Decision provider returned an unknown answer type for "${name}".`)
}

function usageOf(raw: Record<string, unknown>): DecisionUsage | undefined {
  const tokens = isRecord(raw.tokens) ? raw.tokens : {}
  const input = finiteNumber(tokens.input)
  const output = finiteNumber(tokens.output)
  const cost = finiteNumber(raw.cost)
  const usage: DecisionUsage = {}
  if (input !== undefined) usage.input = input
  if (output !== undefined) usage.output = output
  if (cost !== undefined) usage.cost = cost
  return Object.keys(usage).length ? usage : undefined
}

/** When to use: turning a raw provider decision response into named typed answers and usage. */
export function normalizeDecisionAnswers(raw: unknown): NormalizedDecision {
  if (!isRecord(raw)) upstreamError('Decision provider returned an unexpected response.')
  const list = answerList(raw.answers)
  if (!list.length) upstreamError('Decision provider returned no answers.')
  const answers: Record<string, DecisionAnswer> = {}
  for (const entry of list) {
    const answer = normalizeAnswer(entry)
    answers[answer.name] = answer
  }
  const usage = usageOf(raw)
  return usage ? { answers, usage } : { answers }
}
