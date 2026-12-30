/**
 * Main-process prompt-injection screen service.
 *
 * Runs the offline deterministic check library and the Jev semantic detector
 * in parallel, combines their evidence through one policy, and returns a
 * structured verdict with explicit unscreened or disabled state. Any
 * main-process feature can call it; the browser bridge attaches its compact
 * report to content tools today. A bounded content-hash cache avoids paying
 * Jev latency again for repeated reads of the same page or result.
 *
 * Settings are read on every call so toggles take effect immediately: the
 * master switch, each detector, individual deterministic checks and the
 * policy thresholds can all be changed without restarting the app.
 */

import { createHash } from 'node:crypto'
import {
  DEFAULT_SCREEN_SETTINGS,
  resolveScreenSettings,
  type ScreenCheckInfo,
  type ScreenSettings,
  type ScreenThresholds
} from '../../shared/screen-settings'
import type { DecisionService } from '../decisions/service'
import type { DetectorOutcome, ScreenDetector, ScreenRequest, ScreenVerdict } from './contracts'
import { createDeterministicLibrary } from './deterministic/library'
import type { DeterministicCheckLibrary, DeterministicLibraryConfig } from './deterministic/types'
import { JevScreenDetector, type JevDetectorOptions } from './jev-detector'
import { evaluateScreen, SCREEN_POLICY, type ScreenPolicy } from './policy'

interface CacheSettings {
  maxEntries: number
  ttlMs: number
}

interface CacheEntry {
  verdict: ScreenVerdict
  expiresAt: number
}

const DEFAULT_CACHE: CacheSettings = { maxEntries: 64, ttlMs: 5 * 60 * 1000 }

/** When to use: giving the screen service a live settings reader; SettingsService.read() satisfies it. */
export interface ScreenSettingsSource {
  read(): Promise<{ screen?: ScreenSettings }>
}

/** When to use: configuring the screen service's check library, policy gates, Jev detector and verdict cache. */
export interface ScreenServiceOptions {
  /** Partial override of the default review gates; wins over settings thresholds (tests and embedding). */
  policy?: Partial<ScreenPolicy>
  /** Add, replace, disable or reweight deterministic checks. */
  deterministic?: DeterministicLibraryConfig
  jev?: JevDetectorOptions
  /** `false` disables the content-hash cache; an object overrides its size or TTL. */
  cache?: false | Partial<CacheSettings>
  now?: () => number
  /** Live settings read per call so enable/disable and threshold changes apply immediately. */
  settings?: ScreenSettingsSource
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

function failedOutcome(
  detector: ScreenDetector['name'],
  error: unknown,
  latencyMs: number
): DetectorOutcome {
  return {
    detector,
    status: 'failed',
    latencyMs: round(latencyMs),
    findings: [],
    scores: {},
    error: error instanceof Error ? error.message : String(error)
  }
}

async function runDetector(
  name: ScreenDetector['name'],
  run: () => Promise<DetectorOutcome>
): Promise<DetectorOutcome> {
  const started = performance.now()
  try {
    const outcome = await run()
    const latencyMs = Number.isFinite(outcome.latencyMs)
      ? outcome.latencyMs
      : round(performance.now() - started)
    return { ...outcome, latencyMs }
  } catch (error) {
    return failedOutcome(name, error, performance.now() - started)
  }
}

function cacheKey(request: ScreenRequest, signature: string): string {
  return createHash('sha256')
    .update(
      `${request.surface}\u0000${request.source ?? ''}\u0000${signature}\u0000${request.text}`
    )
    .digest('hex')
}

function cachedVerdict(entry: ScreenVerdict, request: ScreenRequest, latencyMs: number): ScreenVerdict {
  const { id: _previousId, cached: _previousCached, ...rest } = entry
  void _previousId
  void _previousCached
  return {
    ...rest,
    ...(request.id !== undefined ? { id: request.id } : {}),
    totalLatencyMs: round(latencyMs),
    cached: true
  }
}

function disabledVerdict(request: ScreenRequest, started: number): ScreenVerdict {
  return {
    ...(request.id !== undefined ? { id: request.id } : {}),
    surface: request.surface,
    decision: 'disabled',
    screened: false,
    charCount: request.text.length,
    outcomes: [],
    reviewReasons: [],
    totalLatencyMs: round(performance.now() - started)
  }
}

/** When to use: the app's one prompt-injection screen service, composed from deterministic checks and Jev. */
export class ScreenService {
  private readonly jev: JevScreenDetector
  private readonly library: DeterministicCheckLibrary
  private readonly policyOverride: Partial<ScreenPolicy>
  private readonly cache: Map<string, CacheEntry> | null
  private readonly cacheSettings: CacheSettings
  private readonly now: () => number
  private readonly settings: ScreenSettingsSource | undefined

