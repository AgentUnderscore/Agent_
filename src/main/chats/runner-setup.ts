import type { OpenCodePort } from '../opencode/port'
import type { ProjectRegistry } from '../projects/registry'
import type { RoleRegistry } from '../roles/registry'
import type { SettingsService } from '../settings'
import type { TeamRegistry } from '../teams/registry'
import type { ImagesFolderResolver } from '../workspaces/images'
import type { WorkspaceLocations } from '../workspaces/locations'
import type { BotRegistry } from '../bots/registry'
import { ChatRunner } from './runner'
import type { ChatRegistry } from './registry'

/** When to use: composition wiring the chat runner to the registries, settings, port and chat folders. */
export interface ChatRunnerDeps {
  registry: BotRegistry
  chats: ChatRegistry
  roles: RoleRegistry
  settings: SettingsService
  port: OpenCodePort
  locations: WorkspaceLocations
  projects: ProjectRegistry
  teams: TeamRegistry
  images: ImagesFolderResolver
}

/** When to use: app startup — build the one ChatRunner with its real dependencies. */
export function createChatRunner(deps: ChatRunnerDeps): ChatRunner {
  return new ChatRunner(
    deps.registry,
    deps.chats,
    deps.roles,
    deps.settings,
    deps.port,
    (parent) => deps.locations.chatParent(parent),
    deps.projects,
    deps.teams,
    deps.images
  )
}
