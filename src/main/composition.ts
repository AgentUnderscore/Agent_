import { app, shell } from 'electron'
import { join } from 'node:path'
import type { Chat } from '../shared/chat-types'
import type { Bot } from '../shared/types'
import { BotRegistry } from './bots/registry'
import { ChatRegistry } from './chats/registry'
import { ChatRunner } from './chats/runner'
import { createChatStack } from './chat-stack'
import { createCore, type Core } from './core'
import { WorkspaceProvider } from './computer/workspace-provider'
import type { OsFileApi } from './computer/provider'
import { DecisionService } from './decisions/service'
import type { ScreenService } from './screen/service'
import type { OpenCodePort } from './opencode/port'
import { OpenCodeSupervisor } from './opencode/supervisor'
import { ProjectRegistry } from './projects/registry'
import { RoleRegistry } from './roles/registry'
import { McpRegistry } from './mcp/registry'
import { McpBrokerService } from './mcp/broker/service'
import { McpMaterializer } from './mcp/materializer'
import { McpDiscovery } from './mcp/discovery-service'
import type { McpBridge } from './mcp/bridge'
import { CredentialStore } from './credentials/store'
import { SettingsService } from './settings'
import { TeamRegistry } from './teams/registry'
import { type ImagesFolderResolver } from './workspaces/images'
import { WorkspaceLocations } from './workspaces/locations'
import { createTerminal, type TerminalRuntime } from './terminal/runtime'
import { broadcastTerminalActivity } from './terminal/activity'
import { createReviewStack, createSchedulingStack } from './schedules/composition'
import type { ScheduleLog } from './schedules/log'
import type { ScheduleProposalService } from './schedules/proposals'
import type { ScheduleBridge } from './schedules/bridge'
import type { SchedulerService } from './schedules/service'
import type { ScheduleEstimator } from './schedules/estimate'
import { ForkService } from './sessions/fork-service'
import { SessionForkStore } from './sessions/forks'
import type { ToolboxBridge } from './tools/bridge'
import { ToolboxService } from './tools/service'
import type { A2uiBridge } from './a2ui/bridge'
import type { A2uiService } from './a2ui/service'
import type { BrowserBridge } from './browser/bridge'
import type { BrowserService } from './browser/service'
import { createElectronUpdateBackend } from './updates/backend'
import { UpdateService } from './updates/service'
import type { HarnessService } from './harness/service'
import type { HarnessFoundation } from './harness/foundation'
import { A2aServerService } from './a2a/service'
import { defaultA2aServerSettings } from '../shared/a2a-server'
import type { HostToolRegistry } from './harness/host-tools'
import type { DelegateBridge } from './harness/delegate-bridge'
import type { PeerRoomOrchestrator } from './harness/room-orchestrator'
import type { MemoryBridge } from './memory/bridge'
import { AcpProfileAdapters } from './harness/acp-adapters'
import { effectiveAcpProfiles } from './harness/acp-profiles'
import { ProfileAdapterSync } from './harness/profile-adapters'
import { createRemoteRuntimeAdapter } from './harness/remote-adapters'
import type { RemoteProfile } from '../shared/harness/remote'
import { remoteProfileSecretKey } from '../shared/harness/remote'
import { createDelegatePort, createHarnesses, createHarnessOrchestrator } from './harness/wiring'
import { DEFAULT_UPDATE_SETTINGS } from '../shared/update'
import { defaultUpdateChannel, type AppChannel } from '../shared/channel'
import { createMcpWiring, wireBroker } from './mcp-wiring'
import { openAppDatabase, type AppDatabase } from './storage/database'
import type { SessionForkRepository } from './storage/domain-ports'
import { migrateLegacyDomains } from './storage/domain-storage'
import { runStartupStorageMaintenance } from './storage/maintenance'
import { StorageService } from './storage/storage-service'
import { A2aTaskStore, listTaskExposureIds } from './a2a/task-store'
import { A2A_TOKEN_SECRET_KEY, SecretStore } from './storage/secrets'
import { SafeStorageCipher } from './credentials/safe-storage'
import { migrateLegacyA2aToken } from './storage/a2a-token-migration'
import { migrateLegacyMcpSecrets } from './storage/mcp-secrets-migration'
import { createMemoryStack, type MemoryStack } from './memory/composition'

