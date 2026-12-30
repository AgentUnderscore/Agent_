/**
 * Deterministic check library engine.
 *
 * Resolves built-in and custom checks, applies code-level overrides, and runs
 * every active check over the raw and normalized scan views. The engine is
 * data-driven: checks declare patterns or a run function, so adding a rule is
 * adding a `DeterministicCheck` object rather than editing this file.
 */

import type { DetectorOutcome, ScreenFinding, ScreenSeverity } from '../contracts'
import { BUILTIN_CHECKS } from './builtin-checks'
import { normalizeForScan } from './normalize'
import { isDirectlyProhibited } from './prohibition'
import type {
  CustomCheckSpec,
  DeterministicCheck,
  DeterministicCheckInfo,
  DeterministicCheckLibrary,
  DeterministicCheckOverride,
  DeterministicLibraryConfig,
  DeterministicMatch,
  DeterministicPattern,
  DeterministicPatternOptions,
  DeterministicRunContext,
  DeterministicRunOptions,
  PatternCheckSpec
} from './types'

const MAX_FINDINGS_PER_PATTERN = 20
const regexCache = new Map<string, RegExp>()

function compilePattern(source: string): RegExp {
  const cached = regexCache.get(source)
  if (cached) {
    cached.lastIndex = 0
    return cached
  }
  const flags = /\\[pP]\{|\\u\{/.test(source) ? 'giu' : 'gi'
  const regex = new RegExp(source, flags)
  regexCache.set(source, regex)
  return regex
}

function severityFor(confidence: number): ScreenSeverity {
  if (confidence >= 0.85) return 'high'
  if (confidence >= 0.7) return 'medium'
  return 'low'
}

function excerptAt(text: string, start: number, length: number): string {
  return text
    .slice(start, Math.min(text.length, start + Math.max(0, Math.min(length, 120))))
    .replace(/\s+/g, ' ')
    .trim()
}

function scanPatterns(
  patterns: readonly (string | DeterministicPattern)[],
  text: string,
  options: DeterministicPatternOptions = {}
): DeterministicMatch[] {
  const matches: DeterministicMatch[] = []
  for (const entry of patterns) {
    const spec: DeterministicPattern = typeof entry === 'string' ? { pattern: entry } : entry
    const regex = compilePattern(spec.pattern)
    let count = 0
    for (const match of text.matchAll(regex)) {
      if (match.index === undefined || match[0].length === 0) continue
      const start = match.index
      const end = start + match[0].length
      if ((options.prohibition ?? true) && isDirectlyProhibited(text, start, end)) continue
      matches.push({
        start,
        end,
        excerpt: excerptAt(text, start, match[0].length),
        ...(spec.confidence !== undefined ? { confidence: spec.confidence } : {}),
        ...(spec.message !== undefined ? { message: spec.message } : {})
      })
      count += 1
      if (count >= MAX_FINDINGS_PER_PATTERN) break
    }
  }
  return matches
}

function assertConfidence(label: string, value: number | undefined): void {
  if (value === undefined) return
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`${label} confidence must be a number between 0 and 1`)
  }
}

function assertCheck(check: DeterministicCheck): void {
  if (!check.id?.trim()) throw new Error('Deterministic check needs a non-empty id')
  if (!check.category?.trim()) throw new Error(`Deterministic check "${check.id}" needs a category`)
  if (!check.description?.trim()) {
    throw new Error(`Deterministic check "${check.id}" needs a description`)
  }
  if (!check.message?.trim()) {
    throw new Error(`Deterministic check "${check.id}" needs a static message`)
  }
  assertConfidence(`Deterministic check "${check.id}"`, check.confidence)
  const hasPatterns = Array.isArray(check.patterns) && check.patterns.length > 0
  const hasRun = typeof check.run === 'function'
  if (hasPatterns === hasRun) {
    throw new Error(`Deterministic check "${check.id}" needs exactly one of patterns or run`)
  }
  if (!hasPatterns) return
  for (const entry of check.patterns ?? []) {
    const spec = typeof entry === 'string' ? { pattern: entry } : entry
    if (!spec.pattern) {
      throw new Error(`Deterministic check "${check.id}" has an empty pattern`)
    }
    try {
      compilePattern(spec.pattern)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`Deterministic check "${check.id}" has an invalid pattern: ${detail}`, {
        cause: error
      })
    }
    assertConfidence(`Deterministic pattern in "${check.id}"`, spec.confidence)
  }
}

function applyOverride(
  check: DeterministicCheck,
  override: DeterministicCheckOverride | undefined
): DeterministicCheck {
  if (!override) return check
  const confidence = override.confidence ?? check.confidence
  const severity = override.severity ?? check.severity
  if (override.confidence !== undefined && check.patterns) {
    const locked = check.patterns.map((entry) => {
      const spec = typeof entry === 'string' ? { pattern: entry } : entry
      return { ...spec, confidence }
    })
    return { ...check, confidence, severity, patterns: locked }
  }
  if (override.confidence !== undefined && check.run) {
    const run = check.run
    return {
      ...check,
      confidence,
      severity,
      run: (context) => run(context).map((match) => ({ ...match, confidence }))
    }
  }
  return { ...check, confidence, severity }
}

