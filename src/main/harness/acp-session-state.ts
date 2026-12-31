import type { AgentCapabilities } from '@agentclientprotocol/sdk'
import type { RuntimeInput } from '../../shared/harness/runtime'
import type { AcpSessionConfig } from './acp-config'
import type { AcpEventMapper } from './acp-event-map'
import type { HostMcpBridge } from './acp-host-bridge'
import type { AcpRequestBroker } from './acp-request-broker'
import type { AcpSdk } from './acp-sdk'
import type { AcpClientTransport } from './acp-transport'
import type { AcpWorkspaceFs } from './acp-workspace-fs'
import type { HostToolRegistry } from './host-tools'
import type { RuntimeEventQueue } from './runtime-event-queue'

/** Options for opening one ACP runtime session. */
export interface AcpSessionOptions {
  id: string
  workspacePath: string
  command: string
  args?: string[]
  env?: Record<string, string>
  nativeRef?: string
  model?: string
  reasoningEffort?: string
  mode?: string
  hostTools?: HostToolRegistry
  bridgeDir?: string
  spawn?: typeof import('node:child_process').spawn
  sdk?: AcpSdk
  now?: () => number
  idFactory?: () => string
  requestTimeoutMs?: number
  disposeTimeoutMs?: number
  clientInfo?: { name: string; title: string; version: string }
}

/** Mutable live state owned by one open ACP runtime session. */
export interface AcpSessionState {
  id: string
  nativeRef: string
  workspacePath: string
  queue: RuntimeEventQueue
  mapper: AcpEventMapper
  broker: AcpRequestBroker
  fs: AcpWorkspaceFs
  hostBridge: HostMcpBridge | null
  transport: AcpClientTransport
  sdk: AcpSdk
  config: AcpSessionConfig | null
  agentCapabilities: AgentCapabilities | null
  now: () => number
  idFactory: () => string
  turnId: string | null
  interruptMode: 'interrupt' | 'cancel' | null
  queued: RuntimeInput[]
  closed: boolean
  loading: boolean
  closePromise: Promise<void> | null
  closeSupported: boolean
  requestTimeoutMs: number
}
