import type {
  AgentCapabilities,
  InitializeResponse,
  LoadSessionResponse,
  McpServer,
  NewSessionResponse,
  ResumeSessionResponse,
  SetSessionConfigOptionResponse,
  SetSessionModeResponse
} from '@agentclientprotocol/sdk'
import { randomUUID } from 'node:crypto'
import { AcpEventMapper } from './acp-event-map'
import { HostMcpBridge } from './acp-host-bridge'
import { AcpRequestBroker } from './acp-request-broker'
import { AcpClientTransport, type AcpTransportHandlers } from './acp-transport'
import {
  configSelectionFor,
  modeAvailable,
  sessionConfigFrom,
  updateSessionConfig,
  updateSessionMode,
  type AcpSessionConfig
} from './acp-config'
import type { AcpSessionOptions, AcpSessionState } from './acp-session-state'
import { handleTransportExit } from './acp-session-lifecycle'
import { AcpWorkspaceFs } from './acp-workspace-fs'
import { RuntimeEventQueue } from './runtime-event-queue'
import { withTimeout } from './with-timeout'

const PROTOCOL_VERSION = 1

function createPendingState(
  options: AcpSessionOptions,
  now: () => number,
  idFactory: () => string
): AcpSessionState {
  const state = {
    id: options.id,
    nativeRef: options.nativeRef ?? '',
    workspacePath: options.workspacePath,
    queue: new RuntimeEventQueue(),
    mapper: new AcpEventMapper(options.id, now),
    broker: null as unknown as AcpRequestBroker,
    fs: new AcpWorkspaceFs(options.workspacePath),
    hostBridge: null as HostMcpBridge | null,
    transport: undefined as unknown as AcpClientTransport,
    sdk: undefined as unknown as import('./acp-sdk').AcpSdk,
    config: null,
    agentCapabilities: null,
    now,
    idFactory,
    turnId: null,
    interruptMode: null,
    queued: [],
    closed: false,
    loading: false,
    closePromise: null,
    closeSupported: false,
    requestTimeoutMs: options.requestTimeoutMs ?? 20_000
  } as AcpSessionState
  state.broker = new AcpRequestBroker({
    sessionId: options.id,
    now,
    idFactory,
    emit: (event) => state.queue.push(event),
    turnId: () => state.turnId ?? undefined
  })
  return state
}

function connectHandlers(state: AcpSessionState): AcpTransportHandlers {
  return {
    update: (notification: import('@agentclientprotocol/sdk').SessionNotification): void => {
      if (state.closed || state.loading) return
      if (String(notification.sessionId) !== state.nativeRef) return
      for (const event of state.mapper.map(notification)) state.queue.push(event)
    },
    requestPermission: (params: import('@agentclientprotocol/sdk').RequestPermissionRequest) => {
      if (state.closed || String(params.sessionId) !== state.nativeRef) {
        return Promise.resolve({ outcome: { outcome: 'cancelled' as const } })
      }
      return state.broker.handlePermission(params)
    },
    readTextFile: (params: import('@agentclientprotocol/sdk').ReadTextFileRequest) => {
      if (String(params.sessionId) !== state.nativeRef) {
        return Promise.reject(new Error('Unknown ACP session'))
      }
      return state.fs.read(params)
    },
    writeTextFile: (params: import('@agentclientprotocol/sdk').WriteTextFileRequest) => {
      if (String(params.sessionId) !== state.nativeRef) {
        return Promise.reject(new Error('Unknown ACP session'))
      }
      return state.fs.write(params)
    }
  }
}

function resumeCapability(agentCapabilities: AgentCapabilities | null): {
  resume: boolean
  load: boolean
} {
  return {
    resume: Boolean(agentCapabilities?.sessionCapabilities?.resume),
    load: Boolean(agentCapabilities?.loadSession)
  }
}

async function restoreNativeSession(
  state: AcpSessionState,
  options: AcpSessionOptions,
  nativeRef: string | undefined,
  mcpServers: McpServer[]
): Promise<AcpSessionConfig | null> {
  const caps = resumeCapability(state.agentCapabilities)
  if (!nativeRef || (!caps.resume && !caps.load)) return null
  const agent = state.transport.connection.agent
  const methods = state.sdk.methods
  const timeout = state.requestTimeoutMs
  const request = { sessionId: nativeRef, cwd: options.workspacePath, mcpServers }
  state.loading = true
  try {
    if (caps.resume) {
      try {
        const response = await withTimeout(
          agent.request<ResumeSessionResponse>(methods.agent.session.resume as string, request),
          timeout,
          'ACP session/resume timed out'
        )
        state.nativeRef = nativeRef
        return sessionConfigFrom(nativeRef, response)
      } catch {
        // The agent may still be able to load the persisted session.
      }
    }
    if (caps.load) {
      try {
        const response = await withTimeout(
          agent.request<LoadSessionResponse>(methods.agent.session.load as string, request),
          timeout,
          'ACP session/load timed out'
        )
        state.nativeRef = nativeRef
        return sessionConfigFrom(nativeRef, response)
      } catch {
        // The native session is gone or could not be restored; fall through fresh.
      }
    }
    return null
  } finally {
    state.loading = false
  }
}

