import { randomUUID } from 'node:crypto'
import type { HarnessProbeResult } from '../../shared/harness'
import type {
  OpenSessionRequest,
  RuntimeAdapter,
  RuntimeCapabilities,
  RuntimeModel,
  RuntimeProbeResult,
  RuntimeSession
} from '../../shared/harness/runtime'
import { resolveClaudeLaunch, type ClaudeLaunchSpec } from './claude-locate'
import { probeClaude } from './claude-probe'
import { ClaudeInputQueue, createClaudeProcessSpawner } from './claude-process'
import { CLAUDE_MODES, ClaudeRuntimeSession } from './claude-runtime-session'
import { loadClaudeSdk, type ClaudeSdk } from './claude-sdk'
import type { HostToolRegistry } from './host-tools'
import {
  asString,
  metadataBoolean,
  metadataString,
  nativeRefFrom,
  probeSafely,
  requireWorkspace,
  safeCliArg,
  sessionTuningOptions
} from './records'

const MODEL_CACHE_MS = 5 * 60 * 1000
const MODEL_TIMEOUT_MS = 15_000
const PROBE_TIMEOUT_MS = 5000
const AUTH_ACTION =
  'Claude Code is not signed in. Run "claude auth login" or set ANTHROPIC_API_KEY.'

/** Options for constructing the `claude` runtime adapter. */
export interface ClaudeRuntimeAdapterOptions {
  id?: string
  now?: () => number
  idFactory?: () => string
  locate?: () => ClaudeLaunchSpec | null | Promise<ClaudeLaunchSpec | null>
  manualPath?: string
  hostTools?: HostToolRegistry
  sdk?: ClaudeSdk
  spawn?: typeof import('node:child_process').spawn
  disposeTimeoutMs?: number
  probeTimeoutMs?: number
  modelTimeoutMs?: number
  modelCacheMs?: number
}

interface RawClaudeModel {
  value?: unknown
  displayName?: unknown
  description?: unknown
  supportedEffortLevels?: unknown
  supportsFastMode?: unknown
}

const CAPABILITIES: RuntimeCapabilities = {
  steer: true,
  queue: true,
  approvals: true,
  questions: true,
  resume: true,
  modelSelection: true,
  reasoningEffort: true,
  fastMode: true,
  modes: [...CLAUDE_MODES],
  configOptions: { reasoningEffort: true, fastMode: true, modes: true },
  compact: false,
  fork: true,
  diff: false,
  streaming: 'token',
  sandbox: 'host'
}

function toRuntimeModel(raw: RawClaudeModel): RuntimeModel | null {
  const id = asString(raw.value)
  if (!id) return null
  const efforts = Array.isArray(raw.supportedEffortLevels)
    ? raw.supportedEffortLevels.filter((value): value is string => Boolean(asString(value)))
    : []
  const description = asString(raw.description)
  return {
    id,
    name: asString(raw.displayName) ?? id,
    ...(description ? { description } : {}),
    ...(id === 'default' ? { isDefault: true } : {}),
    ...(efforts.length > 0 ? { reasoningEfforts: efforts } : {}),
    ...(raw.supportsFastMode === true ? { supportsFastMode: true } : {})
  }
}

function dedupeModels(models: Array<RuntimeModel | null>): RuntimeModel[] {
  const seen = new Set<string>()
  const result: RuntimeModel[] = []
  for (const model of models) {
    if (!model || seen.has(model.id)) continue
    seen.add(model.id)
    result.push(model)
  }
  return result
}

function timeoutOf<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function probeAt(
  spec: ClaudeLaunchSpec,
  options: ClaudeRuntimeAdapterOptions
): Promise<HarnessProbeResult> {
  return probeClaude({
    locate: () => spec,
    ...(options.spawn ? { spawn: options.spawn } : {}),
    timeoutMs: options.probeTimeoutMs ?? PROBE_TIMEOUT_MS
  })
}

function probeFailure(probe: HarnessProbeResult): RuntimeProbeResult | null {
  if (probe.status === 'missing') {
    return {
      available: false,
      reason: 'Claude Code CLI is not installed or not on PATH'
    }
  }
  if (probe.status === 'error') return { available: false, reason: probe.message }
  if (probe.auth && !probe.auth.authenticated) {
    return { available: false, reason: probe.auth.error?.trim() || AUTH_ACTION }
  }
  return null
}

/**
 * When to use: a peer-room participant runs on Claude Code. Detects the user's
 * own CLI (never a bundled binary), probes version/auth, exposes the SDK model
 * catalog and opens Claude SDK sessions with host MCP tools and approvals.
 */
export class ClaudeRuntimeAdapter implements RuntimeAdapter {
  readonly id: string
  private readonly now: () => number
  private readonly idFactory: () => string
  private modelCache: { at: number; models: RuntimeModel[] } | null = null

  constructor(private readonly options: ClaudeRuntimeAdapterOptions = {}) {
    this.id = options.id ?? 'claude'
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
  }

