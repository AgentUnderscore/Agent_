import { join } from 'node:path'
import type { BotRegistry } from '../bots/registry'
import type { ChatRegistry } from '../chats/registry'
import type { MemorySessionLinks } from '../memory/session-links'
import type { OpenCodePort } from '../opencode/port'
import type { ProjectRegistry } from '../projects/registry'
import type { RoleRegistry } from '../roles/registry'
import type { SettingsService } from '../settings'
import type { TeamRegistry } from '../teams/registry'
import type { ToolboxService } from '../tools/service'
import type { ImagesFolderResolver } from '../workspaces/images'
import { listSessions, sessionDirectories } from '../sessions/owned'
import { ScheduleEstimator } from './estimate'
import { ScheduleLog } from './log'
import {
  ScheduleProposalService,
  type ProposalSessionAgent,
  type ProposalTools
} from './proposals'
import { ScheduleProposalStore } from './proposals-store'
import { ScheduleRegistry } from './registry'
import { ScheduleRunner } from './runner'
import { SchedulerService } from './service'
import { SessionAgentResolver } from './session-agent'
import { ScheduleToolRunner } from './tool-runner'
import { RunWatcher } from './watcher'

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
  /** Session links shared with the memory context resolver. */
  links?: MemorySessionLinks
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
      deps.images,
      deps.links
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
 * When to use: composition builds the agent schedule proposal queue before the
 * OpenCode port exists, using the storage root for its SQLite review queue.
 */
export function createReviewStack(
  storageRoot: string,
  registry: BotRegistry,
  projects: ProjectRegistry,
  chats: ChatRegistry,
  adapterPort: OpenCodePort,
  toolbox: ToolboxService
): ReturnType<typeof createScheduleReview> {
  return createScheduleReview({
    database: join(storageRoot, 'schedules.db'),
    registry,
    projects,
    tools: proposalTools(toolbox),
    sessionAgent: createSessionAgent({ registry, chats, port: adapterPort })
  })
}

/**
 * When to use: composition wires the scheduler and run log after the OpenCode
 * port exists, connects proposal approval, and derives its storage files from
 * the resolved storage root.
 */
export function createSchedulingStack(
  storageRoot: string,
  review: ReturnType<typeof createScheduleReview>,
  deps: Omit<SchedulingDeps, 'files'>
): ReturnType<typeof createScheduling> {
  const scheduling = createScheduling({
    files: {
      definitions: join(storageRoot, 'schedules.json'),
      database: join(storageRoot, 'schedules.db')
    },
    ...deps
  })
  review.bind(scheduling.scheduler)
  return scheduling
}
