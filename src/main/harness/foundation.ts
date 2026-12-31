import { dirname, join } from 'node:path'
import type { AcpProfile } from '../../shared/harness/acp'
import type { RuntimeAdapter } from '../../shared/harness/runtime'
import type { OpenCodePort } from '../opencode/port'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import {
  AcpRuntimeAdapter,
  type AcpRuntimeAdapterOptions
} from './acp-adapter'
import { ClaudeRuntimeAdapter, type ClaudeRuntimeAdapterOptions } from './claude-adapter'
import { CodexRuntimeAdapter } from './codex-adapter'
import { DelegationGraph } from './delegation'
import type { DelegateSessionPort } from './delegate-tools'
import { FakeRuntimeAdapter } from './fake-adapter'
import type { HostToolRegistry } from './host-tools'
import { OpenCodeRuntimeAdapter } from './opencode-adapter'
import { RuntimeAdapterRegistry } from './registry'
import { PeerRoomOrchestrator } from './room-orchestrator'
import { RoomRegistry } from './room-registry'
import { RoomStore } from './room-store'
import { HarnessStore } from './store'

/** Options for wiring Slice 1 services in tests or app composition. */
export interface HarnessFoundationOptions {
  /** App-managed workspace root for rooms and participants; never the project folder. */
  workspaceRoot?: string
  /** Existing OpenCode port to expose as the `opencode` runtime adapter. */
  port?: OpenCodePort
  /** Additional runtime adapters registered beside the built-in fake adapter. */
  adapters?: RuntimeAdapter[]
  /** Late-bound delegate tool port exposed to Codex dynamic tools. */
  delegate?: DelegateSessionPort
  /** Host tool handlers exposed to Claude sessions through an in-process SDK MCP server. */
  hostTools?: HostToolRegistry
  /** Claude adapter overrides used by composition and tests. */
  claude?: ClaudeRuntimeAdapterOptions
  /** ACP launch profiles to register as `acp:<profileId>` adapters. */
  acpProfiles?: AcpProfile[]
  /** Shared ACP adapter overrides used by composition and tests. */
  acp?: Omit<AcpRuntimeAdapterOptions, 'profile'>
  /** Shared app database; composition owns and closes it. Omit to own `databaseFile`. */
  database?: AppDatabase
  now?: () => number
  idFactory?: () => string
}

/** The harness services wired behind the experimental opt-in flag. */
export interface HarnessFoundation {
  store: HarnessStore
  roomStore: RoomStore
  rooms: RoomRegistry
  registry: RuntimeAdapterRegistry
  fakeAdapter: FakeRuntimeAdapter
  tasks: DelegationGraph
  orchestrator: PeerRoomOrchestrator
  /** Close the database only when this foundation opened its own connection. */
  close(): void
}

function defaultWorkspaceRoot(databaseFile: string): string {
  const root =
    databaseFile === ':memory:' ? join(process.cwd(), 'harness-orchestrator.db') : databaseFile
  return join(dirname(root), 'harness-workspaces')
}

type HarnessClock = Pick<HarnessFoundationOptions, 'now' | 'idFactory'>

function registerAdapters(
  registry: RuntimeAdapterRegistry,
  options: HarnessFoundationOptions,
  clock: HarnessClock
): void {
  const provided = new Set((options.adapters ?? []).map((adapter) => adapter.id))
  const registerDefault = (id: string, create: () => RuntimeAdapter): void => {
    if (!provided.has(id)) registry.register(create())
  }
  if (options.port && !provided.has('opencode')) {
    registry.register(new OpenCodeRuntimeAdapter({ port: options.port, ...clock }))
  }
  registerDefault(
    'codex',
    () =>
      new CodexRuntimeAdapter({
        ...(options.delegate ? { delegate: options.delegate } : {}),
        ...clock
      })
  )
  registerDefault(
    'claude',
    () =>
      new ClaudeRuntimeAdapter({
        ...(options.hostTools ? { hostTools: options.hostTools } : {}),
        ...options.claude,
        ...clock
      })
  )
  for (const profile of options.acpProfiles ?? []) {
    const id = `acp:${profile.id}`
    registerDefault(
      id,
      () =>
        new AcpRuntimeAdapter({
          ...(options.hostTools ? { hostTools: options.hostTools } : {}),
          ...options.acp,
          profile,
          ...clock
        })
    )
  }
  for (const adapter of options.adapters ?? []) {
    if (!registry.has(adapter.id)) registry.register(adapter)
  }
}

/**
 * When to use: app composition when the experimental harness orchestrator is
 * enabled. Builds the new userData store, adapter registry, fake/OpenCode
 * adapters, delegation graph and peer-room orchestrator without touching
 * legacy OpenCode paths.
 */
export function createHarnessFoundation(
  databaseFile: string,
  options: HarnessFoundationOptions = {}
): HarnessFoundation {
  const owned = options.database ? null : openAppDatabase(databaseFile)
  const db = options.database?.db ?? owned!.db
  const store = new HarnessStore(db)
  const roomStore = new RoomStore(db)
  const registry = new RuntimeAdapterRegistry()
  const fakeAdapter = new FakeRuntimeAdapter({
    ...(options.now ? { clock: options.now } : {}),
    ...(options.idFactory ? { idFactory: options.idFactory } : {})
  })
  registry.register(fakeAdapter)
  const clock = {
    ...(options.now ? { now: options.now } : {}),
    ...(options.idFactory ? { idFactory: options.idFactory } : {})
  }
  registerAdapters(registry, options, clock)
  const rooms = new RoomRegistry(roomStore, {
    workspaceRoot: options.workspaceRoot ?? defaultWorkspaceRoot(databaseFile),
    ...(options.now ? { now: options.now } : {}),
    ...(options.idFactory ? { idFactory: options.idFactory } : {})
  })
  const tasks = new DelegationGraph(store, {
    ...(options.now ? { now: options.now } : {}),
    ...(options.idFactory ? { idFactory: options.idFactory } : {})
  })
  const orchestrator = new PeerRoomOrchestrator({
    rooms,
    roomStore,
    sessions: store,
    graph: tasks,
    registry,
    ...(options.now ? { now: options.now } : {}),
    ...(options.idFactory ? { idFactory: options.idFactory } : {})
  })
  return {
    store,
    roomStore,
    rooms,
    registry,
    fakeAdapter,
    tasks,
    orchestrator,
    close() {
      owned?.close()
    }
  }
}
