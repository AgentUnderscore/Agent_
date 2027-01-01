import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkspaceRef } from '../../shared/harness/domain'
import type { Room, RoomParticipant, WorkspacePolicy } from '../../shared/harness/room'
import { defaultGitRunner, type GitRunner } from './worktree-git'
import { createTestGitRepo, gitIn } from './worktree-test-fixture'
import { bindParticipantWorkspace, bindRoomWorkspace } from './workspace-binding'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'workspace-binding-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function participant(handle: string): RoomParticipant {
  return { handle, name: handle, kind: 'runtime', adapterId: 'fake' }
}

function makeRoom(
  id: string,
  workspace: WorkspaceRef,
  policy: WorkspacePolicy,
  projectFolder: string
): Room {
  return {
    id,
    name: 'Test room',
    mode: 'peer',
    projectFolder,
    policy: {
      profileId: 'code',
      profileName: 'Code',
      workspace: policy,
      tools: [],
      approvals: { requireFor: [] },
      budgets: {}
    },
    workspace,
    participants: [participant('ada')],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1
  }
}

describe('workspace binding providers', () => {
  it('creates per-participant worktrees and branches from the resolved base ref', async () => {
    const { repo, commit } = createTestGitRepo()
    tempDirs.push(repo)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: true, seed: 'repo' }
    const roomWorkspace = await bindRoomWorkspace(policy, {
      workspaceRoot,
      roomId: 'room-1',
      projectFolder: repo
    })
    expect(roomWorkspace).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', 'room-1'),
      baseRef: commit
    })
    const room = makeRoom('room-1', roomWorkspace!, policy, repo)
    const ada = await bindParticipantWorkspace(room, participant('ada'), workspaceRoot)
    expect(ada).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', 'room-1', 'ada'),
      branch: 'agent/room/room-1/ada',
      baseRef: commit
    })
    expect(gitIn(ada!.path, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('agent/room/room-1/ada')
    expect(gitIn(ada!.path, ['rev-parse', 'HEAD'])).toBe(commit)
    expect(readFileSync(join(ada!.path, 'README.md'), 'utf8').trim()).toBe('hello')

    const reused = await bindParticipantWorkspace(room, participant('ada'), workspaceRoot)
    expect(reused).toEqual(ada)
    const bob = await bindParticipantWorkspace(room, participant('bob'), workspaceRoot)
    expect(bob?.path).not.toBe(ada?.path)
    expect(gitIn(bob!.path, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('agent/room/room-1/bob')
    expect(gitIn(repo, ['status', '--porcelain'])).toBe('')
    expect(gitIn(repo, ['rev-parse', 'HEAD'])).toBe(commit)
    expect(readFileSync(join(repo, 'README.md'), 'utf8').trim()).toBe('hello')
    expect(gitIn(repo, ['worktree', 'list', '--porcelain']).match(/^worktree /gm)).toHaveLength(3)
  })

  it('branches worktrees from a policy base ref and rejects unknown refs', async () => {
    const { repo, commit: first } = createTestGitRepo()
    tempDirs.push(repo)
    writeFileSync(join(repo, 'README.md'), 'second\n')
    gitIn(repo, ['add', 'README.md'])
    gitIn(repo, ['commit', '--quiet', '-m', 'second'])
    const second = gitIn(repo, ['rev-parse', 'HEAD'])
    expect(second).not.toBe(first)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: false, baseRef: first }
    const workspace = await bindRoomWorkspace(policy, {
      workspaceRoot,
      roomId: 'room-base',
      projectFolder: repo
    })
    expect(workspace).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', 'room-base'),
      branch: 'agent/room/room-base',
      baseRef: first
    })
    expect(gitIn(workspace!.path, ['rev-parse', 'HEAD'])).toBe(first)
    expect(readFileSync(join(workspace!.path, 'README.md'), 'utf8').trim()).toBe('hello')
    const room = makeRoom('room-base', workspace!, policy, repo)
    expect(await bindParticipantWorkspace(room, participant('ada'), workspaceRoot)).toEqual(
      workspace
    )
    await expect(
      bindRoomWorkspace(
        { provider: 'worktree', baseRef: 'no-such-ref' },
        { workspaceRoot, roomId: 'room-missing', projectFolder: repo }
      )
    ).rejects.toThrow(/base ref not found/i)
  })

  it('reuses an existing branch and adopts a worktree already on it', async () => {
    const { repo, commit } = createTestGitRepo()
    tempDirs.push(repo)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: true }
    const roomWorkspace = await bindRoomWorkspace(policy, {
      workspaceRoot,
      roomId: 'room-1',
      projectFolder: repo
    })
    const room = makeRoom('room-1', roomWorkspace!, policy, repo)
    gitIn(repo, ['branch', 'agent/room/room-1/ada', commit])
    gitIn(repo, ['checkout', '--quiet', 'agent/room/room-1/ada'])
    writeFileSync(join(repo, 'ahead.txt'), 'ahead\n')
    gitIn(repo, ['add', 'ahead.txt'])
    gitIn(repo, ['-c', 'commit.gpgsign=false', 'commit', '--quiet', '--no-gpg-sign', '-m', 'ahead'])
    const ahead = gitIn(repo, ['rev-parse', 'HEAD'])
    gitIn(repo, ['checkout', '--quiet', 'main'])
    const reusedBranch = await bindParticipantWorkspace(room, participant('ada'), workspaceRoot)
    expect(reusedBranch).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', 'room-1', 'ada'),
      branch: 'agent/room/room-1/ada',
      baseRef: commit
    })
    expect(gitIn(reusedBranch!.path, ['rev-parse', 'HEAD'])).toBe(ahead)
    expect(gitIn(repo, ['branch', '--list', 'agent/room/room-1/ada'])).toContain(
      'agent/room/room-1/ada'
    )
    const existing = join(workspaceRoot, 'worktrees', 'room-1', 'legacy')
    mkdirSync(dirname(existing), { recursive: true })
    gitIn(repo, ['worktree', 'add', '-b', 'agent/room/room-1/bob', existing, commit])
    const adopted = await bindParticipantWorkspace(room, participant('bob'), workspaceRoot)
    expect(adopted).toEqual({
      kind: 'worktree',
      path: existing,
      branch: 'agent/room/room-1/bob',
      baseRef: commit
    })
    expect(existsSync(resolve(workspaceRoot, 'worktrees', 'room-1', 'bob'))).toBe(false)
  })

  it('serialises concurrent binds for the same participant worktree', async () => {
    const { repo, commit } = createTestGitRepo()
    tempDirs.push(repo)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: true }
    const roomWorkspace = await bindRoomWorkspace(policy, {
      workspaceRoot,
      roomId: 'room-1',
      projectFolder: repo
    })
    const room = makeRoom('room-1', roomWorkspace!, policy, repo)
    const [first, second] = await Promise.all([
      bindParticipantWorkspace(room, participant('ada'), workspaceRoot),
      bindParticipantWorkspace(room, participant('ada'), workspaceRoot)
    ])
    expect(first).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', 'room-1', 'ada'),
      branch: 'agent/room/room-1/ada',
      baseRef: commit
    })
    expect(second).toEqual(first)
    expect(existsSync(first!.path)).toBe(true)
    expect(gitIn(repo, ['worktree', 'list', '--porcelain']).match(/^worktree /gm)).toHaveLength(2)
    expect(gitIn(repo, ['branch', '--list', 'agent/room/room-1/ada'])).toContain(
      'agent/room/room-1/ada'
    )
  })

  it('prunes and recreates a worktree whose directory disappeared', async () => {
    const { repo, commit } = createTestGitRepo()
    tempDirs.push(repo)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: true }
    const roomWorkspace = await bindRoomWorkspace(policy, {
      workspaceRoot,
      roomId: 'room-1',
      projectFolder: repo
    })
    const room = makeRoom('room-1', roomWorkspace!, policy, repo)
    const first = await bindParticipantWorkspace(room, participant('ada'), workspaceRoot)
    rmSync(first!.path, { recursive: true, force: true })
    expect(existsSync(first!.path)).toBe(false)
    const recreated = await bindParticipantWorkspace(room, participant('ada'), workspaceRoot)
    expect(recreated).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', 'room-1', 'ada'),
      branch: 'agent/room/room-1/ada',
      baseRef: commit
    })
    expect(existsSync(recreated!.path)).toBe(true)
    expect(readFileSync(join(recreated!.path, 'README.md'), 'utf8').trim()).toBe('hello')
  })

  it('refuses a branch checked out outside the app workspace or path bound elsewhere', async () => {
    const { repo, commit } = createTestGitRepo()
    tempDirs.push(repo)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: true }
    const roomWorkspace = await bindRoomWorkspace(policy, {
      workspaceRoot,
      roomId: 'room-1',
      projectFolder: repo
    })
    const room = makeRoom('room-1', roomWorkspace!, policy, repo)
    gitIn(repo, ['checkout', '-b', 'agent/room/room-1/ada'])
    await expect(bindParticipantWorkspace(room, participant('ada'), workspaceRoot)).rejects.toThrow(
      /already checked out/i
    )
    gitIn(repo, ['checkout', '--quiet', commit])
    const target = resolve(workspaceRoot, 'worktrees', 'room-1', 'ada')
    mkdirSync(dirname(target), { recursive: true })
    gitIn(repo, ['worktree', 'add', '-b', 'other-branch', target, commit])
    await expect(bindParticipantWorkspace(room, participant('ada'), workspaceRoot)).rejects.toThrow(
      /already bound/i
    )
  })

  it('rejects path traversal and workspaces inside the primary checkout', async () => {
    const { repo } = createTestGitRepo()
    tempDirs.push(repo)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: true }
    await expect(
      bindRoomWorkspace(policy, { workspaceRoot, roomId: '../escape', projectFolder: repo })
    ).rejects.toThrow(/Invalid workspace room id/)
    await expect(
      bindRoomWorkspace({ provider: 'shared' }, { workspaceRoot, roomId: '../escape' })
    ).rejects.toThrow(/Invalid workspace room id/)
    await expect(
      bindRoomWorkspace(policy, {
        workspaceRoot: join(repo, 'app-workspaces'),
        roomId: 'room-1',
        projectFolder: repo
      })
    ).rejects.toThrow(/outside the primary checkout/)
    await expect(bindRoomWorkspace(policy, { workspaceRoot, roomId: 'room-1' })).rejects.toThrow(
      /requires a project folder/
    )
    await expect(
      bindRoomWorkspace(policy, {
        workspaceRoot,
        roomId: 'room-1',
        projectFolder: tempDir()
      })
    ).rejects.toThrow(/requires a git repository/)
    const roomWorkspace = await bindRoomWorkspace(policy, {
      workspaceRoot,
      roomId: 'room-1',
      projectFolder: repo
    })
    const room = makeRoom('room-1', roomWorkspace!, policy, repo)
    await expect(
      bindParticipantWorkspace(room, participant('../escape'), workspaceRoot)
    ).rejects.toThrow(/Invalid workspace participant handle/)
    const tampered = makeRoom(
      'room-1',
      { kind: 'worktree', path: resolve(workspaceRoot, '..', 'outside') },
      policy,
      repo
    )
    await expect(
      bindParticipantWorkspace(tampered, participant('ada'), workspaceRoot)
    ).rejects.toThrow(/escapes the workspace root/)
  })

  it('rolls back a created branch and directory when worktree creation fails', async () => {
    const { repo, commit } = createTestGitRepo()
    tempDirs.push(repo)
    const workspaceRoot = tempDir()
    const policy: WorkspacePolicy = { provider: 'worktree', perParticipant: false }
    const runGit: GitRunner = async (cwd, args) => {
      if (args[0] === 'worktree' && args[1] === 'add' && args.includes('-b')) {
        const branch = args[args.indexOf('-b') + 1]
        const base = args[args.length - 1]
        await defaultGitRunner(cwd, ['branch', branch, base])
        throw new Error('simulated worktree add failure')
      }
      return defaultGitRunner(cwd, args)
    }
    await expect(
      bindRoomWorkspace(
        policy,
        { workspaceRoot, roomId: 'room-fail', projectFolder: repo },
        { runGit }
      )
    ).rejects.toThrow(/simulated worktree add failure/)
    expect(gitIn(repo, ['branch', '--list', 'agent/room/room-fail'])).toBe('')
    expect(existsSync(resolve(workspaceRoot, 'worktrees', 'room-fail'))).toBe(false)
    expect(gitIn(repo, ['status', '--porcelain'])).toBe('')
    expect(gitIn(repo, ['rev-parse', 'HEAD'])).toBe(commit)
  })
})
