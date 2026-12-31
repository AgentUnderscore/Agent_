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
import { CodexAppServer, type CodexAppServerOptions } from './codex-app-server'
import type { CodexLaunchSpec } from './codex-locate'
import { probeCodexVersion } from './codex-probe'
import { CodexRuntimeSession } from './codex-runtime-session'
import type { DelegateSessionPort } from './delegate-tools'

const FAST_SERVICE_TIER = 'priority'
const MODEL_CACHE_MS = 5 * 60 * 1000
const MODEL_LIST_TIMEOUT_MS = 15_000

/** Options for constructing the `codex` runtime adapter. */
export interface CodexRuntimeAdapterOptions {
  id?: string
  now?: () => number
  idFactory?: () => string
  delegate?: DelegateSessionPort
  spawn?: CodexAppServerOptions['spawn']
  locate?: () => CodexLaunchSpec
  requestTimeoutMs?: number
  disposeTimeoutMs?: number
  approvalPolicy?: 'untrusted' | 'on-request' | 'never'
  sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access'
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
  modes: ['default'],
  configOptions: { reasoningEffort: true, fastMode: true, fastServiceTier: FAST_SERVICE_TIER },
  compact: false,
  fork: false,
  diff: true,
  streaming: 'token',
  sandbox: 'sandboxed'
}

interface RawModel {
  id?: unknown
  model?: unknown
  displayName?: unknown
  description?: unknown
  isDefault?: unknown
  defaultReasoningEffort?: unknown
  supportedReasoningEfforts?: unknown
  serviceTiers?: unknown
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

function metadataString(request: OpenSessionRequest, key: string): string | undefined {
  return asString(request.metadata?.[key])
}

function metadataBoolean(request: OpenSessionRequest, key: string): boolean | undefined {
  return asBoolean(request.metadata?.[key])
}

function nativeRefOf(request: OpenSessionRequest): string | undefined {
  return (
    metadataString(request, 'nativeRef') ??
    metadataString(request, 'codexThreadId') ??
    metadataString(request, 'threadId')
  )
}

function reasoningEfforts(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return undefined
      return asString((entry as Record<string, unknown>).reasoningEffort)
    })
    .filter((value): value is string => Boolean(value))
}

function serviceTiers(raw: unknown): Array<{ id: string; name: string }> {
  if (!Array.isArray(raw)) return []
  const tiers: Array<{ id: string; name: string }> = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const id = asString(record.id)
    if (!id) continue
    tiers.push({ id, name: asString(record.name) ?? id })
  }
  return tiers
}

function toRuntimeModel(raw: RawModel): RuntimeModel | null {
  const id = asString(raw.id) ?? asString(raw.model)
  if (!id) return null
  const efforts = reasoningEfforts(raw.supportedReasoningEfforts)
  const tiers = serviceTiers(raw.serviceTiers)
  const defaultEffort = asString(raw.defaultReasoningEffort)
  const description = asString(raw.description)
  return {
    id,
    name: asString(raw.displayName) ?? id,
    ...(description ? { description } : {}),
    ...(typeof raw.isDefault === 'boolean' ? { isDefault: raw.isDefault } : {}),
    ...(efforts.length > 0 ? { reasoningEfforts: efforts } : {}),
    ...(defaultEffort ? { defaultReasoningEffort: defaultEffort } : {}),
    ...(tiers.length > 0 ? { serviceTiers: tiers } : {})
  }
}

function appServerOptions(options: CodexRuntimeAdapterOptions): CodexAppServerOptions {
  return {
    ...(options.spawn ? { spawn: options.spawn } : {}),
    ...(options.locate ? { locate: options.locate } : {}),
    ...(options.requestTimeoutMs !== undefined
      ? { requestTimeoutMs: options.requestTimeoutMs }
      : {}),
    ...(options.disposeTimeoutMs !== undefined ? { disposeTimeoutMs: options.disposeTimeoutMs } : {})
  }
}

