import { app, shell } from 'electron'
import { join } from 'node:path'
import type { Chat } from '../shared/chat-types'
import type { Bot } from '../shared/types'
import { BotRegistry } from './bots/registry'
import { ChatRegistry } from './chats/registry'
import { ChatRunner } from './chats/runner'
import { createChatStack } from './chat-stack'
import { createCore } from './core'
import { WorkspaceProvider } from './computer/workspace-provider'
import type { OsFileApi } from './computer/provider'
import { createOpenCodeAdapters } from './opencode/adapter'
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
import { oauthServiceEnv } from './mcp/oauth'
import { CredentialStore } from './credentials/store'
import { SafeStorageCipher } from './credentials/safe-storage'
import { SettingsService } from './settings'
import { TeamRegistry } from './teams/registry'
import { type ImagesFolderResolver } from './workspaces/images'
import { WorkspaceLocations } from './workspaces/locations'
import { createTerminal, type TerminalRuntime } from './terminal/runtime'
import { broadcastTerminalActivity } from './terminal/activity'
import { ScheduleRegistry } from './schedules/registry'
import { ScheduleLog } from './schedules/log'
import { ScheduleProposalStore } from './schedules/proposals-store'
import {
  ScheduleProposalService,
  type ProposalSessionAgent,
  type ProposalTools
} from './schedules/proposals'
import type { ScheduleBridge } from './schedules/bridge'
import { SessionAgentResolver } from './schedules/session-agent'
import { ScheduleRunner } from './schedules/runner'
import { SchedulerService } from './schedules/service'
import { ScheduleToolRunner } from './schedules/tool-runner'
import { ScheduleEstimator } from './schedules/estimate'
import { RunWatcher } from './schedules/watcher'
import { ForkService } from './sessions/fork-service'
import { SessionForkStore } from './sessions/forks'
import { listSessions, sessionDirectories } from './sessions/owned'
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
import { AcpProfileAdapters } from './harness/acp-adapters'
import { effectiveAcpProfiles } from './harness/acp-profiles'
import { createDelegatePort, createHarnesses, createHarnessOrchestrator } from './harness/wiring'
import { DEFAULT_UPDATE_SETTINGS } from '../shared/update'
import { channelBrokerPort, defaultUpdateChannel, type AppChannel } from '../shared/channel'

