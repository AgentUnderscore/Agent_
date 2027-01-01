import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** When to use: a workspace test needs a real git repository with one commit. */
export function createTestGitRepo(prefix = 'workspace-worktree-'): {
  repo: string
  commit: string
} {
  const repo = mkdtempSync(join(tmpdir(), prefix))
  gitIn(repo, ['-c', 'init.defaultBranch=main', 'init', '--quiet'])
  gitIn(repo, ['config', 'user.email', 'test@example.com'])
  gitIn(repo, ['config', 'user.name', 'Test'])
  gitIn(repo, ['config', 'commit.gpgsign', 'false'])
  writeFileSync(join(repo, 'README.md'), 'hello\n')
  gitIn(repo, ['add', 'README.md'])
  gitIn(repo, ['commit', '--quiet', '-m', 'init'])
  return { repo, commit: gitIn(repo, ['rev-parse', 'HEAD']) }
}

/** When to use: a test asserts git state in a temporary repository. */
export function gitIn(cwd: string, args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
}
