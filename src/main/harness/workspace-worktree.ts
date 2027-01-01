import { readdir, rm, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { WorkspaceRef } from '../../shared/harness/domain'
import { samePath } from '../workspaces/locations'
import { ensureDirectory, insideRoot, safePathSegment } from './workspace-paths'
import type {
  WorkspaceBindContext,
  WorkspaceProvider,
  WorkspaceProviderOptions
} from './workspace-provider'
import {
  addWorktree,
  branchExists,
  defaultGitRunner,
  deleteBranch,
  listWorktrees,
  removeWorktree,
  resolveRepoRoot,
  resolveWorktreeBaseRef,
  type GitRunner
} from './worktree-git'

interface WorktreeRequest {
  workspaceRoot: string
  repoRoot: string
  target: string
  branch: string
  baseRef: string
}

function worktreeBranch(roomId: string, handle?: string): string {
  return handle ? `agent/room/${roomId}/${handle}` : `agent/room/${roomId}`
}

function guardWorktreeTarget(workspaceRoot: string, repoRoot: string, target: string): void {
  if (!insideRoot(workspaceRoot, target)) {
    throw new Error('Worktree path escapes the workspace root')
  }
  if (insideRoot(repoRoot, target)) {
    throw new Error('Worktree path must stay outside the primary checkout')
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function assertUsableTarget(target: string): Promise<void> {
  if (!(await pathExists(target))) return
  const info = await stat(target)
  if (!info.isDirectory()) throw new Error(`Worktree path is not a directory: ${target}`)
  if ((await readdir(target)).length > 0) {
    throw new Error(`Worktree path is not a git worktree or empty directory: ${target}`)
  }
}

async function rollbackWorktree(
  runGit: GitRunner,
  repoRoot: string,
  target: string,
  branch: string,
  createdBranch: boolean,
  existedBefore: boolean
): Promise<void> {
  await removeWorktree(runGit, repoRoot, target)
  if (createdBranch) await deleteBranch(runGit, repoRoot, branch)
  if (!existedBefore) await rm(target, { recursive: true, force: true }).catch(() => undefined)
}

async function ensureWorktree(runGit: GitRunner, request: WorktreeRequest): Promise<WorkspaceRef> {
  const { workspaceRoot, repoRoot, target, branch, baseRef } = request
  const worktrees = await listWorktrees(runGit, repoRoot)
  const atTarget = worktrees.find((entry) => samePath(entry.path, target))
  if (atTarget) {
    if (atTarget.branch !== branch) {
      const current = atTarget.branch ?? 'a detached HEAD'
      throw new Error(`Worktree path is already bound to ${current}: ${target}`)
    }
    return { kind: 'worktree', path: atTarget.path, branch, baseRef }
  }
  const onBranch = worktrees.find((entry) => entry.branch === branch)
  if (onBranch) {
    if (insideRoot(workspaceRoot, onBranch.path) && !insideRoot(repoRoot, onBranch.path)) {
      return { kind: 'worktree', path: onBranch.path, branch, baseRef }
    }
    throw new Error(`Branch ${branch} is already checked out at ${onBranch.path}`)
  }
  const existedBefore = await pathExists(target)
  await assertUsableTarget(target)
  const createBranch = !(await branchExists(runGit, repoRoot, branch))
  try {
    await addWorktree(runGit, repoRoot, target, branch, baseRef, createBranch)
  } catch (error) {
    await rollbackWorktree(runGit, repoRoot, target, branch, createBranch, existedBefore)
    throw error
  }
  return { kind: 'worktree', path: resolve(target), branch, baseRef }
}

function requireProjectFolder(context: WorkspaceBindContext): string {
  if (!context.projectFolder) throw new Error('Worktree workspace requires a project folder')
  return resolve(context.projectFolder)
}

/** When to use: a code or task policy wants each workspace as a git worktree and branch. */
export function createGitWorktreeWorkspaceProvider(
  options: WorkspaceProviderOptions = {}
): WorkspaceProvider {
  const runGit = options.runGit ?? defaultGitRunner
  return {
    kinds: ['worktree'],
    async bindRoom(policy, context) {
      const roomId = safePathSegment(context.roomId, 'room id')
      const workspaceRoot = resolve(context.workspaceRoot)
      const target = join(workspaceRoot, 'worktrees', roomId)
      const repoRoot = await resolveRepoRoot(runGit, requireProjectFolder(context))
      guardWorktreeTarget(workspaceRoot, repoRoot, target)
      const baseRef = await resolveWorktreeBaseRef(runGit, repoRoot, policy.baseRef)
      if (policy.perParticipant) {
        await ensureDirectory(target)
        return { kind: 'worktree', path: target, baseRef }
      }
      return ensureWorktree(runGit, {
        workspaceRoot,
        repoRoot,
        target,
        branch: worktreeBranch(roomId),
        baseRef
      })
    },
    async bindParticipant(policy, roomWorkspace, handle, context) {
      if (!policy.perParticipant) return roomWorkspace
      const roomId = safePathSegment(context.roomId, 'room id')
      const safeHandle = safePathSegment(handle, 'participant handle')
      const workspaceRoot = resolve(context.workspaceRoot)
      const roomRoot = resolve(roomWorkspace.path)
      const target = join(roomRoot, safeHandle)
      if (!insideRoot(roomRoot, target)) {
        throw new Error('Participant workspace path escapes the room workspace')
      }
      const repoRoot = await resolveRepoRoot(runGit, requireProjectFolder(context))
      guardWorktreeTarget(workspaceRoot, repoRoot, target)
      const baseRef =
        roomWorkspace.baseRef ?? (await resolveWorktreeBaseRef(runGit, repoRoot, policy.baseRef))
      return ensureWorktree(runGit, {
        workspaceRoot,
        repoRoot,
        target,
        branch: worktreeBranch(roomId, safeHandle),
        baseRef
      })
    }
  }
}