/** The wired services that IPC and the supervisor depend on. */
export interface Services {
  channel: AppChannel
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
  /** A2A v1.0 JSON-RPC server; present only with the harness orchestrator. */
  a2a?: A2aServerService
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

/** What the scheduling subsystem needs from the services above it. */
interface SchedulingDeps {
  files: { definitions: string; database: string }
  registry: BotRegistry
  settings: SettingsService
  port: OpenCodePort
  chats: ChatRegistry
  projects: ProjectRegistry
  roles: RoleRegistry
  teams: TeamRegistry
  toolbox: ToolboxService
  images: ImagesFolderResolver
}

/**
 * Wire the scheduler and its run log. Approval of an agent proposal goes through
 * the scheduler's own create, so cron, name and agent validation stay in one
 * place rather than being repeated by the review queue.
 */
function createScheduling(deps: SchedulingDeps): {
  scheduler: SchedulerService
  scheduleEstimator: ScheduleEstimator
  scheduleLog: ScheduleLog
} {
  const scheduleLog = new ScheduleLog(deps.files.database, deps.files.definitions)
  const store = new ScheduleRegistry(deps.files.definitions)
  const toolRunner = new ScheduleToolRunner(deps.toolbox, deps.projects, (sessionID, text) =>
    deps.port.prompt(sessionID, text)
  )
  const scheduler = new SchedulerService(
    store,
    new ScheduleRunner(
      deps.registry,
      deps.settings,
      deps.port,
      deps.chats,
      deps.projects,
      deps.roles,
      deps.teams,
      new RunWatcher(),
      deps.images
    ),
    () => Date.now(),
    scheduleLog,
    undefined,
    toolRunner
  )
  const scheduleEstimator = new ScheduleEstimator(
    deps.registry,
    deps.settings,
    deps.port,
    store,
    scheduleLog
  )
  return { scheduler, scheduleEstimator, scheduleLog }
}

/** What the agent proposal queue needs to resolve an agent, project and session. */
interface ReviewDeps {
  database: string
  registry: BotRegistry
  projects: ProjectRegistry
  tools: ProposalTools
  sessionAgent: ProposalSessionAgent
}

/**
 * Wire the agent proposal queue. It is built before the port so its bridge can
 * join the other client-MCP registrations, while approval has to go through the
 * scheduler, which needs that port first; `bind` supplies the scheduler once it
 * exists, so the queue never validates a schedule on its own.
 */
function createScheduleReview(deps: ReviewDeps): {
  scheduleProposals: ScheduleProposalService
  bind(scheduler: SchedulerService): void
} {
  let scheduler: SchedulerService | null = null
  const scheduleProposals = new ScheduleProposalService(
    new ScheduleProposalStore(deps.database),
    async (input) => {
      if (!scheduler) throw new Error('The scheduler is not ready')
      return scheduler.create(input)
    },
    deps.registry,
    deps.projects,
    deps.tools,
    deps.sessionAgent,
    () => Date.now()
  )
  return {
    scheduleProposals,
    bind: (ready) => {
      scheduler = ready
    }
  }
}

/**
 * Wire the session-owner resolver: a chat record answers first, then the bot
 * workspaces are listed so a session created outside the chat flow still names
 * its agent.
 */
function createSessionAgent(deps: {
  registry: BotRegistry
  chats: ChatRegistry
  port: Pick<OpenCodePort, 'sessions'>
}): ProposalSessionAgent {
  const resolver = new SessionAgentResolver({
    chatBot: async (sessionID) =>
      (await deps.chats.list()).find((chat) => chat.sessionID === sessionID)?.botID ?? null,
    sessions: async () => {
      const [bots, chatRows] = await Promise.all([deps.registry.list(), deps.chats.list()])
      return listSessions(deps.port, sessionDirectories(bots, chatRows))
    }
  })
  return (sessionID) => resolver.resolve(sessionID)
}

/**
 * Adapt the toolbox to the proposal queue's small lookup, so schedules do not
 * depend on the toolbox's storage or manifest types.
 */
function proposalTools(toolbox: ToolboxService): ProposalTools {
  return {
    get: async (id) => {
      const detail = await toolbox.get(id)
      if (!detail) return null
      return {
        name: detail.manifest.name,
        version: detail.manifest.version,
        archived: detail.manifest.archivedAt !== null
      }
    }
  }
}

/**
 * The services that face MCP: the credential store, the adapter port that reads
 * it, and the broker. They are built together because each later one needs the
 * secret path the first provides.
 */
function createMcpWiring(
  settings: SettingsService,
  channel: AppChannel
): {
  credentials: CredentialStore
  adapterPort: OpenCodePort
  broker: McpBrokerService
  decisions: DecisionService
} {
  const credentials = new CredentialStore(
    join(app.getPath('userData'), 'credentials.json'),
    new SafeStorageCipher()
  )
  const adapters = createOpenCodeAdapters(async () => {
    const { mcpServers } = await settings.read()
    return oauthServiceEnv(mcpServers, credentials)
  })
  const adapterPort = adapters.port
  const decisions = new DecisionService({ transport: adapters.decisions })
  const broker = new McpBrokerService({
    settings,
    credentials,
    cipher: new SafeStorageCipher(),
    refreshFile: join(app.getPath('userData'), 'mcp-refresh.json'),
    keyFile: join(app.getPath('userData'), 'mcp-proxy-key'),
    open: async (url) => shell.openExternal(url),
    port: channelBrokerPort(channel)
  })
  return { credentials, adapterPort, broker, decisions }
}

/**
 * The fork store and the service that records every fork it creates. They are
 * built together so no caller can create a fork without its source link.
 */
function createSessionForks(port: OpenCodePort): Pick<Services, 'forks' | 'forkService'> {
  const forks = new SessionForkStore(join(app.getPath('userData'), 'session-forks.json'))
  return { forks, forkService: new ForkService(port, forks) }
}

/** Start the broker, then reconcile configs so their URLs point at its proxy. */
function startBroker(broker: McpBrokerService, config: McpMaterializer): void {
  void broker
    .start()
    .then(() => config.reconcile())
    .catch((error) => console.error('[mcp] broker failed to start', error))
}

/** Route broker proxy names and reconcile configs once the broker is listening. */
function wireBroker(broker: McpBrokerService, config: McpMaterializer): void {
  // Configs must point at the port the broker actually bound, so reconcile runs
  // once it is listening; before that, `urlFor` answers null and a server would
  // be written with its upstream instead of the proxy.
  config.useBroker((name) => broker.routeFor(name))
  startBroker(broker, config)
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
  teams: TeamRegistry
): {
  foundation: HarnessFoundation | null
  acpAdapters: AcpProfileAdapters | undefined
  a2a: A2aServerService | undefined
} {
  const foundation = createHarnessOrchestrator(
    port,
    createDelegatePort(() => orchestrator.current),
    hostTools,
    settings
  )
  orchestrator.current = foundation?.orchestrator ?? null
  const acpAdapters = foundation
    ? new AcpProfileAdapters(
        foundation.registry,
        async () => effectiveAcpProfiles((await settings.read()).acpProfiles),
        {
          hostTools,
          bridgeDir: join(app.getPath('userData'), 'harness-acp')
        }
      )
    : undefined
  if (acpAdapters) {
    void acpAdapters.refresh().catch((error: unknown) => {
      console.warn('[acp] profile discovery failed', error)
    })
  }
  const a2a = foundation
    ? new A2aServerService({
        orchestrator: foundation.orchestrator,
        directories: { bots: registry, teams },
        readSettings: async () =>
          (await settings.read()).a2aServer ?? defaultA2aServerSettings()
      })
    : undefined
  return { foundation, acpAdapters, a2a }
}

/** Tool storage beside the app's other data. */
function createToolbox(): ToolboxService {
  return new ToolboxService(
    join(app.getPath('userData'), 'tools'),
    join(app.getPath('userData'), 'tools.db')
  )
}

/** Construct the main-process services once at app startup. */
export function createServices(channel: AppChannel): Services {
  const root = join(app.getPath('userData'), 'bots')
  const core = createCore(root, channel)
  const { settings, locations, images, registry, roles, teams, projects, chats } = core
  const { credentials, adapterPort, broker, decisions } = createMcpWiring(settings, channel)
  const updates = createUpdates(settings, channel)
  const toolbox = createToolbox()
  const schedulesFile = join(app.getPath('userData'), 'schedules.json')
  const schedulesDb = join(app.getPath('userData'), 'schedules.db')
  const review = createScheduleReview({
    database: schedulesDb,
    registry,
    projects,
    tools: proposalTools(toolbox),
    sessionAgent: createSessionAgent({ registry, chats, port: adapterPort })
  })
  const orchestratorRef: { current: PeerRoomOrchestrator | null } = { current: null }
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
    getOrchestrator: () => orchestratorRef.current
  })
  const terminal = createTerminal({
    registry,
    chats,
    notifyActivity: broadcastTerminalActivity
  })
  const scheduling = createScheduling({
    files: { definitions: schedulesFile, database: schedulesDb },
    registry,
    settings,
    port,
    chats,
    projects,
    roles,
    teams,
    toolbox,
    images
  })
  review.bind(scheduling.scheduler)
  wireBroker(broker, core.mcpConfig)
  const harness = wireHarness(port, bridges.hostTools, settings, orchestratorRef, registry, teams)
  return {
    channel,
    ...core,
    ...createSessionForks(port),
    credentials,
    broker,
    decisions,
    updates,
    harnesses: createHarnesses(supervisor, port, settings),
    chatRunner,
    ...bridges,
    supervisor,
    terminal,
    scheduler: scheduling.scheduler,
    scheduleEstimator: scheduling.scheduleEstimator,
    scheduleLog: scheduling.scheduleLog,
    scheduleProposals: review.scheduleProposals,
    toolbox,
    workspaceFor: (bot) => new WorkspaceProvider(bot.workspace, osFiles),
    workspaceForChat: (chat) => new WorkspaceProvider(chat.workspace, osFiles),
    ...(harness.foundation ? { harnessOrchestrator: harness.foundation } : {}),
    ...(harness.acpAdapters ? { acpAdapters: harness.acpAdapters } : {}),
    ...(harness.a2a ? { a2a: harness.a2a } : {})
  }
}
