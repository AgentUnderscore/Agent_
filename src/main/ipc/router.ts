import type { Services } from '../composition'
import { registerA2aHandlers } from './handlers/a2a'
import { registerA2uiHandlers } from './handlers/a2ui'
import { registerAppHandlers } from './handlers/app'
import { registerBrowserHandlers } from './handlers/browser'
import { registerChatHandlers } from './handlers/chats'
import { registerCredentialHandlers } from './handlers/credentials'
import { registerGitHandlers } from './handlers/git'
import { registerHarnessHandlers } from './handlers/harness'
import { registerMcpHandlers } from './handlers/mcp'
import { registerMemoryHandlers } from './handlers/memory'
import { registerPermissionHandlers } from './handlers/permissions'
import { registerProjectHandlers } from './handlers/projects'
import { registerRoleHandlers } from './handlers/roles'
import { registerRoomHandlers } from './handlers/rooms'
import { registerScheduleHandlers } from './handlers/schedules'
import { registerSessionHandlers } from './handlers/sessions'
import { registerSettingsHandlers } from './handlers/settings'
import { registerStorageHandlers } from './handlers/storage'
import { registerTeamHandlers } from './handlers/teams'
import { registerTerminalHandlers } from './handlers/terminal'
import { registerToolHandlers } from './handlers/tools'
import { registerUpdateHandlers } from './handlers/updates'
import { registerWorkspaceHandlers } from './handlers/workspace'

/** Register every IPC handler group against the main-process services. */
export function registerIpc(services: Services): void {
  registerA2aHandlers(services)
  registerA2uiHandlers(services)
  registerAppHandlers(services)
  registerBrowserHandlers(services)
  registerChatHandlers(services)
  registerCredentialHandlers(services)
  registerRoleHandlers(services)
  registerScheduleHandlers(services)
  registerTeamHandlers(services)
  registerProjectHandlers(services)
  registerRoomHandlers(services)
  registerSessionHandlers(services)
  registerPermissionHandlers(services)
  registerWorkspaceHandlers(services)
  registerMcpHandlers(services)
  registerMemoryHandlers(services)
  registerGitHandlers(services)
  registerTerminalHandlers(services)
  registerToolHandlers(services)
  registerSettingsHandlers(services)
  registerStorageHandlers(services)
  registerHarnessHandlers(services)
  registerUpdateHandlers(services)
}
