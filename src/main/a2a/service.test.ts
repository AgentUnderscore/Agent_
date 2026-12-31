import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, type networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { A2aServerSettings } from '../../shared/a2a-server'
import { BotRegistry } from '../bots/registry'
import { FakeRuntimeAdapter } from '../harness/fake-adapter'
import type { FakeTurnScript } from '../harness/fake-script'
import { createHarnessFoundation, type HarnessFoundation } from '../harness/foundation'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import { TeamRegistry } from '../teams/registry'
import type { ExposureDirectories } from './exposures'
import { A2aServerService, pickLanIpv4 } from './service'
import { A2aTaskStore, listTaskExposureIds } from './task-store'

interface TempWorld {
  root: string
  foundation: HarnessFoundation
  database: AppDatabase
  bots: BotRegistry
  teams: TeamRegistry
}

const worlds: TempWorld[] = []
const services: A2aServerService[] = []
const dirs: string[] = []

function createWorld(scripts: FakeTurnScript[] = []): TempWorld {
  const root = mkdtempSync(join(tmpdir(), 'a2a-service-'))
  dirs.push(root)
  const workspaceRoot = join(root, 'workspaces')
  mkdirSync(workspaceRoot, { recursive: true })
  const bot: {
    id: string
    name: string
    color: string
    createdAt: number
    workspace: string
    profile: { roleID: string; skillIDs: string[]; description: string }
  } = {
    id: 'bot-1',
    name: 'Researcher',
    color: '#22d3ee',
    createdAt: 1,
    workspace: join(root, 'agent-workspace'),
    profile: { roleID: 'analyst', skillIDs: [], description: 'Finds evidence' }
  }
  mkdirSync(join(root, 'bots'), { recursive: true })
  writeFileSync(join(root, 'bots', 'bots.json'), JSON.stringify([bot]), 'utf8')
  const bots = new BotRegistry(join(root, 'bots'), async () => join(root, 'agent-workspace'))
  const teams = new TeamRegistry(join(root, 'teams.json'))
  const database = openAppDatabase(':memory:')
  const foundation = createHarnessFoundation(':memory:', {
    workspaceRoot,
    adapters: [new FakeRuntimeAdapter({ id: 'opencode', scripts })],
    database
  })
  const world = { root, foundation, database, bots, teams }
  worlds.push(world)
  return world
}

function createService(
  world: TempWorld,
  readSettings: () => Promise<A2aServerSettings>,
  readToken: () => Promise<string | null> = async () => null
): A2aServerService {
  const service = new A2aServerService({
    orchestrator: world.foundation.orchestrator,
    directories: { bots: world.bots, teams: world.teams },
    readSettings,
    readToken,
    taskStoreFor: (exposureId) => new A2aTaskStore(world.database.db, exposureId),
    listStoredExposureIds: async () => listTaskExposureIds(world.database.db)
  })
  services.push(service)
  return service
}

