import type { WorkspaceRef } from '../../shared/harness/domain'
import type { WorkspacePolicy, WorkspaceProviderKind } from '../../shared/harness/room'
import type { GitRunner } from './worktree-git'

/** Inputs needed to bind a policy to a concrete room workspace location. */
export interface WorkspaceBindContext {
  /** App-managed root for room/participant workspaces; never the project folder. */
  workspaceRoot: string
  /** Room id used as a guarded path and branch segment. */
  roomId: string
  /** Canonical project folder, when the room belongs to a project. */
  projectFolder?: string
}

/** A backend that turns one or more workspace policy kinds into concrete bindings. */
export interface WorkspaceProvider {
  /** Policy provider kinds handled by this backend. */
  readonly kinds: readonly WorkspaceProviderKind[]
  /** Bind the room-level workspace, or null when the policy needs no workspace. */
  bindRoom(policy: WorkspacePolicy, context: WorkspaceBindContext): Promise<WorkspaceRef | null>
  /** Bind a participant workspace derived from the room's binding. */
  bindParticipant(
    policy: WorkspacePolicy,
    roomWorkspace: WorkspaceRef,
    handle: string,
    context: WorkspaceBindContext
  ): Promise<WorkspaceRef | null>
}

/** Options shared by workspace providers; `runGit` is a test seam. */
export interface WorkspaceProviderOptions {
  runGit?: GitRunner
}

/** Options for policy-driven workspace binding, including provider overrides. */
export interface WorkspaceBindOptions extends WorkspaceProviderOptions {
  /** Extra or replacement providers checked before the built-in defaults. */
  providers?: WorkspaceProvider[]
}