/** The wired services that IPC and the supervisor depend on. */
export interface Services {
  channel: AppChannel
  /** The one migrated app SQLite connection; closed centrally during quit. */
  database: AppDatabase
  /** Effective storage location and the pending move workflow. */
  storage: StorageService
  /** Curated memory store with hybrid recall and host tools. */
  memory: MemoryStack['memory']
  /** Reviewable self-learning candidates and explicit usefulness feedback. */
  memoryLearning: MemoryStack['learning']
  /** Memory embedding provider settings/status and rebuild consent flow. */
  memorySettings: MemoryStack['memorySettings']
  /** Background embedding outbox worker; started after ready, stopped before DB close. */
  memoryWorker: MemoryStack['memoryWorker']
  /** Encrypted named secrets (A2A token, future MCP env/headers). */
  secrets: SecretStore
  /** Settles after the one-time startup migrations that need Electron ready. */
  ready: Promise<void>
  registry: BotRegistry
  roles: RoleRegistry
  teams: TeamRegistry
  projects: ProjectRegistry
  chats: ChatRegistry
  chatRunner: ChatRunner
  port: OpenCodePort
  supervisor: OpenCodeSupervisor
  /** The app-owned link from each fork back to the session it copied. */
  forks: SessionForkStore
  /** Forks a session and records that link in one call. */
  forkService: ForkService
  settings: SettingsService
  /** The app-owned MCP server list, persisted with settings. */
  mcp: McpRegistry
  /** Writes the enabled MCP servers into each workspace config. */
  mcpConfig: McpMaterializer
  /** Servers the user installed in OpenCode's own global config. */
  mcpDiscovery: McpDiscovery
  /** OAuth client credentials used when a server's env vars are absent. */
  credentials: CredentialStore
  /** Runs OAuth for preset servers, keeping tokens in the keychain and memory. */
  broker: McpBrokerService
  locations: WorkspaceLocations
  terminal: TerminalRuntime
  scheduler: SchedulerService
  scheduleEstimator: ScheduleEstimator
  scheduleLog: ScheduleLog
  /** The folder generated images belong in, resolved per project when given. */
  images: ImagesFolderResolver
  /** The review queue for agent-authored schedules. */
  scheduleProposals: ScheduleProposalService
  toolbox: ToolboxService
  /** Registers the Toolbox tools with OpenCode; closed on quit. */
  toolboxBridge: ToolboxBridge
  /** Registers the schedule proposal tool with OpenCode; closed on quit. */
  scheduleBridge: ScheduleBridge
  /** Registers the MCP server lookup tool with OpenCode; closed on quit. */
  mcpBridge: McpBridge
  /** Registers the A2UI render tool with OpenCode; closed on quit. */
  a2uiBridge: A2uiBridge
  /** Persists and delivers A2UI surfaces and structured actions. */
  a2ui: A2uiService
  /** The embedded Chromium the Browser panel and browser_* tools drive. */
  browser: BrowserService
  /** Registers the browser tools with OpenCode; closed on quit. */
  browserBridge: BrowserBridge
  /** The universal typed decision model client any main-process feature can call. */
  decisions: DecisionService
  /** Automatic update checks, state pushes and restart/dismiss actions. */
  updates: UpdateService
  /** Installed harness versions, update checks and explicit harness upgrades. */
  harnesses: HarnessService
  /** Experimental Slice 1 harness foundation; present only when opted in. */
  harnessOrchestrator?: HarnessFoundation
  /** Keeps room ACP adapters synchronized with the user's profile settings. */
  acpAdapters?: AcpProfileAdapters
  /** Keeps remote OpenCode/A2A adapters in sync with saved profiles. */
  remoteAdapters?: ProfileAdapterSync<RemoteProfile>
  /** A2A v1.0 JSON-RPC server; present only with the harness orchestrator. */
  a2a?: A2aServerService
  /** Registers the memory host tools with OpenCode; closed on quit. */
  memoryBridge?: MemoryBridge
  /** Registers the peer-room delegate tool with OpenCode; present only when opted in. */
  delegateBridge?: DelegateBridge
  /** Screens untrusted text (browser pages, tool output, repo docs) with deterministic gates and Jev. */
  screen: ScreenService
  workspaceFor(bot: Bot): WorkspaceProvider
  /** Chat workspaces expose `.opencode` so generated subagents can be inspected. */
  workspaceForChat(chat: Chat): WorkspaceProvider
}

/** The OS file executor; only main may call these. */
const osFiles: OsFileApi = {
  openPath: (path) => shell.openPath(path),
  showItemInFolder: (path) => {
    shell.showItemInFolder(path)
  }
}

/**
 * The fork store and the service that records every fork it creates. They are
 * built together so no caller can create a fork without its source link.
 */
function createSessionForks(
  port: OpenCodePort,
  storageRoot: string,
  repository?: SessionForkRepository
): Pick<Services, 'forks' | 'forkService'> {
  const forks = new SessionForkStore(join(storageRoot, 'session-forks.json'), repository)
  return { forks, forkService: new ForkService(port, forks) }
}