  private async locateSpec(): Promise<ClaudeLaunchSpec | null> {
    if (this.options.locate) return this.options.locate()
    return resolveClaudeLaunch(
      this.options.manualPath !== undefined ? { manualPath: this.options.manualPath } : {}
    )
  }

  private async sdk(): Promise<ClaudeSdk> {
    return this.options.sdk ?? loadClaudeSdk()
  }

  /** Probe the installed Claude Code binary, version and authentication state. */
  async probe(): Promise<RuntimeProbeResult> {
    return probeSafely(async () => {
      const spec = await this.locateSpec()
      if (!spec) {
        return { available: false, reason: 'Claude Code CLI is not installed or not on PATH' }
      }
      const probe = await probeAt(spec, this.options)
      const failure = probeFailure(probe)
      if (failure) return failure
      return { available: true, version: probe.status === 'found' ? probe.version : undefined }
    })
  }

  /** Capabilities Claude Code supports: approvals, questions, steer, resume, fork and settings. */
  async capabilities(): Promise<RuntimeCapabilities> {
    return structuredClone(CAPABILITIES)
  }

  /** Open a fresh Claude session or resume/fork a persisted native session id. */
  async openSession(request: OpenSessionRequest = {}): Promise<RuntimeSession> {
    const workspacePath = requireWorkspace(request, 'Claude')
    const spec = await this.locateSpec()
    if (!spec) throw new Error('Claude Code CLI is not installed or not on PATH')
    const sdk = await this.sdk()
    const sessionId = request.sessionId?.trim() || this.idFactory()
    const existingRef = safeCliArg(
      nativeRefFrom(request, ['nativeRef', 'claudeSessionId', 'sessionRef'])
    )
    const fork = metadataBoolean(request, 'fork') === true && Boolean(existingRef)
    const model = request.model ?? metadataString(request, 'model')
    const reasoningEffort = request.reasoningEffort ?? metadataString(request, 'reasoningEffort')
    const fastMode = request.fastMode ?? metadataBoolean(request, 'fastMode')
    const mode = request.mode ?? metadataString(request, 'mode')
    const baseOptions = {
      id: sessionId,
      workspacePath,
      executablePath: spec.path,
      sdk,
      ...sessionTuningOptions({ model, reasoningEffort, fastMode }),
      ...(mode ? { mode } : {}),
      ...(this.options.hostTools ? { hostTools: this.options.hostTools } : {}),
      ...(this.options.spawn ? { spawn: this.options.spawn } : {}),
      ...(this.options.disposeTimeoutMs !== undefined
        ? { disposeTimeoutMs: this.options.disposeTimeoutMs }
        : {}),
      now: this.now,
      idFactory: this.idFactory
    }
    if (fork && existingRef) {
      return ClaudeRuntimeSession.open({ ...baseOptions, forkFrom: existingRef })
    }
    if (existingRef) {
      try {
        return await ClaudeRuntimeSession.open({ ...baseOptions, nativeRef: existingRef })
      } catch {
        // The persisted native session is gone; fall through to a fresh session.
      }
    }
    return ClaudeRuntimeSession.open(baseOptions)
  }

  /** Read the installed Claude Code model catalog, cached briefly to pick up updates. */
  async listModels(): Promise<RuntimeModel[]> {
    const cacheMs = this.options.modelCacheMs ?? MODEL_CACHE_MS
    if (this.modelCache && this.now() - this.modelCache.at < cacheMs) {
      return structuredClone(this.modelCache.models)
    }
    const spec = await this.locateSpec()
    if (!spec) return []
    const probe = await probeAt(spec, this.options)
    if (probeFailure(probe)) return []
    const sdk = await this.sdk()
    const input = new ClaudeInputQueue()
    const abortController = new AbortController()
    const query = sdk.query({
      prompt: input,
      options: {
        pathToClaudeCodeExecutable: spec.path,
        settingSources: [],
        permissionMode: 'default',
        abortController,
        spawnClaudeCodeProcess: createClaudeProcessSpawner(this.options.spawn),
        mcpServersDelivery: 'initialize',
        settingsDelivery: 'initialize'
      }
    })
    const drain = (async () => {
      try {
        for await (const message of query) {
          // Model listing ignores conversation messages.
          void message
        }
      } catch {
        // A failed startup surfaces through initializationResult.
      }
    })()
    try {
      const init = await timeoutOf(
        query.initializationResult(),
        this.options.modelTimeoutMs ?? MODEL_TIMEOUT_MS,
        'Claude Code did not initialize in time.'
      )
      const rawModels: RawClaudeModel[] = Array.isArray(init.models) ? init.models : []
      const models = dedupeModels(rawModels.map(toRuntimeModel))
      if (models.length > 0) this.modelCache = { at: this.now(), models }
      return structuredClone(models)
    } catch {
      return []
    } finally {
      input.close()
      try {
        query.close()
      } catch {
        // The query may already be closed after a failed startup.
      }
      await Promise.race([drain, delay(1500)])
    }
  }
}