afterEach(async () => {
  for (const service of services.splice(0)) await service.stop()
  for (const world of worlds.splice(0)) {
    await world.foundation.orchestrator.close()
    world.foundation.close()
    world.database.close()
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

type Interfaces = ReturnType<typeof networkInterfaces>
type InterfaceEntry = NonNullable<Interfaces[string]>[number]

function iface(
  address: string,
  options: { internal?: boolean; family?: InterfaceEntry['family'] } = {}
): InterfaceEntry {
  return {
    address,
    netmask: '255.255.255.0',
    family: options.family ?? 'IPv4',
    mac: '00:00:00:00:00:00',
    internal: options.internal ?? false,
    cidr: `${address}/24`
  } as unknown as InterfaceEntry
}

describe('pickLanIpv4', () => {
  it('skips internal loopback and prefers RFC1918 private addresses', () => {
    const interfaces = {
      lo: [iface('127.0.0.1', { internal: true })],
      eth0: [iface('8.8.8.8')],
      wlan0: [iface('192.168.1.20')],
      docker0: [iface('172.16.5.4')]
    } as unknown as Interfaces
    expect(pickLanIpv4(interfaces)).toBe('192.168.1.20')
  })

  it('prefers 10/8 and 172.16/12 over other candidates', () => {
    expect(
      pickLanIpv4({ eth0: [iface('172.20.1.2')] } as unknown as Interfaces)
    ).toBe('172.20.1.2')
    expect(
      pickLanIpv4({ eth0: [iface('10.1.2.3'), iface('192.168.1.2')] } as unknown as Interfaces)
    ).toBe('10.1.2.3')
  })

  it('avoids APIPA addresses and falls back to loopback when nothing usable exists', () => {
    expect(
      pickLanIpv4({
        lo: [iface('127.0.0.1', { internal: true })],
        eth0: [iface('169.254.10.20')]
      } as unknown as Interfaces)
    ).toBe('127.0.0.1')
    expect(
      pickLanIpv4({ eth0: [iface('203.0.113.5')] } as unknown as Interfaces)
    ).toBe('203.0.113.5')
    expect(pickLanIpv4({} as Interfaces)).toBe('127.0.0.1')
  })

  it('accepts numeric family IPv4 entries', () => {
    const numeric = iface('192.168.50.2')
    ;(numeric as unknown as { family: number }).family = 4
    expect(
      pickLanIpv4({ eth0: [numeric] } as unknown as Interfaces)
    ).toBe('192.168.50.2')
  })
})

async function waitForCondition(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function sendMessageBody(
  id: number,
  text: string,
  contextId?: string
): string {
  return JSON.stringify({
    jsonrpc: '2.0',
    id,
    method: 'SendMessage',
    params: {
      tenant: '',
      message: {
        messageId: `m-${id}`,
        role: 'ROLE_USER',
        parts: [{ text }],
        ...(contextId ? { contextId } : {})
      },
      configuration: { returnImmediately: false }
    }
  })
}

const rpcHeaders = { 'Content-Type': 'application/json', 'A2A-Version': '1.0' }

describe('A2aServerService', () => {
  it('starts disabled with resolved exposures and no URLs, then enables and disables live', async () => {
    const world = createWorld()
    const team = await world.teams.create({
      name: 'Launch Team',
      brief: 'Writes launch copy',
      members: [{ kind: 'agent', id: 'bot-1', name: 'Researcher' }]
    })
    let stored: A2aServerSettings = {
      enabled: false,
      mode: 'loopback',
      exposures: [
        { id: 'researcher', kind: 'agent', targetId: 'bot-1' },
        { id: 'launch', kind: 'team', targetId: team.id },
        { id: 'ghost', kind: 'agent', targetId: 'missing' }
      ]
    }
    const service = createService(world, async () => stored)
    await service.start()
    const disabled = await service.getState()
    expect(disabled.settings).toEqual(stored)
    expect(disabled.status).toMatchObject({ available: true, running: false, mode: 'loopback' })
    expect(disabled.status.baseUrl).toBeUndefined()
    expect(disabled.status.exposures).toEqual([
      {
        id: 'researcher',
        kind: 'agent',
        targetId: 'bot-1',
        name: 'Researcher',
        description: 'Finds evidence',
        available: true
      },
      {
        id: 'launch',
        kind: 'team',
        targetId: team.id,
        name: 'Launch Team',
        description: 'Writes launch copy',
        available: true
      },
      {
        id: 'ghost',
        kind: 'agent',
        targetId: 'missing',
        name: 'missing',
        available: false,
        error: 'Agent not found: missing'
      }
    ])

    stored = { ...stored, enabled: true }
    await service.apply(stored)
    const enabled = await service.getState()
    expect(enabled.status.running).toBe(true)
    expect(enabled.status.port).toBeGreaterThan(0)
    expect(enabled.status.baseUrl).toBe(`http://127.0.0.1:${enabled.status.port}`)
    expect(enabled.status.startedAt).toBeTypeOf('number')
    expect(enabled.status.exposures[0]).toMatchObject({
      available: true,
      cardUrl: `${enabled.status.baseUrl}/a2a/researcher/.well-known/agent-card.json`,
      jsonRpcUrl: `${enabled.status.baseUrl}/a2a/researcher`
    })
    expect(enabled.status.exposures[1]?.jsonRpcUrl).toBe(
      `${enabled.status.baseUrl}/a2a/launch`
    )
    expect(enabled.status.exposures[2]?.available).toBe(false)

    await service.stop()
    const stopped = await service.getStatus()
    expect(stopped).toMatchObject({ available: true, running: false, mode: 'loopback' })
    expect(stopped.baseUrl).toBeUndefined()
    expect(stopped.port).toBeUndefined()
    expect(stopped.startedAt).toBeUndefined()
  })

  it('reports LAN token validation errors instead of binding', async () => {
    const world = createWorld()
    let token: string | null = 'too-short'
    const service = createService(
      world,
      async () => ({ enabled: true, mode: 'lan', exposures: [] }),
      async () => token
    )
    await service.start()
    const state = await service.getState()
    expect(state.status.running).toBe(false)
    expect(state.status.error).toContain('LAN mode requires a bearer token')
    expect(state.status.baseUrl).toBeUndefined()
    expect(state.tokenConfigured).toBe(true)

    token = null
    await service.apply({ enabled: true, mode: 'lan', exposures: [] })
    const missing = await service.getStatus()
    expect(missing.running).toBe(false)
    expect(missing.error).toContain('LAN mode requires a bearer token')
    const nextState = await service.getState()
    expect(nextState.tokenConfigured).toBe(false)
  })

  it('reads settings lazily on getState and surfaces read failures as status errors', async () => {
    const world = createWorld()
    const service = createService(world, async () => {
      throw new Error('settings unavailable')
    })
    await service.start()
    const state = await service.getState()
    expect(state.status).toMatchObject({
      available: true,
      running: false,
      error: 'settings unavailable'
    })
  })

  it('serializes concurrent apply calls so settings resolve one at a time', async () => {
    const world = createWorld()
    let release: (() => void) | null = null
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const calls: string[] = []
    const directories: ExposureDirectories = {
      bots: world.bots,
      teams: world.teams
    }
    const slowDirectories: ExposureDirectories = {
      bots: {
        list: () => directories.bots.list(),
        get: async (id) => {
          calls.push(id)
          await gate
          return directories.bots.get(id)
        }
      },
      teams: directories.teams
    }
    const service = new A2aServerService({
      orchestrator: world.foundation.orchestrator,
      directories: slowDirectories,
      readSettings: async () => ({
        enabled: false,
        mode: 'loopback',
        exposures: []
      })
    })
    services.push(service)
    const first = service.apply({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'first', kind: 'agent', targetId: 'bot-1' }]
    })
    const second = service.apply({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'second', kind: 'agent', targetId: 'bot-1' }]
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    // The second apply must not begin resolving its exposure while the first
    // one is still waiting on the directory lookup.
    expect(calls).toEqual(['bot-1'])
    release!()
    await Promise.all([first, second])
    expect(calls).toEqual(['bot-1', 'bot-1'])
    const state = await service.getState()
    expect(state.settings.exposures[0]?.id).toBe('second')
    expect(state.status.running).toBe(true)
    expect(state.status.exposures.map((exposure) => exposure.id)).toEqual(['second'])
  })

  it('serializes start and stop in call order and keeps working after failures', async () => {
    const world = createWorld()
    const stored: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    let shouldFail = false
    const service = createService(world, async () => {
      if (shouldFail) throw new Error('read failed')
      return stored
    })
    const start = service.start()
    const stop = service.stop()
    await Promise.all([start, stop])
    expect((await service.getStatus()).running).toBe(false)

    shouldFail = true
    await service.start()
    expect((await service.getStatus()).error).toBe('read failed')
    shouldFail = false
    await service.start()
    expect((await service.getStatus()).running).toBe(true)
    await service.stop()
    expect((await service.getStatus()).running).toBe(false)
  })

  it('rejects a request racing stop and preserves an input-required room task', async () => {
    const world = createWorld([
      { steps: [{ kind: 'approval', approvalId: 'hold-race', title: 'Hold' }] }
    ])
    const cancelTask = vi.fn(async () => [])
    const orchestrator = {
      listRooms: () => world.foundation.orchestrator.listRooms(),
      createRoom: (input: Parameters<typeof world.foundation.orchestrator.createRoom>[0]) =>
        world.foundation.orchestrator.createRoom(input),
      postMessage: (input: Parameters<typeof world.foundation.orchestrator.postMessage>[0]) =>
        world.foundation.orchestrator.postMessage(input),
      snapshot: (roomId: string) => world.foundation.orchestrator.snapshot(roomId),
      respond: (
        roomId: string,
        handle: string,
        response: Parameters<typeof world.foundation.orchestrator.respond>[2]
      ) => world.foundation.orchestrator.respond(roomId, handle, response),
      cancelTask,
      resumeParticipant: async () => false
    }
    const service = new A2aServerService({
      orchestrator,
      directories: { bots: world.bots, teams: world.teams },
      readSettings: async () => ({
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
      })
    })
    services.push(service)
    await service.start()
    const baseUrl = (await service.getStatus()).baseUrl!
    const rpc = (id: number, text: string): string =>
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'SendMessage',
        params: {
          tenant: '',
          message: { messageId: `m-${id}`, role: 'ROLE_USER', parts: [{ text }] },
          configuration: { returnImmediately: false }
        }
      })
    const headers = { 'Content-Type': 'application/json', 'A2A-Version': '1.0' }
    const first = await fetch(`${baseUrl}/a2a/researcher`, {
      method: 'POST',
      headers,
      body: rpc(1, 'Wait for approval')
    })
    const firstJson = (await first.json()) as {
      result?: { task?: { status?: { state?: string } } }
    }
    expect(firstJson.result?.task?.status?.state).toBe('TASK_STATE_INPUT_REQUIRED')
    const roomId = world.foundation.orchestrator.listRooms()[0]!.id
    const tasksBefore = world.foundation.orchestrator.snapshot(roomId)!.tasks.length
    const stopping = service.stop()
    const racing = await fetch(`${baseUrl}/a2a/researcher`, {
      method: 'POST',
      headers,
      body: rpc(2, 'Should not run')
    })
      .then(async (response) => ({ status: response.status }))
      .catch(() => null)
    if (racing) expect([404, 503]).toContain(racing.status)
    await stopping
    expect(cancelTask).not.toHaveBeenCalled()
    expect(world.foundation.orchestrator.listRooms()).toHaveLength(1)
    const snapshot = world.foundation.orchestrator.snapshot(roomId)!
    expect(snapshot.tasks).toHaveLength(tasksBefore)
    expect(snapshot.tasks[0]?.status.state).toBe('working')
  })

  it('returns 404, reports unavailable and fails suspended tasks when a target is deleted', async () => {
    const world = createWorld([
      { steps: [{ kind: 'approval', approvalId: 'hold-delete', title: 'Hold' }] }
    ])
    const service = createService(world, async () => ({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }))
    await service.start()
    const baseUrl = (await service.getStatus()).baseUrl!
    const first = await fetch(`${baseUrl}/a2a/researcher`, {
      method: 'POST',
      headers: rpcHeaders,
      body: sendMessageBody(1, 'Start then delete')
    })
    const firstJson = (await first.json()) as {
      result?: { task?: { id?: string; status?: { state?: string } } }
    }
    expect(firstJson.result?.task?.status?.state).toBe('TASK_STATE_INPUT_REQUIRED')
    const taskId = firstJson.result?.task?.id
    expect(taskId).toBeTruthy()
    const room = world.foundation.orchestrator.listRooms()[0]!

    writeFileSync(join(world.root, 'bots', 'bots.json'), '[]', 'utf8')
    const card = await fetch(`${baseUrl}/a2a/researcher/.well-known/agent-card.json`)
    expect(card.status).toBe(404)
    const rpc = await fetch(`${baseUrl}/a2a/researcher`, {
      method: 'POST',
      headers: rpcHeaders,
      body: sendMessageBody(2, 'Should be gone')
    })
    expect(rpc.status).toBe(404)
    const status = await service.getStatus()
    expect(status.running).toBe(true)
    const exposure = status.exposures[0]!
    expect(exposure).toMatchObject({ id: 'researcher', available: false })
    expect(exposure.cardUrl).toBeUndefined()
    expect(exposure.jsonRpcUrl).toBeUndefined()
    const failed = await new A2aTaskStore(world.database.db, 'researcher').load(taskId!)
    expect(failed?.status?.state).toBe(4)
    expect(JSON.stringify(failed)).toContain('unavailable')
    expect(world.foundation.orchestrator.snapshot(room.id)?.tasks[0]?.status.state).toBe('working')
  })

  it('rebuilds the runtime card and executor when an exposed team is renamed or edited', async () => {
    const world = createWorld()
    const team = await world.teams.create({
      name: 'Launch Team',
      brief: 'Writes launch copy',
      members: [{ kind: 'agent', id: 'bot-1', name: 'Researcher' }]
    })
    const service = createService(world, async () => ({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'launch', kind: 'team', targetId: team.id }]
    }))
    await service.start()
    const baseUrl = (await service.getStatus()).baseUrl!
    const cardUrl = `${baseUrl}/a2a/launch/.well-known/agent-card.json`
    const before = (await (await fetch(cardUrl)).json()) as { name: string }
    expect(before.name).toBe('Launch Team')

    await world.teams.update(team.id, {
      name: 'Renamed Team',
      brief: 'New brief',
      members: [
        { kind: 'agent', id: 'bot-1', name: 'Researcher' },
        { kind: 'opencode', id: 'writer', name: 'Writer' }
      ]
    })
    const after = (await (await fetch(cardUrl)).json()) as { name: string; description: string }
    expect(after.name).toBe('Renamed Team')
    expect(after.description).toBe('New brief')
    const status = await service.getStatus()
    expect(status.exposures[0]).toMatchObject({
      name: 'Renamed Team',
      description: 'New brief',
      available: true
    })

    const response = await fetch(`${baseUrl}/a2a/launch`, {
      method: 'POST',
      headers: rpcHeaders,
      body: sendMessageBody(1, 'Run after rename', 'ctx-rename-team')
    })
    const json = (await response.json()) as {
      result?: { task?: { status?: { state?: string } } }
    }
    expect(json.result?.task?.status?.state).toBe('TASK_STATE_COMPLETED')
    const room = world.foundation.orchestrator
      .listRooms()
      .find((item) => item.metadata?.a2a && typeof item.metadata.a2a === 'object')
    expect(room?.participants.map((participant) => participant.handle)).toEqual([
      'researcher',
      'writer'
    ])
  })

  it('creates a distinct room with new participants when an exposure is retargeted for the same context', async () => {
    const world = createWorld()
    const bots = await world.bots.list()
    const bot2 = {
      id: 'bot-2',
      name: 'Writer',
      color: '#f97316',
      createdAt: 2,
      workspace: join(world.root, 'writer-workspace'),
      profile: { roleID: 'writer', skillIDs: [], description: 'Writes copy' }
    }
    mkdirSync(bot2.workspace, { recursive: true })
    writeFileSync(
      join(world.root, 'bots', 'bots.json'),
      JSON.stringify([...bots, bot2]),
      'utf8'
    )
    let stored: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    const service = createService(world, async () => stored)
    await service.start()
    const firstUrl = (await service.getStatus()).baseUrl!
    const first = await fetch(`${firstUrl}/a2a/researcher`, {
      method: 'POST',
      headers: rpcHeaders,
      body: sendMessageBody(1, 'Run with first target', 'ctx-retarget')
    })
    expect(
      ((await first.json()) as { result?: { task?: { status?: { state?: string } } } }).result
        ?.task?.status?.state
    ).toBe('TASK_STATE_COMPLETED')
    const firstRoom = world.foundation.orchestrator.listRooms()[0]!

    stored = {
      ...stored,
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-2' }]
    }
    await service.apply(stored)
    const secondUrl = (await service.getStatus()).baseUrl!
    const second = await fetch(`${secondUrl}/a2a/researcher`, {
      method: 'POST',
      headers: rpcHeaders,
      body: sendMessageBody(2, 'Run with second target', 'ctx-retarget')
    })
    expect(
      ((await second.json()) as { result?: { task?: { status?: { state?: string } } } }).result
        ?.task?.status?.state
    ).toBe('TASK_STATE_COMPLETED')

    const rooms = world.foundation.orchestrator.listRooms()
    expect(rooms).toHaveLength(2)
    const secondRoom = rooms.find((room) => room.id !== firstRoom.id)!
    expect(firstRoom.participants[0]?.metadata).toMatchObject({ botID: 'bot-1' })
    expect(secondRoom.participants[0]?.metadata).toMatchObject({ botID: 'bot-2' })
    expect(secondRoom.metadata?.a2a).toMatchObject({
      exposureId: 'researcher',
      contextId: 'ctx-retarget'
    })
    expect((firstRoom.metadata?.a2a as { fingerprint?: string }).fingerprint).not.toBe(
      (secondRoom.metadata?.a2a as { fingerprint?: string }).fingerprint
    )
  })

  it('waits for blocked in-flight postMessage work and cancels its room task before stop resolves', async () => {
    const world = createWorld([
      { steps: [{ kind: 'approval', approvalId: 'hold-post', title: 'Hold' }] }
    ])
    const postGate: { release?: () => void; entered: boolean } = { entered: false }
    const orchestrator = {
      listRooms: () => world.foundation.orchestrator.listRooms(),
      createRoom: (input: Parameters<typeof world.foundation.orchestrator.createRoom>[0]) =>
        world.foundation.orchestrator.createRoom(input),
      postMessage: async (input: Parameters<typeof world.foundation.orchestrator.postMessage>[0]) => {
        const result = await world.foundation.orchestrator.postMessage(input)
        postGate.entered = true
        await new Promise<void>((resolve) => {
          postGate.release = resolve
        })
        return result
      },
      snapshot: (roomId: string) => world.foundation.orchestrator.snapshot(roomId),
      respond: (
        roomId: string,
        handle: string,
        response: Parameters<typeof world.foundation.orchestrator.respond>[2]
      ) => world.foundation.orchestrator.respond(roomId, handle, response),
      cancelTask: (roomId: string, taskId: string) =>
        world.foundation.orchestrator.cancelTask(roomId, taskId),
      resumeParticipant: async () => false
    }
    const service = new A2aServerService({
      orchestrator,
      directories: { bots: world.bots, teams: world.teams },
      readSettings: async () => ({
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
      })
    })
    services.push(service)
    await service.start()
    const baseUrl = (await service.getStatus()).baseUrl!
    const request = fetch(`${baseUrl}/a2a/researcher`, {
      method: 'POST',
      headers: rpcHeaders,
      body: sendMessageBody(1, 'Race stop')
    }).catch(() => null)
    await waitForCondition(() => postGate.entered)
    let stopped = false
    const stopping = service.stop().then(() => {
      stopped = true
    })
    await new Promise((resolve) => setTimeout(resolve, 15))
    expect(stopped).toBe(false)
    const release = postGate.release as () => void
    release()
    await stopping
    expect(stopped).toBe(true)
    await request
    const rooms = world.foundation.orchestrator.listRooms()
    const tasks = rooms.flatMap(
      (room) => world.foundation.orchestrator.snapshot(room.id)?.tasks ?? []
    )
    expect(tasks.length).toBeGreaterThan(0)
    expect(tasks.every((task) => task.status.state === 'canceled')).toBe(true)
  })

  it('restarts cleanly on apply and closes the old listener', async () => {
    const world = createWorld()
    let stored: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    let token: string | null = null
    const service = createService(
      world,
      async () => stored,
      async () => token
    )
    await service.start()
    const first = await service.getStatus()
    expect(first.running).toBe(true)
    const oldUrl = `${first.baseUrl}/a2a/researcher/.well-known/agent-card.json`
    expect((await fetch(oldUrl)).status).toBe(200)

    stored = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    token = 'new-token'
    await service.apply(stored)
    const second = await service.getStatus()
    expect(second.running).toBe(true)
    expect(second.exposures[0]?.cardUrl).toContain(`:${second.port}/a2a/researcher/`)
    const oldStatus = await fetch(oldUrl)
      .then((response) => response.status)
      .catch(() => 0)
    expect(oldStatus).not.toBe(200)
    expect((await fetch(second.exposures[0]!.cardUrl!)).status).toBe(401)
    expect(
      (
        await fetch(second.exposures[0]!.cardUrl!, {
          headers: { Authorization: 'Bearer new-token' }
        })
      ).status
    ).toBe(200)
  })
})