/** Create automatic updates and keep them configured from saved settings. */
function createUpdates(settings: SettingsService, channel: AppChannel): UpdateService {
  const updates = new UpdateService({
    currentVersion: app.getVersion(),
    supported: app.isPackaged,
    defaultChannel: defaultUpdateChannel(channel),
    readSettings: async () => (await settings.read()).updates ?? DEFAULT_UPDATE_SETTINGS,
    backend: createElectronUpdateBackend()
  })
  settings.onUpdatesChanged = (next) => updates.configure(next)
  return updates
}

/** Create the opt-in orchestrator, ACP adapter controller and A2A server. */
function wireHarness(
  port: OpenCodePort,
  hostTools: HostToolRegistry,
  settings: SettingsService,
  orchestrator: { current: PeerRoomOrchestrator | null },
  registry: BotRegistry,
  teams: TeamRegistry,
  storageRoot: string,
  database: AppDatabase,
  secrets: SecretStore
): {
  foundation: HarnessFoundation | null
  acpAdapters: AcpProfileAdapters | undefined
  remoteAdapters: ProfileAdapterSync<RemoteProfile> | undefined
  a2a: A2aServerService | undefined
} {
  const foundation = createHarnessOrchestrator(
    port,
    createDelegatePort(() => orchestrator.current),
    hostTools,
    settings,
    storageRoot,
    database
  )
  orchestrator.current = foundation?.orchestrator ?? null
  const acpAdapters = foundation
    ? new AcpProfileAdapters(
        foundation.registry,
        async () => effectiveAcpProfiles((await settings.read()).acpProfiles),
        {
          hostTools,
          bridgeDir: join(storageRoot, 'harness-acp')
        }
      )
    : undefined
  if (acpAdapters) {
    void acpAdapters.refresh().catch((error: unknown) => {
      console.warn('[acp] profile discovery failed', error)
    })
  }
  const remoteAdapters = foundation
    ? new ProfileAdapterSync<RemoteProfile>(
        foundation.registry,
        async () => (await settings.read()).remoteProfiles ?? [],
        (profile) =>
          createRemoteRuntimeAdapter(profile, {
            readSecret: () => secrets.get(remoteProfileSecretKey(profile))
          })
      )
    : undefined
  if (remoteAdapters) {
    void remoteAdapters.refresh().catch((error: unknown) => {
      console.warn('[remote] profile setup failed', error)
    })
  }
  const a2a = foundation
    ? new A2aServerService({
        orchestrator: foundation.orchestrator,
        directories: { bots: registry, teams },
        readSettings: async () => (await settings.read()).a2aServer ?? defaultA2aServerSettings(),
        readToken: () => secrets.get(A2A_TOKEN_SECRET_KEY),
        tokenPersisted: () => secrets.isPersisted(A2A_TOKEN_SECRET_KEY),
        secureStorageAvailable: () => secrets.available(),
        taskStoreFor: (exposureId) => new A2aTaskStore(database.db, exposureId),
        listStoredExposureIds: async () => listTaskExposureIds(database.db)
      })
    : undefined
  return { foundation, acpAdapters, remoteAdapters, a2a }
}

/** Tool storage beside the app's other data. */
function createToolbox(storageRoot: string): ToolboxService {
  return new ToolboxService(join(storageRoot, 'tools'), join(storageRoot, 'tools.db'))
}

/** Terminal runtime wired to bots, chats and activity broadcasts. */
function createTerminalRuntime(registry: BotRegistry, chats: ChatRegistry): TerminalRuntime {
  return createTerminal({ registry, chats, notifyActivity: broadcastTerminalActivity })
}

/** Memory stack wired to the app database, registries and late-bound rooms. */
function memoryStack(
  settings: SettingsService,
  secrets: SecretStore,
  database: AppDatabase,
  core: Core,
  port: OpenCodePort,
  getOrchestrator: () => PeerRoomOrchestrator | null
): MemoryStack {
  return createMemoryStack({
    settings,
    secrets,
    database,
    chats: core.chats,
    projects: core.projects,
    registry: core.registry,
    port,
    getOrchestrator
  })
}

interface ServiceParts {
  channel: AppChannel
  database: AppDatabase
  storage: StorageService
  memory: MemoryStack
  secrets: SecretStore
  ready: Promise<void>
  core: Core
  mcp: ReturnType<typeof createMcpWiring>
  updates: UpdateService
  toolbox: ToolboxService
  review: ReturnType<typeof createReviewStack>
  scheduling: ReturnType<typeof createSchedulingStack>
  terminal: TerminalRuntime
  chat: ReturnType<typeof createChatStack>
  harness: ReturnType<typeof wireHarness>
  forks: Pick<Services, 'forks' | 'forkService'>
  harnesses: HarnessService
}

