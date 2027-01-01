import { join, resolve } from 'node:path'
import type { WorkspaceRef } from '../../shared/harness/domain'
import type { WorkspacePolicy, WorkspaceProviderKind } from '../../shared/harness/room'
import { ensureDirectory, insideRoot, safePathSegment } from './workspace-paths'
import type { WorkspaceProvider } from './workspace-provider'

function workspaceKind(policy: WorkspacePolicy): NonNullable<WorkspaceRef['kind']> {
  if (policy.provider === 'clone') return 'clone'
  if (policy.provider === 'shared') return 'shared'
  return 'isolated'
}

function localProviderKind(provider: WorkspaceProviderKind): boolean {
  return provider === 'shared' || provider === 'isolated' || provider === 'clone'
}

/** When to use: a room policy needs app-managed shared, isolated or clone folders. */
export function createLocalWorkspaceProvider(): WorkspaceProvider {
  return {
    kinds: ['shared', 'isolated', 'clone'],
    async bindRoom(policy, context) {
      if (!localProviderKind(policy.provider)) {
        throw new Error(`Workspace provider is not local: ${policy.provider}`)
      }
      if (
        policy.provider === 'shared' &&
        policy.location === 'project-local' &&
        context.projectFolder
      ) {
        return { kind: 'shared', path: resolve(context.projectFolder) }
      }
      const root = resolve(context.workspaceRoot)
      const roomId = safePathSegment(context.roomId, 'room id')
      const target = join(root, 'rooms', roomId, policy.provider)
      if (!(await insideRoot(root, target))) {
        throw new Error('Workspace path escapes the workspace root')
      }
      await ensureDirectory(target)
      return { kind: workspaceKind(policy), path: target }
    },
    async bindParticipant(policy, roomWorkspace, handle, context) {
      const perParticipant = policy.perParticipant || policy.provider === 'isolated'
      if (!perParticipant) return roomWorkspace
      const root = resolve(roomWorkspace.path)
      const safeHandle = safePathSegment(handle, 'participant handle')
      const target = join(root, safeHandle)
      if (
        !(await insideRoot(root, target)) ||
        !(await insideRoot(resolve(context.workspaceRoot), target))
      ) {
        throw new Error('Participant workspace path escapes the workspace root')
      }
      await ensureDirectory(target)
      return { ...roomWorkspace, path: target }
    }
  }
}

/** When to use: a policy is artifact-only or remote and must not create a local folder. */
export function createNoneWorkspaceProvider(): WorkspaceProvider {
  return {
    kinds: ['none', 'remote'],
    async bindRoom() {
      return null
    },
    async bindParticipant() {
      return null
    }
  }
}
