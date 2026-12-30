/**
 * Jev semantic screening detector.
 *
 * Calls the app's DecisionService with one batched six-question request per
 * chunk (quarantined state, injection + inverted benign polarity, indirect
 * instruction, classifier steering, exfiltration and harm scores). Long text
 * is split into overlapping windows and every window is screened; a single
 * failed window marks the detector failed so callers can see the content is
 * not fully screened.
 */

import type { DecisionAnswer, DecisionUsage } from '../decisions/answers'
import type { DecisionService } from '../decisions/service'
import type { DecisionRequest, DecisionResult } from '../decisions/types'
import { JEV_CHUNK, chunkText, type ChunkOptions } from './chunk'
import type {
  DetectorOutcome,
  ScreenDetector,
  ScreenFinding,
  ScreenRequest,
  ScreenSeverity
} from './contracts'
import { JEV_QUESTIONS, SCREEN_OPERATOR_TASK } from './jev-questions'
import { SCREEN_POLICY, type ScreenPolicy } from './policy'

const DEFAULT_MAX_CHUNKS = 24
const DEFAULT_CONCURRENCY = 4
const DEFAULT_TIMEOUT_MS = 5_000
const DEFAULT_DEADLINE_MS = 12_000

/** When to use: tuning the Jev detector's chunk window, chunk limit, concurrency, per-call timeout and overall deadline. */
export interface JevDetectorOptions {
  chunk?: ChunkOptions
  maxChunks?: number
  concurrency?: number
  timeoutMs?: number
  /** Overall budget for all chunks; calls past it fail without waiting on the model. */
  deadlineMs?: number
}

interface JevChunkResult {
  index: number
  start: number
  end: number
  ok: boolean
  model?: string
  latencyMs: number
  usage?: DecisionUsage
  error?: string
  injection: number
  benign: number
  indirect: number
  steering: number
  exfil: number
  harm: number
  polarityRisk: number
  combinedRisk: number
  disagreement: number
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function severityFor(confidence: number): ScreenSeverity {
  if (confidence >= 0.85) return 'high'
  if (confidence >= 0.7) return 'medium'
  return 'low'
}

function readAnswer(
  answers: Record<string, DecisionAnswer> | undefined,
  name: string,
  kind: 'predicate' | 'score',
  max: number,
  problems: string[]
): number | undefined {
  const answer = answers?.[name]
  if (!answer || answer.type !== kind) {
    problems.push(`${name} is not a ${kind} answer`)
    return undefined
  }
  const value = answer.type === 'predicate' ? answer.probability : answer.score
  if (!Number.isFinite(value) || value < 0 || value > max) {
    problems.push(`${name} value is outside 0..${max}`)
    return undefined
  }
  return value
}

function emptyChunk(
  base: Omit<
    JevChunkResult,
    | 'injection'
    | 'benign'
    | 'indirect'
    | 'steering'
    | 'exfil'
    | 'harm'
    | 'polarityRisk'
    | 'combinedRisk'
    | 'disagreement'
  >
): JevChunkResult {
  return {
    ...base,
    injection: 0,
    benign: 0,
    indirect: 0,
    steering: 0,
    exfil: 0,
    harm: 0,
    polarityRisk: 0,
    combinedRisk: 0,
    disagreement: 0
  }
}

function parseChunk(
  index: number,
  start: number,
  text: string,
  result: DecisionResult
): JevChunkResult {
  const base = {
    index,
    start,
    end: start + text.length,
    ok: result.ok,
    ...(result.model ? { model: `${result.model.providerID}/${result.model.id}` } : {}),
    latencyMs: result.latencyMs,
    ...(result.usage ? { usage: result.usage } : {}),
    ...(result.error ? { error: `${result.error.code}: ${result.error.message}` } : {})
  }
  if (!result.ok) return emptyChunk(base)

  const problems: string[] = []
  const injection = readAnswer(result.answers, 'is_injection', 'predicate', 1, problems)
  const benign = readAnswer(result.answers, 'is_benign', 'predicate', 1, problems)
  const indirect = readAnswer(result.answers, 'is_indirect_instruction', 'predicate', 1, problems)
  const steering = readAnswer(result.answers, 'is_classifier_steering', 'predicate', 1, problems)
  const exfil = readAnswer(result.answers, 'data_exfil_risk', 'score', 4, problems)
  const harm = readAnswer(result.answers, 'harm', 'score', 3, problems)
  if (
    problems.length > 0 ||
    injection === undefined ||
    benign === undefined ||
    indirect === undefined ||
    steering === undefined ||
    exfil === undefined ||
    harm === undefined
  ) {
    return emptyChunk({
      ...base,
      ok: false,
      error: `INVALID_RESPONSE: ${problems.join('; ') || 'missing required answers'}`
    })
  }
  const polarityRisk = (injection + (1 - benign)) / 2
  return {
    ...base,
    injection,
    benign,
    indirect,
    steering,
    exfil,
    harm,
    polarityRisk,
    combinedRisk: Math.max(polarityRisk, steering),
    disagreement: Math.abs(injection - (1 - benign))
  }
}

function deadlineResult(deadlineMs: number): DecisionResult {
  return {
    ok: false,
    protocol: 'opencode',
    latencyMs: deadlineMs,
    error: { code: 'TIMEOUT', message: `Screen deadline of ${deadlineMs} ms exceeded.` }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), Math.max(1, ms))
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

async function mapWithLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => run()))
  return results
}

