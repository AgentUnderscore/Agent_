import type { WorkspaceRef } from '../../shared/harness/domain'
import type { Room, RoomParticipant, WorkspacePolicy } from '../../shared/harness/room'
import { createLocalWorkspaceProvider, createNoneWorkspaceProvider } from './workspace-local'
import type {
  WorkspaceBindContext,
  WorkspaceBindOptions,
  WorkspaceProvider
} from './workspace-provider'
import { createGitWorktreeWorkspaceProvider } from './workspace-worktree'

function resolveProvider(
  policy: WorkspacePolicy,
  options: WorkspaceBindOptions
): WorkspaceProvider {
  const providers = [
    ...(options.providers ?? []),
    createLocalWorkspaceProvider(),
    createGitWorktreeWorkspaceProvider(options.runGit ? { runGit: options.runGit } : {}),
    createNoneWorkspaceProvider()
  ]
  const provider = providers.find((item) => item.kinds.includes(policy.provider))
  if (!provider) {
    throw new Error(`Workspace provider is not available for local rooms: ${policy.provider}`)
  }
  return provider
}

/**
 * When to use: a new room needs its initial workspace binding materialised by the
 * profile's workspace provider. The project folder stays canonical and is never
 * deleted or overwritten by workspace creation.
 */
export async function bindRoomWorkspace(
  policy: WorkspacePolicy,
  context: WorkspaceBindContext,
  options: WorkspaceBindOptions = {}
): Promise<WorkspaceRef | null> {
  return resolveProvider(policy, options).bindRoom(policy, context)
}

/**
 * When to use: opening a runtime session for a room participant needs the
 * concrete directory assigned by the room policy. Providers materialise
 * per-participant worktrees or folders and reuse existing bindings.
 */
export async function bindParticipantWorkspace(
  room: Room,
  participant: RoomParticipant,
  workspaceRoot: string,
  options: WorkspaceBindOptions = {}
): Promise<WorkspaceRef | null> {
  if (!room.workspace) return null
  const policy = room.policy.workspace
  const context: WorkspaceBindContext = {
    workspaceRoot,
    roomId: room.id,
    ...(room.projectFolder ? { projectFolder: room.projectFolder } : {})
  }
  return resolveProvider(policy, options).bindParticipant(
    policy,
    room.workspace,
    participant.handle,
    context
  )
}