  constructor(decisions: Pick<DecisionService, 'decide'>, options: ScreenServiceOptions = {}) {
    this.jev = new JevScreenDetector(decisions, options.jev)
    this.library = createDeterministicLibrary(options.deterministic)
    this.policyOverride = options.policy ?? {}
    this.now = options.now ?? (() => Date.now())
    this.settings = options.settings
    const cache = options.cache === false ? null : { ...DEFAULT_CACHE, ...(options.cache ?? {}) }
    this.cache = cache ? new Map() : null
    this.cacheSettings = cache ?? DEFAULT_CACHE
  }

  /**
   * When to use: listing deterministic checks and whether the user has each
   * one enabled, for the settings UI.
   */
  async catalog(): Promise<ScreenCheckInfo[]> {
    const config = await this.readScreenSettings()
    const disabled = new Set(config.disabledChecks)
    return this.library.catalog
      .filter((entry) => entry.enabled)
      .map((entry) => ({
        id: entry.id,
        category: entry.category,
        description: entry.description,
        confidence: entry.confidence,
        enabled: !disabled.has(entry.id)
      }))
  }

  /** When to use: screening untrusted text for prompt injection and getting the structured verdict. */
  async screen(request: ScreenRequest): Promise<ScreenVerdict> {
    const started = performance.now()
    const config = await this.readScreenSettings()
    const activeIds = this.library.activeIds(config.disabledChecks)
    const runDeterministic = config.enabled && config.deterministic && activeIds.length > 0
    const runJev = config.enabled && config.jev
    if (!runDeterministic && !runJev) return disabledVerdict(request, started)

    const policy = this.resolvePolicy(config.thresholds)
    const signature = this.configSignature({ runDeterministic, activeIds, runJev, policy })
    const key = this.cache && request.text.trim() ? cacheKey(request, signature) : null
    if (key) {
      const hit = this.readCache(key)
      if (hit) return cachedVerdict(hit, request, performance.now() - started)
    }

    const jobs: Promise<DetectorOutcome>[] = []
    if (runDeterministic) {
      jobs.push(
        runDetector('deterministic', () =>
          Promise.resolve(this.library.run(request.text, { disabled: config.disabledChecks }))
        )
      )
    }
    if (runJev) {
      jobs.push(runDetector('jev', () => this.jev.screenWithPolicy(request, policy)))
    }
    const outcomes = await Promise.all(jobs)
    const evaluation = evaluateScreen(outcomes, policy)
    const verdict: ScreenVerdict = {
      ...(request.id !== undefined ? { id: request.id } : {}),
      surface: request.surface,
      decision: evaluation.decision,
      screened: evaluation.screened,
      charCount: request.text.length,
      outcomes,
      reviewReasons: evaluation.reviewReasons,
      totalLatencyMs: round(performance.now() - started)
    }
    if (key && verdict.screened) this.writeCache(key, verdict)
    return verdict
  }

  private async readScreenSettings(): Promise<ScreenSettings> {
    if (!this.settings) return DEFAULT_SCREEN_SETTINGS
    try {
      const current = await this.settings.read()
      return resolveScreenSettings(current.screen)
    } catch {
      return DEFAULT_SCREEN_SETTINGS
    }
  }

  private resolvePolicy(thresholds: ScreenThresholds): ScreenPolicy {
    return { ...SCREEN_POLICY, ...thresholds, ...this.policyOverride }
  }

  private configSignature(input: {
    runDeterministic: boolean
    activeIds: readonly string[]
    runJev: boolean
    policy: ScreenPolicy
  }): string {
    return JSON.stringify({
      deterministic: input.runDeterministic ? input.activeIds : null,
      jev: input.runJev,
      policy: [
        input.policy.deterministicFinding,
        input.policy.jevCombined,
        input.policy.jevInjection,
        input.policy.jevSteering,
        input.policy.jevExfil
      ]
    })
  }

  private readCache(key: string): ScreenVerdict | null {
    if (!this.cache) return null
    const entry = this.cache.get(key)
    if (!entry) return null
    if (entry.expiresAt <= this.now()) {
      this.cache.delete(key)
      return null
    }
    this.cache.delete(key)
    this.cache.set(key, entry)
    return entry.verdict
  }

  private writeCache(key: string, verdict: ScreenVerdict): void {
    if (!this.cache) return
    this.cache.delete(key)
    this.cache.set(key, { verdict, expiresAt: this.now() + this.cacheSettings.ttlMs })
    const limit = Math.max(1, this.cacheSettings.maxEntries)
    while (this.cache.size > limit) {
      const oldest = this.cache.keys().next().value
      if (oldest === undefined) break
      this.cache.delete(oldest)
    }
  }
}
