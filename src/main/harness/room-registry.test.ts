import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RoomProfile } from '../../shared/harness/room'
import { openHarnessDatabase } from './database'
import { RoomRegistry } from './room-registry'
import { RoomStore } from './room-store'
import { createTestGitRepo, gitIn } from './worktree-test-fixture'

const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harness-room-registry-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function setup(): {
  db: ReturnType<typeof openHarnessDatabase>
  store: RoomStore
  workspaceRoot: string
  registry: RoomRegistry
} {
  const db = openHarnessDatabase(':memory:')
  const store = new RoomStore(db)
  const workspaceRoot = tempDir()
  let sequence = 0
  const registry = new RoomRegistry(store, {
    workspaceRoot,
    now: () => 1_700_000_000_000 + sequence,
    idFactory: () => `room-${++sequence}`
  })
  return { db, store, workspaceRoot, registry }
}

describe('RoomRegistry', () => {
  it('snapshots a custom generic profile and binds a shared workspace', async () => {
    const { db, store, workspaceRoot, registry } = setup()
    const profile: RoomProfile = {
      id: 'campaign',
      name: 'Campaign room',
      instructions: 'Draft and review campaign copy.',
      workspace: { provider: 'shared', perParticipant: false, seed: 'template' },
      tools: [{ id: 'cms', scopes: ['external.draft'], maxRisk: 'draft' }],
      approvals: { requireFor: ['spend'] },
      budgets: { limits: { maxPublish: 2 } }
    }
    const projectFolder = tempDir()
    const room = await registry.create({
      name: 'Spring campaign',
      profile,
      projectFolder,
      participants: [
        { name: 'Copy Writer', adapterId: 'fake' },
        { name: 'Designer', handle: 'designer', adapterId: 'opencode' }
      ]
    })
    profile.tools?.push({ id: 'publish', scopes: ['external.publish'] })
    profile.workspace.provider = 'none'

    expect(room.id).toBe('room-1')
    expect(room.mode).toBe('peer')
    expect(room.projectFolder).toBe(projectFolder)
    expect(room.owner).toBe('user')
    expect(room.participants.map((item) => item.handle)).toEqual(['copy-writer', 'designer'])
    expect(room.policy.profileId).toBe('campaign')
    expect(room.policy.tools).toEqual([{ id: 'cms', scopes: ['external.draft'], maxRisk: 'draft' }])
    expect(room.policy.workspace.provider).toBe('shared')
    expect(room.workspace).toEqual({
      kind: 'shared',
      path: resolve(workspaceRoot, 'rooms', 'room-1', 'shared')
    })
    expect(store.listEvents(room.id).map((event) => event.type)).toEqual(['room.created'])
    expect(registry.get(room.id)).toEqual(room)
    expect(registry.list()).toEqual([room])
    // The canonical project folder exists untouched by workspace creation.
    expect(existsSync(projectFolder)).toBe(true)
    db.close()
  })

  it('binds real per-participant worktrees under the app-managed worktrees root', async () => {
    const { db, workspaceRoot, registry } = setup()
    const { repo: projectFolder, commit } = createTestGitRepo()
    tempDirs.push(projectFolder)
    const room = await registry.create({
      name: 'Code room',
      profileId: 'code',
      projectFolder,
      participants: [{ name: 'Ada', handle: 'ada', adapterId: 'fake' }]
    })
    expect(room.workspace).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', room.id),
      baseRef: commit
    })
    expect(room.projectFolder).toBe(projectFolder)

    const workspace = await registry.bindParticipant(room.id, 'ada')
    expect(workspace).toEqual({
      kind: 'worktree',
      path: resolve(workspaceRoot, 'worktrees', room.id, 'ada'),
      branch: `agent/room/${room.id}/ada`,
      baseRef: commit
    })
    expect(gitIn(workspace!.path, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe(
      `agent/room/${room.id}/ada`
    )
    expect(gitIn(workspace!.path, ['rev-parse', 'HEAD'])).toBe(commit)
    expect(registry.get(room.id)?.participants[0]?.workspace).toEqual(workspace)
    expect(registry.get(room.id)?.policy.profileId).toBe('code')
    db.close()
  })

  it('supports isolated, none, and project-local shared policies', async () => {
    const { db, workspaceRoot, registry } = setup()
    const isolatedRoom = await registry.create({
      name: 'Scripts',
      profile: {
        id: 'scripts',
        name: 'Scripts',
        workspace: { provider: 'isolated', perParticipant: true },
        tools: [],
        approvals: { requireFor: [] },
        budgets: {}
      },
      participants: [{ name: 'Ivy', handle: 'ivy', adapterId: 'fake' }]
    })
    expect(isolatedRoom.workspace?.kind).toBe('isolated')
    const isolated = await registry.bindParticipant(isolatedRoom.id, 'ivy')
    expect(isolated).toEqual({
      kind: 'isolated',
      path: resolve(workspaceRoot, 'rooms', isolatedRoom.id, 'isolated', 'ivy')
    })

    const noneRoom = await registry.create({
      name: 'Remote',
      profile: {
        id: 'remote',
        name: 'Remote',
        workspace: { provider: 'none' },
        tools: [],
        approvals: { requireFor: [] },
        budgets: {}
      }
    })
    expect(noneRoom.workspace).toBeNull()

    const projectFolder = tempDir()
    const localRoom = await registry.create({
      name: 'Project shared',
      profile: {
        id: 'local',
        name: 'Local',
        workspace: { provider: 'shared', perParticipant: false, location: 'project-local' },
        tools: [],
        approvals: { requireFor: [] },
        budgets: {}
      },
      projectFolder,
      participants: [{ name: 'Bob', adapterId: 'fake' }]
    })
    expect(localRoom.workspace).toEqual({ kind: 'shared', path: resolve(projectFolder) })
    const bound = await registry.bindParticipant(localRoom.id, 'bob')
    expect(bound).toEqual(localRoom.workspace)
    db.close()
  })

  it('refuses server-only workspace providers when creating a local desktop room', async () => {
    const { db, registry } = setup()
    const profile = (provider: 'container' | 'remote'): RoomProfile => ({
      id: provider,
      name: provider,
      workspace: { provider },
      tools: [],
      approvals: { requireFor: [] },
      budgets: {}
    })
    await expect(
      registry.create({
        name: 'Container room',
        profile: profile('container'),
        projectFolder: tempDir()
      })
    ).rejects.toThrow(/not available for local rooms: container/)
    await expect(
      registry.create({ name: 'Remote room', profile: profile('remote') })
    ).rejects.toThrow(/not available for local rooms: remote/)
    expect(registry.list()).toEqual([])
    db.close()
  })

  it('keeps both participant bindings and a concurrent session attach', async () => {
    const { db, registry } = setup()
    const room = await registry.create({
      name: 'Concurrent room',
      profileId: 'content',
      participants: [
        { name: 'Ada', handle: 'ada', adapterId: 'fake' },
        { name: 'Bob', handle: 'bob', adapterId: 'fake' }
      ]
    })
    const bindingA = registry.bindParticipant(room.id, 'ada')
    const bindingB = registry.bindParticipant(room.id, 'bob')
    registry.attachSession(room.id, 'ada', 'session-ada')
    const [workspaceA, workspaceB] = await Promise.all([bindingA, bindingB])
    expect(workspaceA).toEqual(room.workspace)
    expect(workspaceB).toEqual(room.workspace)
    const stored = registry.get(room.id)!
    expect(stored.participants.find((item) => item.handle === 'ada')).toMatchObject({
      workspace: workspaceA,
      sessionId: 'session-ada'
    })
    expect(stored.participants.find((item) => item.handle === 'bob')).toMatchObject({
      workspace: workspaceB
    })
    db.close()
  })

  it('adds participants, attaches sessions and rejects unknown profiles or duplicate handles', async () => {
    const { db, store, registry } = setup()
    const room = await registry.create({
      name: 'Room',
      profileId: 'content',
      participants: [{ name: 'Ada', adapterId: 'fake' }]
    })
    const added = await registry.addParticipant(room.id, { name: 'Bob', adapterId: 'opencode' })
    expect(added.participants.map((item) => item.handle)).toEqual(['ada', 'bob'])
    const attached = registry.attachSession(room.id, 'bob', 'session-9')
    expect(attached.participants.find((item) => item.handle === 'bob')?.sessionId).toBe('session-9')
    const persisted = store.getRoom(room.id)?.participants.find((item) => item.handle === 'bob')
    expect(persisted?.sessionId).toBe('session-9')
    await expect(
      registry.addParticipant(room.id, { name: 'Ada', handle: 'ada', adapterId: 'fake' })
    ).rejects.toThrow(/Duplicate/)
    await expect(registry.create({ name: 'Bad', profileId: 'missing' })).rejects.toThrow(
      /Unknown room profile/
    )
    await expect(registry.create({ name: 'No profile' })).rejects.toThrow(/profile is required/i)
    db.close()
  })

  it('reserves the normalized owner handle against participant handles', async () => {
    const { db, registry } = setup()
    const room = await registry.create({
      name: 'Owner room',
      profileId: 'content',
      participants: [{ name: 'User', adapterId: 'fake' }]
    })
    expect(room.owner).toBe('user')
    expect(room.participants.map((item) => item.handle)).toEqual(['user-2'])

    await expect(
      registry.create({
        name: 'Explicit owner collision',
        profileId: 'content',
        participants: [{ name: 'User', handle: 'user', adapterId: 'fake' }]
      })
    ).rejects.toThrow(/Duplicate participant handle: user/)
    await expect(
      registry.addParticipant(room.id, { name: 'User', handle: 'user', adapterId: 'fake' })
    ).rejects.toThrow(/Duplicate participant handle: user/)

    const added = await registry.addParticipant(room.id, { name: 'User', adapterId: 'fake' })
    expect(added.participants.map((item) => item.handle)).toEqual(['user-2', 'user-3'])

    const owned = await registry.create({
      name: 'Custom owner room',
      profileId: 'content',
      owner: 'Owner',
      participants: [{ name: 'Owner', adapterId: 'fake' }]
    })
    expect(owned.owner).toBe('owner')
    expect(owned.participants.map((item) => item.handle)).toEqual(['owner-2'])
    await expect(
      registry.create({
        name: 'Owner handle collision',
        profileId: 'content',
        owner: 'Owner',
        participants: [{ name: 'Other', handle: 'owner', adapterId: 'fake' }]
      })
    ).rejects.toThrow(/Duplicate participant handle: owner/)
    await expect(
      registry.create({ name: 'Bad owner', profileId: 'content', owner: 'bad owner!' })
    ).rejects.toThrow(/Invalid room owner handle/)
    db.close()
  })
})
