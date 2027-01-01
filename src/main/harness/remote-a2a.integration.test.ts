import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RemoteProfile } from '../../shared/harness/remote'
import { remoteProfileSecretKey } from '../../shared/harness/remote'
import { A2aServerService } from '../a2a/service'
import { A2aTaskStore, listTaskExposureIds } from '../a2a/task-store'
import { BotRegistry } from '../bots/registry'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import type { SecretCipher } from '../storage/secret-cipher'
import { SecretStore } from '../storage/secrets'
import { TeamRegistry } from '../teams/registry'
import { FakeRuntimeAdapter } from './fake-adapter'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'
import { ProfileAdapterSync } from './profile-adapters'
import { createRemoteRuntimeAdapter } from './remote-adapters'

class FakeCipher implements SecretCipher {
  async available(): Promise<boolean> {
    return true
  }

  async encrypt(text: string): Promise<Buffer> {
    return Buffer.from(`enc:${Buffer.from(text, 'utf8').toString('base64')}`, 'utf8')
  }

  async decrypt(data: Buffer): Promise<string> {
    return Buffer.from(data.toString('utf8').slice(4), 'base64').toString('utf8')
  }
}

interface World {
  root: string
  serverDb: AppDatabase
  clientDb: AppDatabase
  server: HarnessFoundation
  client: HarnessFoundation
  service: A2aServerService
  secrets: SecretStore
  baseUrl: string
}

const worlds: World[] = []
const dirs: string[] = []

function waitFor(predicate: () => boolean, timeoutMs = 5_000): Promise<void> {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const check = (): void => {
      if (predicate()) return resolve()
      if (Date.now() - started > timeoutMs) return reject(new Error('Timed out waiting'))
      setTimeout(check, 10)
    }
    check()
  })
}

async function createWorld(token: string): Promise<World> {
  const root = mkdtempSync(join(tmpdir(), 'remote-a2a-'))
  dirs.push(root)
  const bot = {
    id: 'bot-1',
    name: 'Researcher',
    color: '#22d3ee',
    createdAt: 1,
    workspace: join(root, 'researcher-workspace'),
    profile: { roleID: 'analyst', skillIDs: [], description: 'Researches topics' }
  }
  mkdirSync(join(root, 'bots'), { recursive: true })
  writeFileSync(join(root, 'bots', 'bots.json'), JSON.stringify([bot]), 'utf8')
  const bots = new BotRegistry(join(root, 'bots'), async () => join(root, 'researcher-workspace'))
  const teams = new TeamRegistry(join(root, 'teams.json'))
  const serverDb = openAppDatabase(':memory:')
  const server = createHarnessFoundation(':memory:', {
    workspaceRoot: join(root, 'server-workspaces'),
    database: serverDb,
    adapters: [
      new FakeRuntimeAdapter({
        id: 'opencode',
        scripts: [
          {
            steps: [
              {
                kind: 'event',
                event: { type: 'text.delta', delta: 'Remote brief' }
              }
            ]
          },
          {
            steps: [
              {
                kind: 'question',
                questionId: 'q-tone',
                prompt: 'Which tone?',
                options: ['formal', 'casual']
              },
              { kind: 'event', event: { type: 'text.delta', delta: 'Casual copy' } }
            ]
          },
          {
            steps: [{ kind: 'question', questionId: 'q-slow', prompt: 'Keep going?' }]
          }
        ]
      })
    ]
  })
  const service = new A2aServerService({
    orchestrator: server.orchestrator,
    directories: { bots, teams },
    readSettings: async () => ({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    }),
    readToken: async () => token,
    tokenPersisted: async () => true,
    secureStorageAvailable: async () => true,
    taskStoreFor: (exposureId) => new A2aTaskStore(serverDb.db, exposureId),
    listStoredExposureIds: async () => listTaskExposureIds(serverDb.db)
  })
  await service.start()
  const baseUrl = (await service.getStatus()).baseUrl!
  const clientDb = openAppDatabase(':memory:')
  const client = createHarnessFoundation(':memory:', {
    workspaceRoot: join(root, 'client-workspaces'),
    database: clientDb,
    adapters: [new FakeRuntimeAdapter({ id: 'local' })]
  })
  const secrets = new SecretStore(clientDb.db, new FakeCipher())
  const profile: RemoteProfile = {
    kind: 'a2a',
    id: 'researcher',
    name: 'Researcher',
    baseUrl,
    cardPath: '/a2a/researcher/.well-known/agent-card.json',
    auth: 'bearer'
  }
  const profiles: RemoteProfile[] = [profile]
  const adapters = new ProfileAdapterSync<RemoteProfile>(
    client.registry,
    () => profiles,
    (item) =>
      createRemoteRuntimeAdapter(item, {
        readSecret: () => secrets.get(remoteProfileSecretKey(item)),
        pollIntervalMs: 5,
        requestTimeoutMs: 3_000,
        cancelTimeoutMs: 3_000
      })
  )
  adapters.sync(profiles)
  const world = { root, serverDb, clientDb, server, client, service, secrets, baseUrl }
  worlds.push(world)
  return world
}