async function requestSession(
  state: AcpSessionState,
  options: AcpSessionOptions,
  mcpServers: McpServer[]
): Promise<AcpSessionConfig> {
  const restored = await restoreNativeSession(
    state,
    options,
    options.nativeRef?.trim(),
    mcpServers
  )
  if (restored) return restored
  const agent = state.transport.connection.agent
  const methods = state.sdk.methods
  const response = await withTimeout(
    agent.request<NewSessionResponse>(methods.agent.session.new as string, {
      cwd: options.workspacePath,
      mcpServers
    }),
    state.requestTimeoutMs,
    'ACP session/new timed out'
  )
  state.nativeRef = response.sessionId
  return sessionConfigFrom(response.sessionId, response)
}

async function applyModeTuning(state: AcpSessionState, mode: string | undefined): Promise<void> {
  const config = state.config
  if (!config || !mode || !modeAvailable(config, mode)) return
  const agent = state.transport.connection.agent
  const methods = state.sdk.methods
  if (config.modes && config.modes.availableModes.length > 0) {
    if (config.modes.currentModeId === mode) return
    await withTimeout(
      agent.request<SetSessionModeResponse | void>(methods.agent.session.setMode as string, {
        sessionId: state.nativeRef,
        modeId: mode
      }),
      state.requestTimeoutMs,
      'ACP session/set_mode timed out'
    )
    updateSessionMode(config, mode)
    return
  }
  const option = config.configOptions.find(
    (item) => item.type === 'select' && (item.category === 'mode' || item.id === 'mode')
  )
  if (option && option.type === 'select' && option.currentValue !== mode) {
    const response = await withTimeout(
      agent.request<SetSessionConfigOptionResponse>(
        methods.agent.session.setConfigOption as string,
        { sessionId: state.nativeRef, configId: option.id, value: mode }
      ),
      state.requestTimeoutMs,
      'ACP session/set_config_option timed out'
    )
    updateSessionConfig(config, response.configOptions)
  }
}

async function applyOptionTuning(
  state: AcpSessionState,
  kind: 'model' | 'reasoningEffort',
  desired: string | undefined
): Promise<void> {
  const config = state.config
  if (!config) return
  const selection = configSelectionFor(config, kind, desired)
  if (!selection) return
  const response = await withTimeout(
    state.transport.connection.agent.request<SetSessionConfigOptionResponse>(
      state.sdk.methods.agent.session.setConfigOption as string,
      { sessionId: state.nativeRef, ...selection }
    ),
    state.requestTimeoutMs,
    'ACP session/set_config_option timed out'
  )
  updateSessionConfig(config, response.configOptions)
}

async function initializeAndOpen(
  state: AcpSessionState,
  options: AcpSessionOptions,
  mcpServers: McpServer[]
): Promise<void> {
  const transport = state.transport
  const sdk = transport.sdk
  const init = await withTimeout(
    transport.connection.agent.request<InitializeResponse>(sdk.methods.agent.initialize as string, {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: false
      },
      clientInfo: options.clientInfo ?? {
        name: 'agent-underscore',
        title: 'Agent_',
        version: '0.1.0'
      }
    }),
    state.requestTimeoutMs,
    'ACP initialize timed out'
  )
  if (init.protocolVersion !== PROTOCOL_VERSION) {
    throw new Error(`Unsupported ACP protocol version: ${String(init.protocolVersion)}`)
  }
  state.agentCapabilities = init.agentCapabilities ?? null
  state.closeSupported = Boolean(init.agentCapabilities?.sessionCapabilities?.close)
  state.config = await requestSession(state, options, mcpServers)
  await applyModeTuning(state, options.mode)
  await applyOptionTuning(state, 'model', options.model)
  await applyOptionTuning(state, 'reasoningEffort', options.reasoningEffort)
}

/**
 * When to use: opening one ACP runtime session needs the host MCP bridge,
 * transport connection, initialize handshake, session/new or resume/load,
 * capability capture and requested mode/model/reasoning tuning. Cleans up
 * partially opened processes and bridge listeners on failure.
 */
export async function openAcpSessionState(options: AcpSessionOptions): Promise<AcpSessionState> {
  const now = options.now ?? Date.now
  const idFactory = options.idFactory ?? randomUUID
  const state = createPendingState(options, now, idFactory)
  const hostBridge = options.hostTools
    ? await HostMcpBridge.open({
        registry: options.hostTools,
        sessionId: options.id,
        ...(options.bridgeDir ? { bridgeDir: options.bridgeDir } : {})
      })
    : null
  state.hostBridge = hostBridge
  let transport: AcpClientTransport | null = null
  try {
    transport = await AcpClientTransport.connect({
      command: options.command,
      args: options.args ?? [],
      ...(options.env ? { env: options.env } : {}),
      cwd: options.workspacePath,
      ...(options.spawn ? { spawn: options.spawn } : {}),
      ...(options.sdk ? { sdk: options.sdk } : {}),
      ...(options.clientInfo ? { clientInfo: options.clientInfo } : {}),
      disposeTimeoutMs: options.disposeTimeoutMs ?? 2500,
      handlers: connectHandlers(state),
      onExit: (error) => handleTransportExit(state, error)
    })
    state.transport = transport
    state.sdk = transport.sdk
    await initializeAndOpen(state, options, hostBridge ? [hostBridge.mcpServer] : [])
    return state
  } catch (error) {
    await transport?.close().catch(() => undefined)
    await hostBridge?.close().catch(() => undefined)
    throw error
  }
}