function assembleServices(parts: ServiceParts): Services {
  const { bridges, chatRunner, supervisor } = parts.chat
  const { harness } = parts
  return {
    channel: parts.channel,
    database: parts.database,
    storage: parts.storage,
    memory: parts.memory.memory,
    memoryLearning: parts.memory.learning,
    memorySettings: parts.memory.memorySettings,
    memoryWorker: parts.memory.memoryWorker,
    secrets: parts.secrets,
    ready: parts.ready,
    ...parts.core,
    ...parts.forks,
    credentials: parts.mcp.credentials,
    broker: parts.mcp.broker,
    decisions: parts.mcp.decisions,
    updates: parts.updates,
    harnesses: parts.harnesses,
    chatRunner,
    ...bridges,
    supervisor,
    terminal: parts.terminal,
    scheduler: parts.scheduling.scheduler,
    scheduleEstimator: parts.scheduling.scheduleEstimator,
    scheduleLog: parts.scheduling.scheduleLog,
    scheduleProposals: parts.review.scheduleProposals,
    toolbox: parts.toolbox,
    workspaceFor: (bot) => new WorkspaceProvider(bot.workspace, osFiles),
    workspaceForChat: (chat) => new WorkspaceProvider(chat.workspace, osFiles),
    ...(harness.foundation ? { harnessOrchestrator: harness.foundation } : {}),
    ...(harness.acpAdapters ? { acpAdapters: harness.acpAdapters } : {}),
    ...(harness.remoteAdapters ? { remoteAdapters: harness.remoteAdapters } : {}),
    ...(harness.a2a ? { a2a: harness.a2a } : {})
  }
}

function createSecrets(
  database: AppDatabase,
  storageRoot: string
): { secrets: SecretStore; ready: Promise<void> } {
  const secrets = new SecretStore(database.db, new SafeStorageCipher())
  const ready = app.whenReady().then(async () => {
    const settingsFile = join(storageRoot, 'settings.json')
    await migrateLegacyA2aToken({ settingsFile, secrets, db: database.db })
    await migrateLegacyMcpSecrets({ settingsFile, secrets, db: database.db })
  })
  return { secrets, ready }
}

function buildServices(
  channel: AppChannel,
  storageRoot: string,
  userData: string,
  database: AppDatabase
): Services {
  const { secrets, ready } = createSecrets(database, storageRoot)
  const domains = migrateLegacyDomains(database.db, storageRoot)
  const core = createCore(storageRoot, channel, secrets, domains)
  const { settings, locations, images, registry, roles, teams, projects, chats } = core
  const { credentials, adapterPort, broker, decisions } = createMcpWiring(
    settings,
    channel,
    storageRoot
  )
  const updates = createUpdates(settings, channel)
  const toolbox = createToolbox(storageRoot)
  const review = createReviewStack(storageRoot, registry, projects, chats, adapterPort, toolbox)
  const orchestratorRef: { current: PeerRoomOrchestrator | null } = { current: null }
  const currentOrchestrator = (): PeerRoomOrchestrator | null => orchestratorRef.current
  const memory = memoryStack(settings, secrets, database, core, adapterPort, currentOrchestrator)
  const { bridges, port, chatRunner, supervisor } = createChatStack({
    adapterPort,
    toolbox,
    scheduleProposals: review.scheduleProposals,
    settings,
    decisions,
    registry,
    chats,
    roles,
    locations,
    projects,
    teams,
    images,
    storageRoot,
    ...(domains.a2ui ? { a2uiRepository: domains.a2ui } : {}),
    memory: memory.tools,
    getOrchestrator: currentOrchestrator
  })
  const terminal = createTerminalRuntime(registry, chats)
  const scheduling = createSchedulingStack(storageRoot, review, {
    registry,
    settings,
    port,
    chats,
    projects,
    roles,
    teams,
    toolbox,
    images,
    links: memory.links
  })
  wireBroker(broker, core.mcpConfig, ready)
  const harness = wireHarness(
    port,
    bridges.hostTools,
    settings,
    orchestratorRef,
    registry,
    teams,
    storageRoot,
    database,
    secrets
  )
  return assembleServices({
    channel,
    database,
    storage: new StorageService({ storageRoot, userData }),
    memory,
    secrets,
    ready,
    core,
    mcp: { credentials, adapterPort, broker, decisions },
    updates,
    toolbox,
    review,
    scheduling,
    terminal,
    chat: { bridges, port, chatRunner, supervisor },
    harness,
    forks: createSessionForks(port, storageRoot, domains.forks ?? undefined),
    harnesses: createHarnesses(supervisor, port, settings)
  })
}

/** Construct the main-process services once at app startup. */
export function createServices(
  channel: AppChannel,
  storageRoot: string,
  userData: string
): Services {
  const database = openAppDatabase(join(storageRoot, 'harness-orchestrator.db'))
  try {
    runStartupStorageMaintenance(database.db)
    return buildServices(channel, storageRoot, userData, database)
  } catch (error) {
    database.close()
    throw error
  }
}