afterEach(async () => {
  for (const world of worlds.splice(0)) {
    await world.service.stop()
    await world.client.orchestrator.close()
    await world.server.orchestrator.close()
    world.client.close()
    world.server.close()
    world.clientDb.close()
    world.serverDb.close()
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('remote A2A participant in a peer room', () => {
  it('delegates, streams status, answers input-required and cancels against a real loopback server', async () => {
    const token = 'remote-a2a-secret-token'
    const world = await createWorld(token)
    const adapterId = 'remote-a2a:researcher'
    const adapter = world.client.registry.require(adapterId)
    expect(adapter.name).toBe('Researcher')

    // No credential in the profile or room: the adapter refuses before sending.
    expect(await adapter.probe()).toEqual({
      available: false,
      reason: 'Remote A2A bearer token is not configured'
    })

    const secretKey = remoteProfileSecretKey({ kind: 'a2a', id: 'researcher' })
    await world.secrets.set(secretKey, token)
    expect(await adapter.probe()).toEqual({ available: true, version: '1.0.0' })

    const room = await world.client.orchestrator.createRoom({
      name: 'Local and remote peers',
      profileId: 'content',
      participants: [
        { name: 'Local Worker', handle: 'local', adapterId: 'local' },
        { name: 'Remote Researcher', handle: 'researcher', adapterId }
      ]
    })

    const delegated = await world.client.orchestrator.delegate(
      { roomId: room.id, from: 'local' },
      { to: 'researcher', instruction: 'Draft a brief', wait: true, timeoutMs: 5_000 }
    )
    expect(delegated).toMatchObject({
      status: 'completed',
      summary: 'Remote brief'
    })
    const delegatedTask = world.client.orchestrator
      .snapshot(room.id)!
      .tasks.find((task) => task.id === delegated.taskId)!
    expect(delegatedTask.artifacts.some((artifact) => artifact.name === 'result')).toBe(true)
    const firstSnapshot = world.client.orchestrator.snapshot(room.id)!
    expect(
      firstSnapshot.events.some(
        (event) =>
          event.type === 'runtime' &&
          event.event.type === 'diagnostics' &&
          event.event.code === 'a2a.status'
      )
    ).toBe(true)
    expect(
      firstSnapshot.events.some(
        (event) =>
          event.type === 'runtime' &&
          event.event.type === 'text.delta' &&
          event.event.delta === 'Remote brief'
      )
    ).toBe(true)

    const posted = await world.client.orchestrator.postMessage({
      roomId: room.id,
      text: '@researcher Write in my tone'
    })
    const questionTaskId = posted.taskIds[0]!
    await waitFor(() =>
      world.client.orchestrator
        .snapshot(room.id)!
        .events.some(
          (event) =>
            event.type === 'runtime' &&
            event.event.type === 'question.requested' &&
            event.event.questionId === 'q-tone'
        )
    )
    const receipt = await world.client.orchestrator.respond(room.id, 'researcher', {
      kind: 'question',
      questionId: 'q-tone',
      answer: 'casual'
    })
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'respond' })
    await waitFor(
      () =>
        world.client.orchestrator
          .snapshot(room.id)!
          .tasks.find((task) => task.id === questionTaskId)?.status.state === 'completed'
    )
    expect(
      world.client.orchestrator.snapshot(room.id)!.tasks.find((task) => task.id === questionTaskId)
        ?.artifacts[0]?.parts[0]
    ).toMatchObject({ kind: 'text', text: 'Casual copy' })

    const slow = await world.client.orchestrator.postMessage({
      roomId: room.id,
      text: '@researcher Run long work'
    })
    const slowTaskId = slow.taskIds[0]!
    await waitFor(() =>
      world.client.orchestrator
        .snapshot(room.id)!
        .events.some(
          (event) =>
            event.type === 'runtime' &&
            event.event.type === 'question.requested' &&
            event.event.questionId === 'q-slow'
        )
    )
    const canceled = await world.client.orchestrator.cancelTask(room.id, slowTaskId)
    expect(canceled.map((task) => task.id)).toContain(slowTaskId)
    await waitFor(
      () =>
        world.client.orchestrator.snapshot(room.id)!.tasks.find((task) => task.id === slowTaskId)
          ?.status.state === 'canceled'
    )
    await waitFor(() =>
      world.server.orchestrator
        .listRooms()
        .flatMap((serverRoom) => world.server.orchestrator.snapshot(serverRoom.id)?.tasks ?? [])
        .some((task) => task.status.state === 'canceled')
    )
    expect(
      world.client.orchestrator
        .snapshot(room.id)!
        .participants.find((item) => item.handle === 'researcher')?.status
    ).toBe('idle')
  })
})
