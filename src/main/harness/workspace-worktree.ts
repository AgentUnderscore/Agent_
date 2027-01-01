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
  branchTip,
  defaultGitRunner,
  deleteBranch,
  listWorktrees,
  pruneWorktrees,
  removeWorktree,
  resolveBranchBaseRef,
  resolveRepoRoot,
  resolveWorktreeBaseRef,
  type GitRunner,
  type GitWorktreeEntry
} from './worktree-git'

interface WorktreeRequest {
  workspaceRoot: string
  repoRoot: string
  target: string
  branch: string
  baseRef: string
}

/** Inputs for ownership-safe cleanup after a failed worktree add. */
export interface WorktreeRollbackRequest {
  repoRoot: string
  target: string
  branch: string
  baseRef: string
  createdBranch: boolean
  existedBefore: boolean
  worktreesBefore: GitWorktreeEntry[]
}

const worktreeLocks = new Map<string, Promise<WorkspaceRef>>()

function worktreeBranch(roomId: string, handle?: string): string {
  return handle ? `agent/room/${roomId}/${handle}` : `agent/room/${roomId}`
}

function worktreeRef(path: string, branch: string, baseRef?: string): WorkspaceRef {
  return {
    kind: 'worktree',
    path,
    branch,
    ...(baseRef ? { baseRef } : {})
  }
}

async function guardWorktreeTarget(
  workspaceRoot: string,
  repoRoot: string,
  target: string
): Promise<void> {
  if (!(await insideRoot(workspaceRoot, target))) {
    throw new Error('Worktree path escapes the workspace root')
  }
  if (await insideRoot(repoRoot, target)) {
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

async function activeWorktrees(runGit: GitRunner, repoRoot: string): Promise<GitWorktreeEntry[]> {
  const entries = await listWorktrees(runGit, repoRoot)
  const present = await Promise.all(entries.map((entry) => pathExists(entry.path)))
  if (!entries.some((entry) => entry.prunable) && present.every(Boolean)) return entries
  await pruneWorktrees(runGit, repoRoot)
  return listWorktrees(runGit, repoRoot)
}

/**
 * When to use: a worktree add failed and rollback must remove only the state that
 * this failed call created, never a pre-existing branch, worktree or directory.
 */
export async function rollbackFailedWorktree(
  runGit: GitRunner,
  input: WorktreeRollbackRequest
): Promise<void> {
  let afterFailure: GitWorktreeEntry[]
  try {
    afterFailure = await listWorktrees(runGit, input.repoRoot)
  } catch {
    return
  }
  const existedBefore = input.worktreesBefore.some((entry) => samePath(entry.path, input.target))
  const appeared = afterFailure.some((entry) => samePath(entry.path, input.target))
  if (appeared && !existedBefore) await removeWorktree(runGit, input.repoRoot, input.target)
  let remaining: GitWorktreeEntry[]
  try {
    remaining = await listWorktrees(runGit, input.repoRoot)
  } catch {
    return
  }
  const stillOnBranch = remaining.some((entry) => entry.branch === input.branch)
  if (input.createdBranch && !stillOnBranch) {
    const tip = await branchTip(runGit, input.repoRoot, input.branch)
    if (tip && tip === input.baseRef) await deleteBranch(runGit, input.repoRoot, input.branch)
  }
  const targetStillListed = remaining.some((entry) => samePath(entry.path, input.target))
  if (!input.existedBefore && !targetStillListed) {
    await rm(input.target, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function ensureWorktreeLocked(
  runGit: GitRunner,
  request: WorktreeRequest
): Promise<WorkspaceRef> {
  const { workspaceRoot, repoRoot, target, branch, baseRef } = request
  const worktrees = await activeWorktrees(runGit, repoRoot)
  const atTarget = worktrees.find((entry) => samePath(entry.path, target))
  if (atTarget) {
    if (atTarget.branch !== branch) {
      const current = atTarget.branch ?? 'a detached HEAD'
      throw new Error(`Worktree path is already bound to ${current}: ${target}`)
    }
    const fork = await resolveBranchBaseRef(runGit, repoRoot, branch, baseRef)
    return worktreeRef(atTarget.path, branch, fork)
  }
  const onBranch = worktrees.find((entry) => entry.branch === branch)
  if (onBranch) {
    const adoptable =
      (await insideRoot(workspaceRoot, onBranch.path)) &&
      !(await insideRoot(repoRoot, onBranch.path))
    if (!adoptable) throw new Error(`Branch ${branch} is already checked out at ${onBranch.path}`)
    const fork = await resolveBranchBaseRef(runGit, repoRoot, branch, baseRef)
    return worktreeRef(onBranch.path, branch, fork)
  }
  const existedBefore = await pathExists(target)
  await assertUsableTarget(target)
  const createBranch = !(await branchExists(runGit, repoRoot, branch))
  try {
    await addWorktree(runGit, repoRoot, target, branch, baseRef, createBranch)
  } catch (error) {
    await rollbackFailedWorktree(runGit, {
      repoRoot,
      target,
      branch,
      baseRef,
      createdBranch: createBranch,
      existedBefore,
      worktreesBefore: worktrees
    })
    throw error
  }
  if (createBranch) return worktreeRef(resolve(target), branch, baseRef)
  const fork = await resolveBranchBaseRef(runGit, repoRoot, branch, baseRef)
  return worktreeRef(resolve(target), branch, fork)
}

async function ensureWorktree(runGit: GitRunner, request: WorktreeRequest): Promise<WorkspaceRef> {
  const key = process.platform === 'win32' ? request.repoRoot.toLowerCase() : request.repoRoot
  const previous = worktreeLocks.get(key) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(() => ensureWorktreeLocked(runGit, request))
  worktreeLocks.set(key, run)
  try {
    return await run
  } finally {
    if (worktreeLocks.get(key) === run) worktreeLocks.delete(key)
  }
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
      await guardWorktreeTarget(workspaceRoot, repoRoot, target)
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
      if (!(await insideRoot(roomRoot, target))) {
        throw new Error('Participant workspace path escapes the room workspace')
      }
      const repoRoot = await resolveRepoRoot(runGit, requireProjectFolder(context))
      await guardWorktreeTarget(workspaceRoot, repoRoot, target)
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
