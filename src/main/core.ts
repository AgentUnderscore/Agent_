import { app } from 'electron'
import { join } from 'node:path'
import { channelLabelKey, defaultUpdateChannel, type AppChannel } from '../shared/channel'
import { label } from '../shared/labels'
import { BotRegistry } from './bots/registry'
import { ChatRegistry } from './chats/registry'
import { ChatStore } from './chats/store'
import { McpDiscovery } from './mcp/discovery-service'
import { McpMaterializer } from './mcp/materializer'
import { McpRegistry } from './mcp/registry'
import { ProjectRegistry } from './projects/registry'
import { RoleRegistry } from './roles/registry'
import { SettingsService } from './settings'
import type { SecretStore } from './storage/secrets'
import { TeamRegistry } from './teams/registry'
import { imagesFolderOf, type ImagesFolderResolver } from './workspaces/images'
import { folderName, WorkspaceLocations } from './workspaces/locations'

/**
 * The core objects every other service is wired from. Names match `Services`
 * so the caller can spread them into its result.
 */
export interface Core {
  settings: SettingsService
  locations: WorkspaceLocations
  images: ImagesFolderResolver
  registry: BotRegistry
  roles: RoleRegistry
  teams: TeamRegistry
  projects: ProjectRegistry
  chats: ChatRegistry
  mcp: McpRegistry
  mcpConfig: McpMaterializer
  mcpDiscovery: McpDiscovery
}

/** Documents can be unavailable on a bare Linux session; fall back to home. */
function documentsPath(): string {
  try {
    return app.getPath('documents')
  } catch {
    return app.getPath('home')
  }
}

/** Default workspace folder name, suffixed with the channel badge for dev and beta. */
function workspaceFolderForChannel(channel: AppChannel): string {
  const badgeKey = channelLabelKey(channel)
  const title = badgeKey ? `${label('app.name')} ${label(badgeKey)}` : label('app.name')
  return folderName(title)
}

/** The settings store, folder layout and registries every other service depends on. */
export function createCore(
  storageRoot: string,
  channel: AppChannel,
  secrets: Pick<SecretStore, 'get' | 'set'>
): Core {
  const settings = new SettingsService(
    join(storageRoot, 'settings.json'),
    defaultUpdateChannel(channel)
  )
  const locations = new WorkspaceLocations(
    documentsPath(),
    settings,
    workspaceFolderForChannel(channel)
  )
  const images = imagesFolderOf({ settings, locations })
  const registry = new BotRegistry(join(storageRoot, 'bots'), () => locations.agentParent(), images)
  const roles = new RoleRegistry(join(storageRoot, 'roles.json'))
  const teams = new TeamRegistry(join(storageRoot, 'teams.json'))
  const projects = new ProjectRegistry(join(storageRoot, 'projects.json'))
  const chats = new ChatRegistry(new ChatStore(join(storageRoot, 'chats')), images)
  const discovery = new McpDiscovery(settings, join(app.getPath('home'), '.config', 'opencode'))
  const materializer = new McpMaterializer({
    settings,
    bots: registry,
    chats,
    projects,
    discovery,
    secrets
  })
  const mcp = new McpRegistry(settings, secrets, () => materializer.reconcile())
  return {
    settings,
    locations,
    images,
    registry,
    roles,
    teams,
    projects,
    chats,
    mcp,
    mcpConfig: materializer,
    mcpDiscovery: discovery
  }
}
