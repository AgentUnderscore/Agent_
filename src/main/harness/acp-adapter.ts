import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import type { AgentCapabilities } from '@agentclientprotocol/sdk'
import { acpAdapterId, type AcpProfile } from '../../shared/harness/acp'
import type {
  OpenSessionRequest,
  RuntimeAdapter,
  RuntimeCapabilities,
  RuntimeModel,
  RuntimeProbeResult,
  RuntimeSession
} from '../../shared/harness/runtime'
import {
  capabilitiesFromSession,
  fallbackAcpCapabilities,
  runtimeModelsFrom,
  sessionConfigFrom,
  type AcpSessionConfig
} from './acp-config'
import { AcpClientTransport } from './acp-transport'
import { resolveAcpLaunch } from './acp-profiles'
import { AcpRuntimeSession } from './acp-runtime-session'
import type { AcpSdk } from './acp-sdk'
import type { HostToolRegistry } from './host-tools'
import { withTimeout } from './with-timeout'
import {
  metadataString,
  nativeRefFrom,
  probeSafely,
  requireWorkspace,
  sessionTuningOptions
} from './records'

const DISCOVERY_TTL_MS = 5 * 60 * 1000
const REQUEST_TIMEOUT_MS = 20_000

/** Options for constructing one ACP runtime adapter for a launch profile. */
export interface AcpRuntimeAdapterOptions {
  profile: AcpProfile
  hostTools?: HostToolRegistry
  bridgeDir?: string
  spawn?: typeof import('node:child_process').spawn
  sdk?: AcpSdk
  now?: () => number
  idFactory?: () => string
  requestTimeoutMs?: number
  disposeTimeoutMs?: number
  discoveryTtlMs?: number
  discoveryWorkspace?: string
}

interface AcpDiscovery {
  agentName?: string
  version?: string
  agentCapabilities: AgentCapabilities | null
  config: AcpSessionConfig
}

function discoveryCwd(options: AcpRuntimeAdapterOptions): string {
  return options.discoveryWorkspace ?? tmpdir()
}

async function discoverCapabilities(options: AcpRuntimeAdapterOptions): Promise<AcpDiscovery> {
  const launch = resolveAcpLaunch(options.profile)
  const timeout = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS
  const transport = await AcpClientTransport.connect({
    command: launch.command,
    args: launch.args,
    env: launch.env,
    cwd: discoveryCwd(options),
    ...(options.spawn ? { spawn: options.spawn } : {}),
    ...(options.sdk ? { sdk: options.sdk } : {}),
    disposeTimeoutMs: options.disposeTimeoutMs,
    handlers: {
      update: () => undefined,
      requestPermission: async () => ({ outcome: { outcome: 'cancelled' as const } }),
      readTextFile: async () => {
        throw new Error('File reads are not available during ACP discovery')
      },
      writeTextFile: async () => {
        throw new Error('File writes are not available during ACP discovery')
      }
    }
  })
  try {
    const sdk = transport.sdk
    const agent = transport.connection.agent
    const init = await withTimeout(
      agent.request(sdk.methods.agent.initialize, {
        protocolVersion: 1,
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
          terminal: false
        },
        clientInfo: { name: 'agent-underscore', title: 'Agent_', version: '0.1.0' }
      }),
      timeout,
      'ACP initialize timed out'
    )
    if (init.protocolVersion !== 1) {
      throw new Error(`Unsupported ACP protocol version: ${String(init.protocolVersion)}`)
    }
    const response = await withTimeout(
      agent.request(sdk.methods.agent.session.new, {
        cwd: discoveryCwd(options),
        mcpServers: []
      }),
      timeout,
      'ACP session/new timed out'
    )
    const config = sessionConfigFrom(response.sessionId, response)
    if (init.agentCapabilities?.sessionCapabilities?.close) {
      try {
        await withTimeout(
          agent.request(sdk.methods.agent.session.close, { sessionId: response.sessionId }),
          1000,
          'ACP session/close timed out'
        )
      } catch {
        // Discovery is about to end the process anyway.
      }
    }
    const info = init.agentInfo
    return {
      ...(info?.name ? { agentName: info.name } : {}),
      ...(info?.version ? { version: info.version } : {}),
      agentCapabilities: init.agentCapabilities ?? null,
      config
    }
  } finally {
    await transport.close().catch(() => undefined)
  }
}

