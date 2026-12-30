import { mkdir } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import type { WorkspaceRef } from '../../shared/harness/domain'
import type { Room, RoomParticipant, WorkspacePolicy } from '../../shared/harness/room'

/** Inputs needed to bind a policy to a concrete room workspace location. */
export interface WorkspaceBindContext {
  workspaceRoot: string
  roomId: string
  projectFolder?: string
}

function workspaceKind(policy: WorkspacePolicy): NonNullable<WorkspaceRef['kind']> {
  if (policy.provider === 'worktree') return 'worktree'
  if (policy.provider === 'clone') return 'clone'
  if (policy.provider === 'shared') return 'shared'
  return 'isolated'
}

function insideRoot(root: string, candidate: string): boolean {
  const base = resolve(root)
  const target = resolve(candidate)
  return target === base || target.startsWith(`${base}${sep}`)
}

async function ensureDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}

/**
 * When to use: a new room needs its initial workspace binding recorded without
 * changing the room shape later when full workspace providers land. The
 * project folder stays canonical and is never deleted by workspace cleanup.
 */
export async function bindRoomWorkspace(
  policy: WorkspacePolicy,
  context: WorkspaceBindContext
): Promise<WorkspaceRef | null> {
  if (policy.provider === 'none' || policy.provider === 'remote') return null
  if (
    policy.provider === 'shared' &&
    policy.location === 'project-local' &&
    context.projectFolder
  ) {
    return { kind: 'shared', path: resolve(context.projectFolder) }
  }
  const root = resolve(context.workspaceRoot)
  const target =
    policy.provider === 'worktree'
      ? join(root, 'worktrees', context.roomId)
      : join(root, 'rooms', context.roomId, policy.provider)
  if (!insideRoot(root, target)) throw new Error('Workspace path escapes the workspace root')
  await ensureDirectory(target)
  return { kind: workspaceKind(policy), path: target }
}

/**
 * When to use: opening a runtime session for a room participant needs the
 * concrete directory assigned by the room policy. Worktree materialisation is
 * deferred to the workspace provider slice; Slice 1 reserves the folder and
 * records the binding only.
 */
export async function bindParticipantWorkspace(
  room: Room,
  participant: RoomParticipant,
  workspaceRoot: string
): Promise<WorkspaceRef | null> {
  if (!room.workspace) return null
  const policy = room.policy.workspace
  const perParticipant =
    policy.perParticipant || policy.provider === 'isolated' || policy.provider === 'worktree'
  if (!perParticipant) return room.workspace
  const root = resolve(room.workspace.path)
  const target = join(root, participant.handle)
  const guardRoot =
    policy.provider === 'shared' || policy.provider === 'worktree' || policy.provider === 'isolated'
      ? root
      : resolve(workspaceRoot)
  if (!insideRoot(guardRoot, target) || !insideRoot(workspaceRoot, target)) {
    throw new Error('Participant workspace path escapes the workspace root')
  }
  await ensureDirectory(target)
  return { ...room.workspace, path: target }
}