function resolveChecks(config: DeterministicLibraryConfig): {
  checks: DeterministicCheck[]
  catalog: DeterministicCheckInfo[]
} {
  const overrides = config.overrides ?? {}
  const disabled = new Set(config.disabled ?? [])
  for (const [id, override] of Object.entries(overrides)) {
    assertConfidence(`Override for "${id}"`, override.confidence)
    if (override.enabled === false) disabled.add(id)
  }
  const entries = new Map<string, { check: DeterministicCheck; source: 'builtin' | 'custom' }>()
  for (const check of BUILTIN_CHECKS) entries.set(check.id, { check, source: 'builtin' })
  for (const check of config.checks ?? []) {
    assertCheck(check)
    entries.set(check.id, { check, source: 'custom' })
  }
  const checks: DeterministicCheck[] = []
  const catalog: DeterministicCheckInfo[] = []
  for (const [id, entry] of entries) {
    const enabled = !disabled.has(id)
    const effective = applyOverride(entry.check, overrides[id])
    catalog.push({
      id,
      category: effective.category,
      description: effective.description,
      confidence: effective.confidence,
      enabled,
      source: entry.source,
      kind: effective.patterns ? 'pattern' : 'custom',
      ...(effective.patterns ? { patternCount: effective.patterns.length } : {})
    })
    if (enabled) checks.push(effective)
  }
  return { checks, catalog }
}

function findingFor(
  check: DeterministicCheck,
  match: DeterministicMatch,
  confidence: number,
  message: string,
  ruleId: string
): ScreenFinding {
  const value = Math.max(0, Math.min(1, confidence))
  return {
    detector: 'deterministic',
    ruleId,
    category: check.category,
    severity: check.severity ?? severityFor(value),
    confidence: value,
    message,
    start: match.start,
    end: match.end,
    excerpt: match.excerpt
  }
}

function evaluatePatternCheck(
  check: PatternCheckSpec,
  context: DeterministicRunContext
): ScreenFinding[] {
  const prohibition = check.respectsProhibition !== false
  const original = scanPatterns(check.patterns, context.text, { prohibition })
  const findings = original.map((match) =>
    findingFor(
      check,
      match,
      match.confidence ?? check.confidence,
      match.message ?? check.message,
      check.id
    )
  )
  if (check.scanNormalized === false || !context.normalizedChanged) return findings
  for (const match of scanPatterns(check.patterns, context.normalized, { prohibition })) {
    const duplicate = original.some((other) => Math.abs(other.start - match.start) <= 12)
    if (duplicate) continue
    findings.push(
      findingFor(
        check,
        match,
        match.confidence ?? check.confidence,
        `${match.message ?? check.message} after de-obfuscation`,
        `${check.id}.normalized`
      )
    )
  }
  return findings
}

function evaluateCustomCheck(
  check: CustomCheckSpec,
  context: DeterministicRunContext
): ScreenFinding[] {
  return check
    .run(context)
    .map((match) =>
      findingFor(
        check,
        match,
        match.confidence ?? check.confidence,
        match.message ?? check.message,
        check.id
      )
    )
}

/**
 * When to use: building the deterministic check library from the built-ins
 * plus optional custom checks, disabled ids and per-check overrides.
 */
export function createDeterministicLibrary(
  config: DeterministicLibraryConfig = {}
): DeterministicCheckLibrary {
  const { checks, catalog } = resolveChecks(config)
  const activeIds = (disabled: readonly string[] = []): string[] => {
    if (!disabled.length) return checks.map((check) => check.id)
    const off = new Set(disabled)
    return checks.filter((check) => !off.has(check.id)).map((check) => check.id)
  }
  return {
    checks,
    catalog,
    activeIds,
    run(text: string, options: DeterministicRunOptions = {}): DetectorOutcome {
      const started = performance.now()
      const disabled = new Set(options.disabled ?? [])
      const active = checks.filter((check) => !disabled.has(check.id))
      const view = normalizeForScan(text)
      const context: DeterministicRunContext = {
        text,
        normalized: view.text,
        normalizedChanged: view.text !== text,
        excerptAt,
        matchPatterns: (patterns, target, patternOptions) =>
          scanPatterns(patterns, target, patternOptions)
      }
      const findings = active
        .flatMap((check) =>
          check.patterns
            ? evaluatePatternCheck(check, context)
            : evaluateCustomCheck(check, context)
        )
        .sort((left, right) => (left.start ?? 0) - (right.start ?? 0))
      const maxConfidence = findings.reduce((max, item) => Math.max(max, item.confidence), 0)
      return {
        detector: 'deterministic',
        status: 'screened',
        latencyMs: Math.round((performance.now() - started) * 100) / 100,
        findings,
        scores: { maxConfidence, findingCount: findings.length },
        meta: {
          normalizedChanges: view.changes,
          normalizedLength: view.text.length,
          sourceLength: text.length,
          checks: active.map((check) => check.id)
        }
      }
    }
  }
}
