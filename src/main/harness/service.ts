import {
  CLAUDE_MIN_VERSION,
  CODEX_MIN_VERSION,
  OPENCODE_MIN_VERSION,
  type HarnessId,
  type HarnessProbeResult,
  type HarnessSnapshot,
  type HarnessStatus
} from '../../shared/harness'
import { HarnessController } from './harness-controller'

const DEFAULT_CACHE_MS = 6 * 60 * 60 * 1000

/** Boundaries used to probe and update one external harness CLI. */
export interface HarnessTargetDeps {
  probeVersion(): Promise<HarnessProbeResult>
  serverVersion?(): string | undefined
  fetchLatest(): Promise<string>
  upgrade(): Promise<void>
  restartService?(): Promise<void>
}

/** Boundaries the harness service uses to probe and update harness CLIs. */
export interface HarnessServiceDeps extends HarnessTargetDeps {
  /** Optional Codex updater; omitted only in OpenCode-focused unit tests. */
  codex?: HarnessTargetDeps
  /** Optional Claude Code updater; omitted only in unit tests. */
  claude?: HarnessTargetDeps
  now?: () => number
  cacheMs?: number
}

function fallbackCodexStatus(): HarnessStatus {
  return {
    id: 'codex',
    health: 'missing',
    installed: false,
    minimumVersion: CODEX_MIN_VERSION,
    updating: false
  }
}

function fallbackClaudeStatus(): HarnessStatus {
  return {
    id: 'claude',
    health: 'missing',
    installed: false,
    minimumVersion: CLAUDE_MIN_VERSION,
    updating: false
  }
}

/**
 * When to use: Settings > Harnesses and the app-wide harness notices. Probes
 * each installed harness, compares it to the minimum and latest releases, and
 * runs explicit upgrades (OpenCode, Codex) on request.
 */
export class HarnessService {
  private readonly listeners = new Set<(snapshot: HarnessSnapshot) => void>()
  private readonly opencode: HarnessController
  private readonly codex: HarnessController | null
  private readonly codexFallback: HarnessStatus = fallbackCodexStatus()
  private readonly claude: HarnessController | null
  private readonly claudeFallback: HarnessStatus = fallbackClaudeStatus()

  constructor(deps: HarnessServiceDeps) {
    const now = deps.now ?? Date.now
    const cacheMs = deps.cacheMs ?? DEFAULT_CACHE_MS
    const onChange = (): void => {
      this.emit()
    }
    this.opencode = new HarnessController({
      id: 'opencode',
      minimumVersion: OPENCODE_MIN_VERSION,
      probeVersion: deps.probeVersion,
      ...(deps.serverVersion ? { serverVersion: deps.serverVersion } : {}),
      fetchLatest: deps.fetchLatest,
      upgrade: deps.upgrade,
      ...(deps.restartService ? { restartService: deps.restartService } : {}),
      now,
      cacheMs,
      onChange
    })
    this.codex = deps.codex
      ? new HarnessController({
          id: 'codex',
          minimumVersion: CODEX_MIN_VERSION,
          probeVersion: deps.codex.probeVersion,
          ...(deps.codex.serverVersion ? { serverVersion: deps.codex.serverVersion } : {}),
          fetchLatest: deps.codex.fetchLatest,
          upgrade: deps.codex.upgrade,
          ...(deps.codex.restartService ? { restartService: deps.codex.restartService } : {}),
          now,
          cacheMs,
          onChange
        })
      : null
    this.claude = deps.claude
      ? new HarnessController({
          id: 'claude',
          minimumVersion: CLAUDE_MIN_VERSION,
          probeVersion: deps.claude.probeVersion,
          ...(deps.claude.serverVersion ? { serverVersion: deps.claude.serverVersion } : {}),
          fetchLatest: deps.claude.fetchLatest,
          upgrade: deps.claude.upgrade,
          ...(deps.claude.restartService ? { restartService: deps.claude.restartService } : {}),
          now,
          cacheMs,
          onChange
        })
      : null
  }

  private currentClaude(): HarnessStatus {
    return this.claude ? this.claude.snapshot() : { ...this.claudeFallback }
  }

  /** Copy of every harness status for the renderer. */
  snapshot(): HarnessSnapshot {
    return {
      opencode: this.opencode.snapshot(),
      codex: this.codex ? this.codex.snapshot() : { ...this.codexFallback },
      claude: this.currentClaude()
    }
  }

  /** Subscribe to status pushes; returns an unsubscribe callback. */
  onState(listener: (snapshot: HarnessSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Probe every configured harness on startup so settings and notices populate. */
  async start(): Promise<void> {
    await this.refresh()
  }

  /** Probe installed versions, refreshing stale latest releases, optionally for one harness. */
  async refresh(forceLatest = false, id?: HarnessId): Promise<HarnessSnapshot> {
    if (id === 'opencode') {
      const opencode = await this.opencode.refresh(forceLatest)
      return {
        opencode,
        codex: this.codex ? this.codex.snapshot() : { ...this.codexFallback },
        claude: this.currentClaude()
      }
    }
    if (id === 'codex') {
      const codex = this.codex ? await this.codex.refresh(forceLatest) : { ...this.codexFallback }
      return { opencode: this.opencode.snapshot(), codex, claude: this.currentClaude() }
    }
    if (id === 'claude') {
      const claude = this.claude ? await this.claude.refresh(forceLatest) : { ...this.claudeFallback }
      return {
        opencode: this.opencode.snapshot(),
        codex: this.codex ? this.codex.snapshot() : { ...this.codexFallback },
        claude
      }
    }
    const [opencode, codex, claude] = await Promise.all([
      this.opencode.refresh(forceLatest),
      this.codex ? this.codex.refresh(forceLatest) : Promise.resolve({ ...this.codexFallback }),
      this.claude ? this.claude.refresh(forceLatest) : Promise.resolve({ ...this.claudeFallback })
    ])
    return { opencode, codex, claude }
  }

  /** Run the explicit upgrade for one harness (OpenCode by default) and re-probe. */
  async upgrade(id: HarnessId = 'opencode'): Promise<HarnessSnapshot> {
    if (id === 'codex') {
      if (this.codex) await this.codex.upgrade()
      return this.snapshot()
    }
    if (id === 'claude') {
      if (this.claude) await this.claude.upgrade()
      return this.snapshot()
    }
    await this.opencode.upgrade()
    return this.snapshot()
  }

  private emit(): HarnessSnapshot {
    const snapshot = this.snapshot()
    for (const listener of this.listeners) listener(snapshot)
    return snapshot
  }
}