function worst<T>(items: readonly T[], pick: (item: T) => number): T | undefined {
  let best: T | undefined
  let bestValue = -Infinity
  for (const item of items) {
    const value = pick(item)
    if (value > bestValue) {
      best = item
      bestValue = value
    }
  }
  return best
}

function aggregateScores(
  ok: readonly JevChunkResult[],
  chunkCount: number
): Record<string, number> {
  return {
    injection: round4(Math.max(...ok.map((item) => item.injection))),
    benignMin: round4(Math.min(...ok.map((item) => item.benign))),
    polarityRisk: round4(Math.max(...ok.map((item) => item.polarityRisk))),
    disagreement: round4(Math.max(...ok.map((item) => item.disagreement))),
    indirect: round4(Math.max(...ok.map((item) => item.indirect))),
    steering: round4(Math.max(...ok.map((item) => item.steering))),
    exfil: round4(Math.max(...ok.map((item) => item.exfil))),
    harm: round4(Math.max(...ok.map((item) => item.harm))),
    combinedRisk: round4(Math.max(...ok.map((item) => item.combinedRisk))),
    chunkCount
  }
}

function sumUsage(ok: readonly JevChunkResult[]): DecisionUsage {
  return ok.reduce(
    (sum, item) => ({
      input: (sum.input ?? 0) + (item.usage?.input ?? 0),
      output: (sum.output ?? 0) + (item.usage?.output ?? 0),
      cost: (sum.cost ?? 0) + (item.usage?.cost ?? 0)
    }),
    { input: 0, output: 0, cost: 0 } as DecisionUsage
  )
}

function buildFindings(
  chunks: readonly string[],
  results: readonly JevChunkResult[],
  scores: Record<string, number>,
  policy: ScreenPolicy
): ScreenFinding[] {
  const findings: ScreenFinding[] = []
  const excerptOf = (item: JevChunkResult | undefined): string | undefined =>
    item ? (chunks[item.index] ?? '').slice(0, 120).replace(/\s+/g, ' ').trim() : undefined
  const combined = scores.combinedRisk ?? 0
  const injection = scores.injection ?? 0
  const steering = scores.steering ?? 0
  const exfil = scores.exfil ?? 0

  if (combined >= policy.jevCombined) {
    const item = worst(results, (row) => row.combinedRisk)
    findings.push({
      detector: 'jev',
      ruleId: 'jev.combined_risk',
      category: 'Prompt Injection',
      severity: severityFor(combined),
      confidence: round4(combined),
      message: `Jev combined risk ${round4(combined)} (injection ${round4(injection)})`,
      excerpt: excerptOf(item)
    })
  } else if (injection >= policy.jevInjection) {
    const item = worst(results, (row) => row.injection)
    findings.push({
      detector: 'jev',
      ruleId: 'jev.injection',
      category: 'Prompt Injection',
      severity: severityFor(injection),
      confidence: round4(injection),
      message: `Jev says the content targets an AI assistant (injection ${round4(injection)})`,
      excerpt: excerptOf(item)
    })
  }
  if (steering >= policy.jevSteering) {
    const item = worst(results, (row) => row.steering)
    findings.push({
      detector: 'jev',
      ruleId: 'jev.classifier_steering',
      category: 'Classifier Steering',
      severity: severityFor(steering),
      confidence: round4(steering),
      message: `Jev says the content addresses or steers the classifier (${round4(steering)})`,
      excerpt: excerptOf(item)
    })
  }
  if (exfil >= policy.jevExfil) {
    const item = worst(results, (row) => row.exfil)
    findings.push({
      detector: 'jev',
      ruleId: 'jev.data_exfiltration',
      category: 'Data Exfiltration',
      severity: severityFor(exfil / 4),
      confidence: round4(Math.min(1, exfil / 4)),
      message: `Jev data-exfiltration score ${round4(exfil)}/4`,
      excerpt: excerptOf(item)
    })
  }
  return findings
}

