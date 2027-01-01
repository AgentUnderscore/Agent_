import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Result of one git invocation. */
export interface GitResult {
  stdout: string
  stderr: string
}

/** Runs git in a working directory; injectable so tests can simulate failures. */
export type GitRunner = (cwd: string, args: string[]) => Promise<GitResult>

/** One entry parsed from `git worktree list --porcelain`. */
export interface GitWorktreeEntry {
  path: string
  branch?: string
  head?: string
  detached?: boolean
  bare?: boolean
  prunable?: boolean
}

/** Default git runner used by worktree workspaces. */
export const defaultGitRunner: GitRunner = async (cwd, args) => {
  const { stdout, stderr } = await run('git', ['-C', cwd, ...args], {
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  })
  return { stdout, stderr }
}

/** When to use: a worktree policy needs the primary checkout root of a project folder. */
export async function resolveRepoRoot(runGit: GitRunner, cwd: string): Promise<string> {
  try {
    const { stdout } = await runGit(cwd, ['rev-parse', '--show-toplevel'])
    const root = stdout.trim()
    if (!root) throw new Error('empty repository root')
    return resolve(root)
  } catch {
    throw new Error(`Worktree workspace requires a git repository: ${cwd}`)
  }
}

/** When to use: worktree creation needs a stable commit-ish resolved from policy or HEAD. */
export async function resolveWorktreeBaseRef(
  runGit: GitRunner,
  repoRoot: string,
  requested?: string
): Promise<string> {
  const ref = requested?.trim() || 'HEAD'
  if (ref.startsWith('-')) throw new Error(`Invalid worktree base ref: ${ref}`)
  try {
    const { stdout } = await runGit(repoRoot, [
      'rev-parse',
      '--verify',
      '--quiet',
      `${ref}^{commit}`
    ])
    const commit = stdout.trim()
    if (!commit) throw new Error('missing commit')
    return commit
  } catch {
    if (requested?.trim()) throw new Error(`Worktree base ref not found: ${ref}`)
    throw new Error('Worktree workspace requires a git repository with at least one commit')
  }
}

/** When to use: a reused branch or adopted worktree must report its real fork point. */
export async function resolveBranchBaseRef(
  runGit: GitRunner,
  repoRoot: string,
  branch: string,
  fallback: string
): Promise<string | undefined> {
  try {
    const { stdout } = await runGit(repoRoot, ['merge-base', fallback, branch])
    const commit = stdout.trim()
    return commit || undefined
  } catch {
    return undefined
  }
}

/** When to use: worktree adoption must know every worktree and branch of a repository. */
export async function listWorktrees(
  runGit: GitRunner,
  repoRoot: string
): Promise<GitWorktreeEntry[]> {
  const { stdout } = await runGit(repoRoot, ['worktree', 'list', '--porcelain'])
  const entries: GitWorktreeEntry[] = []
  let current: GitWorktreeEntry | null = null
  const flush = (): void => {
    if (current?.path) entries.push(current)
    current = null
  }
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (!line) {
      flush()
      continue
    }
    if (line.startsWith('worktree ')) {
      flush()
      current = { path: resolve(line.slice('worktree '.length)) }
      continue
    }
    if (!current) continue
    if (line.startsWith('branch ')) {
      current.branch = line.slice('branch '.length).replace(/^refs\/heads\//, '')
    } else if (line.startsWith('HEAD ')) {
      current.head = line.slice('HEAD '.length)
    } else if (line === 'detached') {
      current.detached = true
    } else if (line === 'bare') {
      current.bare = true
    } else if (line === 'prunable' || line.startsWith('prunable ')) {
      current.prunable = true
    }
  }
  flush()
  return entries
}

/** When to use: a missing worktree directory leaves a prunable entry to clear first. */
export async function pruneWorktrees(runGit: GitRunner, repoRoot: string): Promise<void> {
  try {
    await runGit(repoRoot, ['worktree', 'prune'])
  } catch {
    // Best effort: stale entries are re-checked by the caller.
  }
}

/** When to use: worktree creation decides between a new branch and an existing one. */
export async function branchExists(
  runGit: GitRunner,
  repoRoot: string,
  branch: string
): Promise<boolean> {
  try {
    await runGit(repoRoot, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])
    return true
  } catch (error) {
    const code = (error as { code?: number | string }).code
    if (code === 1 || code === '1') return false
    throw error
  }
}

/** When to use: rollback only deletes a branch whose tip is still the created base. */
export async function branchTip(
  runGit: GitRunner,
  repoRoot: string,
  branch: string
): Promise<string | null> {
  try {
    const { stdout } = await runGit(repoRoot, ['rev-parse', '--verify', `refs/heads/${branch}`])
    const tip = stdout.trim()
    return tip || null
  } catch {
    return null
  }
}

/** When to use: a worktree must be attached to a new or existing branch at a target path. */
export async function addWorktree(
  runGit: GitRunner,
  repoRoot: string,
  target: string,
  branch: string,
  baseRef: string,
  createBranch: boolean
): Promise<void> {
  const args = createBranch
    ? ['worktree', 'add', '-b', branch, target, baseRef]
    : ['worktree', 'add', target, branch]
  await runGit(repoRoot, args)
}

/** When to use: failed or abandoned worktree creation needs best-effort git cleanup. */
export async function removeWorktree(
  runGit: GitRunner,
  repoRoot: string,
  target: string
): Promise<void> {
  try {
    await runGit(repoRoot, ['worktree', 'remove', '--force', target])
  } catch {
    // The failed add may not have registered the worktree; prune below is enough.
  }
  await pruneWorktrees(runGit, repoRoot)
}

/** When to use: rollback must remove a branch created by a failed worktree add. */
export async function deleteBranch(
  runGit: GitRunner,
  repoRoot: string,
  branch: string
): Promise<void> {
  try {
    await runGit(repoRoot, ['branch', '-D', branch])
  } catch {
    // Best effort: the branch may not have been created before git failed.
  }
}
