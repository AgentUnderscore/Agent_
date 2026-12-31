import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  OpenSessionRequest,
  Receipt,
  RuntimeAdapter,
  RuntimeCapabilities,
  RuntimeCommandMode,
  RuntimeInputMode,
  RuntimeSession
} from '../../shared/harness/runtime'
import { openHarnessDatabase } from './database'
import { RuntimeAdapterRegistry } from './registry'
import { RoomRegistry } from './room-registry'
import { RoomStore } from './room-store'
import { RuntimePool } from './runtime-pool'
import { HarnessStore } from './store'

const pools: RuntimePool[] = []
const dbs: Array<ReturnType<typeof openHarnessDatabase>> = []
const tempDirs: string[] = []

afterEach(async () => {
  for (const pool of pools.splice(0)) await pool.close()
  for (const db of dbs.splice(0)) db.close()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const CAPS: RuntimeCapabilities = {
  steer: false,
  queue: true,
  approvals: false,
  questions: false,
  resume: false,
  modelSelection: false,
  reasoningEffort: false,
  fastMode: false,
  modes: [],
  configOptions: {},
  compact: false,
  fork: false,
  diff: false,
  streaming: 'coarse',
  sandbox: 'host'
}

function stubSession(id: string, onClose: () => void, events: RuntimeEvent[] = []): RuntimeSession {
  const receipt = (mode: RuntimeCommandMode): Receipt => ({
    commandId: `${id}-cmd`,
    status: 'accepted',
    mode,
    attemptId: id
  })
  return {
    id,
    nativeRef: id,
    send: async (_input, mode: RuntimeInputMode) => receipt(mode),
    interrupt: async () => receipt('interrupt'),
    cancel: async () => receipt('cancel'),
    respond: async () => receipt('respond'),
    events: async function* () {
      for (const event of events) yield event
    },
    close: async () => {
      onClose()
    }
  }
}

function setup(): {
  db: ReturnType<typeof openHarnessDatabase>
  store: HarnessStore
  rooms: RoomRegistry
  registry: RuntimeAdapterRegistry
  pool: RuntimePool
} {
  const db = openHarnessDatabase(':memory:')
  dbs.push(db)
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-runtime-pool-'))
  tempDirs.push(workspaceRoot)
  const store = new HarnessStore(db)
  const roomStore = new RoomStore(db)
  let sequence = 0
  const rooms = new RoomRegistry(roomStore, {
    workspaceRoot,
    now: () => 1_700_000_000_000 + sequence,
    idFactory: () => `room-${++sequence}`
  })
  const registry = new RuntimeAdapterRegistry()
  const pool = new RuntimePool({
    registry,
    sessions: store,
    rooms,
    onEvent: () => undefined
  })
  pools.push(pool)
  return { db, store, rooms, registry, pool }
}

describe('RuntimePool open and close lifecycle', () => {
  it('closes a freshly opened runtime session when capabilities fails during open', async () => {
    const { store, rooms, registry, pool } = setup()
    let closeCount = 0
    const adapter: RuntimeAdapter = {
      id: 'probe',
      probe: async () => ({ available: true }),
      capabilities: async () => {
        throw new Error('capabilities unavailable')
      },
      openSession: async () =>
        stubSession('runtime-1', () => {
          closeCount += 1
        })
    }
    registry.register(adapter)
    const room = await rooms.create({
      name: 'Pool room',
      profileId: 'content',
      participants: [{ name: 'Probe', handle: 'p', adapterId: 'probe' }]
    })

    await expect(pool.open(room, room.participants[0]!)).rejects.toThrow('capabilities unavailable')
    expect(closeCount).toBe(1)
    expect(pool.resolve('runtime-1')).toBeNull()
    expect(store.listSessions()).toEqual([])
    expect(pool.participantState(room.id, 'p').pendingTurn).toBe(false)
  })

  it('waits for an in-flight open and closes the late session when close is called', async () => {
    const { rooms, registry, pool } = setup()
    let openStarted = false
    let releaseOpen: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      releaseOpen = resolve
    })
    let closeCount = 0
    const adapter: RuntimeAdapter = {
      id: 'slow',
      probe: async () => ({ available: true }),
      capabilities: async () => CAPS,
      openSession: async () => {
        openStarted = true
        await gate
        return stubSession('late-runtime', () => {
          closeCount += 1
        })
      }
    }
    registry.register(adapter)
    const room = await rooms.create({
      name: 'Slow room',
      profileId: 'content',
      participants: [{ name: 'Slow', handle: 's', adapterId: 'slow' }]
    })

    const opening = pool.open(room, room.participants[0]!).then(
      () => null,
      (error: unknown) => error
    )
    let closeFinished = false
    const closing = pool.close().then(() => {
      closeFinished = true
    })
    for (let step = 0; step < 20 && !openStarted; step += 1) {
      await Promise.resolve()
    }
    expect(openStarted).toBe(true)
    expect(closeFinished).toBe(false)

    releaseOpen()
    await closing
    const error = await opening
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('Runtime pool is closed')
    expect(closeCount).toBe(1)
    expect(pool.resolve('late-runtime')).toBeNull()
  })

  it('untracks the pending turn when the adapter send throws', async () => {
    const { rooms, registry, pool } = setup()
    let throwNext = true
    const adapter: RuntimeAdapter = {
      id: 'thrower',
      probe: async () => ({ available: true }),
      capabilities: async () => CAPS,
      openSession: async () => {
        const session = stubSession('throw-session', () => undefined)
        return {
          ...session,
          send: async (input, mode) => {
            if (throwNext) {
              throwNext = false
              throw new Error('send exploded')
            }
            return session.send(input, mode)
          }
        }
      }
    }
    registry.register(adapter)
    const room = await rooms.create({
      name: 'Throw room',
      profileId: 'content',
      participants: [{ name: 'Thrower', handle: 't', adapterId: 'thrower' }]
    })
    await pool.open(room, room.participants[0]!)

    await expect(pool.send(room.id, 't', { text: 'first' })).rejects.toThrow('send exploded')
    expect(pool.participantState(room.id, 't').pendingTurn).toBe(false)

    const accepted = await pool.send(room.id, 't', { text: 'second' })
    expect(accepted.receipt.status).toBe('accepted')
    expect(pool.participantState(room.id, 't').pendingTurn).toBe(true)
  })

  it('strips reserved session metadata supplied by room participants', async () => {
    const { rooms, registry, pool } = setup()
    const captured: OpenSessionRequest[] = []
    const adapter: RuntimeAdapter = {
      id: 'meta',
      probe: async () => ({ available: true }),
      capabilities: async () => CAPS,
      openSession: async (request) => {
        captured.push(request)
        return stubSession('meta-runtime', () => undefined)
      }
    }
    registry.register(adapter)
    const room = await rooms.create({
      name: 'Meta room',
      profileId: 'content',
      participants: [
        {
          name: 'Meta',
          handle: 'm',
          adapterId: 'meta',
          metadata: {
            nativeRef: 'injected-ref',
            fork: true,
            claudeSessionId: 'injected-claude',
            sessionRef: 'injected-session',
            codexThreadId: 'injected-thread',
            threadId: 'injected-thread-2',
            opencodeSessionID: 'injected-open',
            mode: 'plan'
          }
        }
      ]
    })

    await pool.open(room, room.participants[0]!)

    expect(captured).toHaveLength(1)
    expect(captured[0]?.metadata).toMatchObject({
      mode: 'plan',
      handle: 'm',
      title: 'Meta room · Meta'
    })
    expect(captured[0]?.metadata).not.toHaveProperty('nativeRef')
    expect(captured[0]?.metadata).not.toHaveProperty('fork')
    expect(captured[0]?.metadata).not.toHaveProperty('claudeSessionId')
    expect(captured[0]?.metadata).not.toHaveProperty('sessionRef')
    expect(captured[0]?.metadata).not.toHaveProperty('codexThreadId')
    expect(captured[0]?.metadata).not.toHaveProperty('threadId')
    expect(captured[0]?.metadata).not.toHaveProperty('opencodeSessionID')
  })

  it('restores the stored session binding when resume opens a different native session', async () => {
    const { store, rooms, registry, pool } = setup()
    let opens = 0
    const adapter: RuntimeAdapter = {
      id: 'resume-mismatch',
      probe: async () => ({ available: true }),
      capabilities: async () => ({ ...CAPS, resume: true }),
      openSession: async (request) => {
        opens += 1
        const session = stubSession(`resume-${opens}`, () => undefined)
        return {
          ...session,
          id: request.sessionId ?? `resume-${opens}`,
          nativeRef: opens === 1 ? 'stored-native' : 'fresh-native'
        }
      }
    }
    registry.register(adapter)
    const room = await rooms.create({
      name: 'Resume room',
      profileId: 'content',
      participants: [{ name: 'Resumer', handle: 'r', adapterId: 'resume-mismatch' }]
    })
    await pool.open(room, room.participants[0]!)
    const sessionId = rooms.get(room.id)!.participants[0]!.sessionId!
    expect(store.getSession(sessionId)?.nativeRef).toBe('stored-native')
    await pool.close()

    const next = new RuntimePool({
      registry,
      sessions: store,
      rooms,
      onEvent: () => undefined
    })
    pools.push(next)
    await expect(next.resume(room.id, 'r')).rejects.toThrow('did not reattach')
    expect(store.getSession(sessionId)?.nativeRef).toBe('stored-native')
    expect(next.resolve('fresh-native')).toBeNull()
    expect(next.resolve(sessionId)).toBeNull()
  })

  it('reopens a runtime after its session reports closed', async () => {
    const { rooms, registry, pool } = setup()
    let opens = 0
    let firstClosed = false
    const adapter: RuntimeAdapter = {
      id: 'closes',
      probe: async () => ({ available: true }),
      capabilities: async () => CAPS,
      openSession: async () => {
        opens += 1
        const session = stubSession(`closes-${opens}`, () => undefined)
        const tracked = {
          ...session,
          isClosed: (): boolean => (opens === 1 ? firstClosed : false)
        }
        return tracked
      }
    }
    registry.register(adapter)
    const room = await rooms.create({
      name: 'Closes room',
      profileId: 'content',
      participants: [{ name: 'Closer', handle: 'c', adapterId: 'closes' }]
    })

    await pool.open(room, room.participants[0]!)
    expect(opens).toBe(1)
    firstClosed = true
    await pool.open(room, room.participants[0]!)
    expect(opens).toBe(2)
  })
})