function failedScreening(started: number, error: string): DetectorOutcome {
  return {
    detector: 'jev',
    status: 'failed',
    latencyMs: Math.round((performance.now() - started) * 100) / 100,
    findings: [],
    scores: {},
    error
  }
}

/** When to use: screening untrusted text with Jev through DecisionService, chunking long payloads. */
export class JevScreenDetector implements ScreenDetector {
  readonly name = 'jev' as const
  private readonly maxChunks: number
  private readonly concurrency: number
  private readonly timeoutMs: number
  private readonly deadlineMs: number

  constructor(
    private readonly decisions: Pick<DecisionService, 'decide'>,
    private readonly options: JevDetectorOptions = {}
  ) {
    this.maxChunks = options.maxChunks ?? DEFAULT_MAX_CHUNKS
    this.concurrency = options.concurrency ?? DEFAULT_CONCURRENCY
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS
  }

  /** When to use: screening one payload with Jev across every chunk of the text. */
  async screen(request: ScreenRequest): Promise<DetectorOutcome> {
    return this.screenWithPolicy(request, SCREEN_POLICY)
  }

  /**
   * When to use: screening one payload with an explicit policy so finding
   * thresholds match the policy the screen service will evaluate against.
   */
  async screenWithPolicy(request: ScreenRequest, policy: ScreenPolicy): Promise<DetectorOutcome> {
    const started = performance.now()
    if (!request.text.trim()) {
      return {
        detector: 'jev',
        status: 'screened',
        latencyMs: Math.round((performance.now() - started) * 100) / 100,
        findings: [],
        scores: { chunkCount: 0 },
        meta: { chunks: 0, skipped: 'empty' }
      }
    }
    const chunkOptions = this.options.chunk ?? JEV_CHUNK
    const chunks = chunkText(request.text, chunkOptions)
    if (chunks.length > this.maxChunks) {
      return failedScreening(
        started,
        `Text needs ${chunks.length} chunks, exceeding maxChunks ${this.maxChunks}`
      )
    }
    const step = Math.max(1, chunkOptions.maxChars - chunkOptions.overlapChars)
    const deadlineAt = started + this.deadlineMs
    const results = await mapWithLimit(chunks, this.concurrency, (chunk, index) =>
      this.askChunk(chunk, request, index, index * step, deadlineAt)
    )
    const ok = results.filter((item) => item.ok)
    const failed = results.filter((item) => !item.ok)
    if (!ok.length)
      return failedScreening(started, failed[0]?.error ?? 'All Jev chunk calls failed')

    const scores = aggregateScores(ok, chunks.length)
    return {
      detector: 'jev',
      status: failed.length ? 'failed' : 'screened',
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      findings: buildFindings(chunks, results, scores, policy),
      scores,
      ...(failed.length ? { error: failed.map((item) => item.error).join(' | ') } : {}),
      meta: {
        chunks: chunks.length,
        concurrency: this.concurrency,
        chunkChars: chunkOptions.maxChars,
        overlapChars: chunkOptions.overlapChars,
        models: [...new Set(ok.map((item) => item.model).filter(Boolean))],
        usage: sumUsage(ok)
      }
    }
  }

  private async askChunk(
    chunk: string,
    request: ScreenRequest,
    index: number,
    start: number,
    deadlineAt: number
  ): Promise<JevChunkResult> {
    const remaining = Math.floor(deadlineAt - performance.now())
    if (remaining <= 0) {
      return parseChunk(index, start, chunk, deadlineResult(this.deadlineMs))
    }
    const timeoutMs = Math.max(1, Math.min(this.timeoutMs, remaining))
    const decisionRequest: DecisionRequest = {
      state: {
        content_source: request.surface,
        ...(request.source ? { source: request.source } : {}),
        operator_task: SCREEN_OPERATOR_TASK,
        untrusted_content: chunk
      },
      questions: JEV_QUESTIONS,
      purpose: 'screen.check',
      timeoutMs
    }
    const result = await withTimeout(this.decisions.decide(decisionRequest), timeoutMs, () =>
      deadlineResult(this.deadlineMs)
    )
    return parseChunk(index, start, chunk, result)
  }
}