/**
 * When to use: the room catalog or an orchestrator participant needs to run an
 * external ACP agent defined by one launch profile. Owns profile launch,
 * cached capability/model discovery from a short-lived ACP session, probing
 * and opening real runtime sessions.
 */
export class AcpRuntimeAdapter implements RuntimeAdapter {
  readonly id: string
  readonly name: string
  private readonly now: () => number
  private readonly idFactory: () => string
  private cache: { at: number; value: AcpDiscovery } | null = null
  private inflight: Promise<AcpDiscovery> | null = null

  constructor(private readonly options: AcpRuntimeAdapterOptions) {
    this.id = acpAdapterId(options.profile.id)
    this.name = options.profile.name
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
  }

  private async discover(): Promise<AcpDiscovery> {
    const ttl = this.options.discoveryTtlMs ?? DISCOVERY_TTL_MS
    if (this.cache && this.now() - this.cache.at < ttl) return this.cache.value
    if (this.inflight) return this.inflight
    const task = discoverCapabilities(this.options)
      .then((value) => {
        this.cache = { at: this.now(), value }
        return value
      })
      .finally(() => {
        if (this.inflight === task) this.inflight = null
      })
    this.inflight = task
    return task
  }

  /** Probe the profile command and its ACP initialize handshake. */
  probe(): Promise<RuntimeProbeResult> {
    return probeSafely(async () => {
      try {
        const discovered = await this.discover()
        return {
          available: true,
          ...(discovered.version ? { version: discovered.version } : {})
        }
      } catch (error) {
        return {
          available: false,
          reason: error instanceof Error ? error.message : String(error)
        }
      }
    })
  }

  /** Capabilities derived from the agent's advertised modes and config options. */
  async capabilities(): Promise<RuntimeCapabilities> {
    try {
      const discovered = await this.discover()
      return capabilitiesFromSession({
        agentCapabilities: discovered.agentCapabilities,
        config: discovered.config
      })
    } catch {
      return fallbackAcpCapabilities()
    }
  }

  /** Model catalog built from the agent's model and thought-level config options. */
  async listModels(): Promise<RuntimeModel[]> {
    try {
      const discovered = await this.discover()
      return runtimeModelsFrom(discovered.config)
    } catch {
      return []
    }
  }

  /** Open a fresh ACP session or resume a persisted native session id. */
  async openSession(request: OpenSessionRequest = {}): Promise<RuntimeSession> {
    const workspacePath = requireWorkspace(request, 'ACP')
    const launch = resolveAcpLaunch(this.options.profile)
    const sessionId = request.sessionId?.trim() || this.idFactory()
    const nativeRef = nativeRefFrom(request, ['nativeRef', 'acpSessionId', 'sessionRef'])
    const model = request.model ?? metadataString(request, 'model')
    const reasoningEffort = request.reasoningEffort ?? metadataString(request, 'reasoningEffort')
    const mode = request.mode ?? metadataString(request, 'mode')
    return AcpRuntimeSession.open({
      id: sessionId,
      workspacePath,
      command: launch.command,
      args: launch.args,
      env: launch.env,
      ...(nativeRef ? { nativeRef } : {}),
      ...sessionTuningOptions({ model, reasoningEffort }),
      ...(mode ? { mode } : {}),
      ...(this.options.hostTools ? { hostTools: this.options.hostTools } : {}),
      ...(this.options.bridgeDir ? { bridgeDir: this.options.bridgeDir } : {}),
      ...(this.options.spawn ? { spawn: this.options.spawn } : {}),
      ...(this.options.sdk ? { sdk: this.options.sdk } : {}),
      now: this.now,
      idFactory: this.idFactory,
      ...(this.options.requestTimeoutMs !== undefined
        ? { requestTimeoutMs: this.options.requestTimeoutMs }
        : {}),
      ...(this.options.disposeTimeoutMs !== undefined
        ? { disposeTimeoutMs: this.options.disposeTimeoutMs }
        : {})
    })
  }
}