function probeResult(probe: HarnessProbeResult): RuntimeProbeResult {
  if (probe.status === 'found') return { available: true, version: probe.version }
  if (probe.status === 'missing') {
    return { available: false, reason: 'Codex CLI is not installed or not on PATH' }
  }
  return { available: false, reason: probe.message }
}

/**
 * When to use: the experimental peer-room orchestrator needs Codex as a peer
 * runtime. Spawns `codex app-server` per session over JSON-RPC, exposes model,
 * reasoning and fast settings, and routes the dynamic `delegate` tool to rooms.
 */
export class CodexRuntimeAdapter implements RuntimeAdapter {
  readonly id: string
  private readonly now: () => number
  private readonly idFactory: () => string
  private modelCache: { at: number; models: RuntimeModel[] } | null = null

  constructor(private readonly options: CodexRuntimeAdapterOptions = {}) {
    this.id = options.id ?? 'codex'
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
  }

  /** Probe the installed Codex CLI version and availability. */
  async probe(): Promise<RuntimeProbeResult> {
    try {
      const probe = await probeCodexVersion({
        ...(this.options.locate ? { locate: this.options.locate } : {}),
        ...(this.options.spawn ? { spawn: this.options.spawn } : {})
      })
      return probeResult(probe)
    } catch (error) {
      return {
        available: false,
        reason: error instanceof Error ? error.message : String(error)
      }
    }
  }

  /** Capabilities Codex app-server supports: approvals, questions, steer, resume and settings. */
  async capabilities(): Promise<RuntimeCapabilities> {
    return structuredClone(CAPABILITIES)
  }

  /** Open a fresh Codex thread or resume a persisted thread id with its settings. */
  async openSession(request: OpenSessionRequest = {}): Promise<RuntimeSession> {
    const workspacePath = request.workspace?.path?.trim()
    if (!workspacePath) throw new Error('Codex session requires a workspace directory')
    const sessionId = request.sessionId?.trim() || this.idFactory()
    const nativeRef = nativeRefOf(request)
    const model = request.model ?? metadataString(request, 'model')
    const reasoningEffort = request.reasoningEffort ?? metadataString(request, 'reasoningEffort')
    const fastMode = request.fastMode ?? metadataBoolean(request, 'fastMode')
    const appServer = appServerOptions(this.options)
    return CodexRuntimeSession.open({
      id: sessionId,
      workspacePath,
      ...(nativeRef ? { nativeRef } : {}),
      ...(model ? { model } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(fastMode !== undefined ? { fastMode } : {}),
      ...(this.options.delegate ? { delegate: this.options.delegate } : {}),
      ...(this.options.approvalPolicy ? { approvalPolicy: this.options.approvalPolicy } : {}),
      ...(this.options.sandbox ? { sandbox: this.options.sandbox } : {}),
      appServer,
      now: this.now,
      idFactory: this.idFactory
    })
  }

  /** Read the installed Codex model catalog, cached briefly to pick up updates. */
  async listModels(): Promise<RuntimeModel[]> {
    if (this.modelCache && this.now() - this.modelCache.at < MODEL_CACHE_MS) {
      return structuredClone(this.modelCache.models)
    }
    const server = new CodexAppServer({
      ...appServerOptions(this.options),
      requestTimeoutMs: this.options.requestTimeoutMs ?? MODEL_LIST_TIMEOUT_MS
    })
    try {
      await server.initialize()
      const result = await server.request<{ data?: RawModel[] }>('model/list', { limit: 100 })
      const models = (Array.isArray(result?.data) ? result.data : [])
        .map(toRuntimeModel)
        .filter((model): model is RuntimeModel => Boolean(model))
      this.modelCache = { at: this.now(), models }
      return structuredClone(models)
    } finally {
      await server.dispose().catch(() => undefined)
    }
  }
}
