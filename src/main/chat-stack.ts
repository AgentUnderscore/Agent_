import { join } from 'node:path'
import { createMcpBridges, type McpBridgeSet } from './bridges'
import type { BotRegistry } from './bots/registry'
import type { ChatRegistry } from './chats/registry'
import type { ChatRunner } from './chats/runner'
import { createChatRunner } from './chats/runner-setup'
import type { DecisionService } from './decisions/service'
import type { DelegateSessionPort } from './harness/delegate-tools'
import { harnessOrchestratorEnabled } from './harness/feature'
import type { PeerRoomOrchestrator } from './harness/room-orchestrator'
import type { MemoryToolDeps } from './memory/bridge-tools'
import type { OpenCodePort } from './opencode/port'
import { OpenCodeSupervisor } from './opencode/supervisor'
import type { ProjectRegistry } from './projects/registry'
import type { RoleRegistry } from './roles/registry'
import type { ScheduleProposalService } from './schedules/proposals'
import type { SettingsService } from './settings'
import type { A2uiFeedRepository } from './storage/domain-ports'
import type { TeamRegistry } from './teams/registry'
import type { ToolboxService } from './tools/service'
import type { ImagesFolderResolver } from './workspaces/images'
import type { WorkspaceLocations } from './workspaces/locations'

/** Dependencies for the OpenCode port, client-MCP bridges, chat runner and supervisor. */
export interface ChatStackDeps {
  adapterPort: OpenCodePort
  toolbox: ToolboxService
  scheduleProposals: ScheduleProposalService
  settings: SettingsService
  decisions: DecisionService
  registry: BotRegistry
  chats: ChatRegistry
  roles: RoleRegistry
  locations: WorkspaceLocations
  projects: ProjectRegistry
  teams: TeamRegistry
  images: ImagesFolderResolver
  /** App-managed storage root for the A2UI feed and other app files. */
  storageRoot: string
  /** SQLite A2UI feed repository when the domain marker exists; JSON otherwise. */
  a2uiRepository?: A2uiFeedRepository
  /** Curated memory service/context exposed as memory_* host tools. */
  memory?: MemoryToolDeps
  getOrchestrator: () => PeerRoomOrchestrator | null
}

/** The client-MCP stack produced for the main process. */
export interface ChatStack {
  bridges: McpBridgeSet
  port: OpenCodePort
  chatRunner: ChatRunner
  supervisor: OpenCodeSupervisor
}

/** The late-bound delegate tool port, created only when the orchestrator flag is on. */
function createDelegatePort(
  getOrchestrator: () => PeerRoomOrchestrator | null
): DelegateSessionPort | undefined {
  if (!harnessOrchestratorEnabled()) return undefined
  return {
    delegateFromSession: (sessionID, input) => {
      const orchestrator = getOrchestrator()
      if (!orchestrator) {
        return Promise.reject(new Error('Harness orchestrator is not ready'))
      }
      return orchestrator.delegateFromSession(sessionID, input)
    }
  }
}

/**
 * When to use: main composition needs the OpenCode port, its client-MCP bridges,
 * the legacy chat runner and the supervisor wired together. The experimental
 * delegate tool is only added when the harness orchestrator flag is enabled.
 */
export function createChatStack(deps: ChatStackDeps): ChatStack {
  const delegatePort = createDelegatePort(deps.getOrchestrator)
  const bridges = createMcpBridges(
    deps.adapterPort,
    deps.toolbox,
    deps.scheduleProposals,
    deps.settings,
    deps.decisions,
    join(deps.storageRoot, 'a2ui.json'),
    {
      ...(delegatePort ? { delegate: delegatePort } : {}),
      ...(deps.memory ? { memory: deps.memory } : {}),
      ...(deps.a2uiRepository ? { a2uiRepository: deps.a2uiRepository } : {})
    }
  )
  const port = bridges.port
  const chatRunner = createChatRunner({
    registry: deps.registry,
    chats: deps.chats,
    roles: deps.roles,
    settings: deps.settings,
    port,
    locations: deps.locations,
    projects: deps.projects,
    teams: deps.teams,
    images: deps.images
  })
  const supervisor = new OpenCodeSupervisor(port)
  return { bridges, port, chatRunner, supervisor }
}
