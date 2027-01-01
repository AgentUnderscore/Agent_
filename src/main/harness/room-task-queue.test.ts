import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  Receipt,
  RuntimeAdapter,
  RuntimeCapabilities,
  RuntimeCommandMode,
  RuntimeInput,
  RuntimeInputMode
} from '../../shared/harness/runtime'
import type { Room, RoomParticipant } from '../../shared/harness/room'
import type { FakeTurnScript } from './fake-script'
import { FakeRuntimeAdapter } from './fake-adapter'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'
import type { HarnessSessionRecord } from './orchestrator-types'
import { dispatchInbox } from './room-task-queue'
import type { RoomTaskEnv } from './room-task-support'
import type { RuntimeEventContext, RuntimePool, RuntimeSendResult } from './runtime-pool'

const foundations: HarnessFoundation[] = []
const tempDirs: string[] = []

afterEach(async () => {
  for (const foundation of foundations.splice(0)) {
    await foundation.orchestrator.close()
    foundation.close()
  }
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function createHarness(adapters: RuntimeAdapter[]): HarnessFoundation {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-task-queue-'))
  tempDirs.push(workspaceRoot)
  const foundation = createHarnessFoundation(':memory:', {
    workspaceRoot,
    adapters
  })
  foundations.push(foundation)
  return foundation
}

function fake(id: string, scripts: FakeTurnScript[] = [], steer = true): FakeRuntimeAdapter {
  return new FakeRuntimeAdapter({
    id,
    scripts,
    ...(steer ? {} : { capabilities: { steer: false } })
  })
}

async function waitFor(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function findSession(
  foundation: HarnessFoundation,
  handle: string,
  roomId: string
): HarnessSessionRecord | null {
  return (
    foundation.store
      .listSessions()
      .find((item) => item.metadata?.handle === handle && item.metadata?.roomId === roomId) ?? null
  )
}

function sessionFor(
  foundation: HarnessFoundation,
  handle: string,
  roomId: string
): HarnessSessionRecord {
  const record = findSession(foundation, handle, roomId)
  if (!record) throw new Error(`No session for ${handle} in ${roomId}`)
  return record
}

function isBusy(foundation: HarnessFoundation, roomId: string, handle: string): boolean {
  return (
    foundation.orchestrator
      .snapshot(roomId)
      ?.participants.find((participant) => participant.handle === handle)?.busy ?? false
  )
}

function turnInputs(foundation: HarnessFoundation, sessionId: string): Array<string | undefined> {
  return foundation.store
    .listEvents(sessionId)
    .filter((event) => event.type === 'turn.started')
    .map((event) => (event.type === 'turn.started' ? event.input : undefined))
}

function unreadIds(foundation: HarnessFoundation, handle: string): string[] {
  return foundation.store.inbox.list(handle, { unreadOnly: true }).map((entry) => entry.id)
}

const QUEUE_CAPABILITIES: RuntimeCapabilities = {
  steer: false,
  queue: true,
  approvals: true,
  questions: true,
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

function interceptingAdapter(
  inner: FakeRuntimeAdapter,
  intercept: (input: RuntimeInput, mode: RuntimeInputMode) => Receipt | Error | null
): RuntimeAdapter {
  return {
    id: inner.id,
    probe: () => inner.probe(),
    capabilities: () => inner.capabilities(),
    openSession: async (request) => {
      const session = await inner.openSession(request)
      return {
        id: session.id,
        ...(session.nativeRef ? { nativeRef: session.nativeRef } : {}),
        send: async (input, mode) => {
          const override = intercept(input, mode)
          if (override instanceof Error) throw override
          if (override) return override
          return session.send(input, mode)
        },
        interrupt: () => session.interrupt(),
        cancel: () => session.cancel(),
        respond: (response) => session.respond(response),
        events: () => session.events(),
        close: () => session.close()
      }
    }
  }
}

function rejectingAdapter(
  inner: FakeRuntimeAdapter,
  rejectedText: string,
  reason: string
): RuntimeAdapter {
  return interceptingAdapter(inner, (input, mode) =>
    input.text.includes(rejectedText)
      ? {
          commandId: `${inner.id}-rejected`,
          status: 'rejected',
          mode,
          attemptId: inner.id,
          reason
        }
      : null
  )
}

interface GatedAdapter {
  adapter: RuntimeAdapter
  started: () => boolean
  release: () => void
  sent: string[]
}

function gatedAdapter(id: string): GatedAdapter {
  let started = false
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const sent: string[] = []
  const sessionEvents: RuntimeEvent[] = []
  const receipt = (mode: RuntimeCommandMode): Receipt => ({
    commandId: `${id}-cmd`,
    status: 'accepted',
    mode,
    attemptId: `${id}-session`
  })
  const adapter: RuntimeAdapter = {
    id,
    probe: async () => ({ available: true }),
    capabilities: async () => QUEUE_CAPABILITIES,
    openSession: async () => {
      started = true
      await gate
      return {
        id: `${id}-session`,
        nativeRef: `${id}-session`,
        send: async (input, mode) => {
          sent.push(input.text)
          return receipt(mode)
        },
        interrupt: async () => receipt('interrupt'),
        cancel: async () => receipt('cancel'),
        respond: async () => receipt('respond'),
        events: async function* () {
          for (const event of sessionEvents) yield event
        },
        close: async () => undefined
      }
    }
  }
  return { adapter, started: () => started, release: () => release(), sent }
}

async function setupDelegateRace(id: string): Promise<{
  foundation: HarnessFoundation
  roomId: string
  gated: GatedAdapter
}> {
  const foundation = createHarness([])
  const gated = gatedAdapter(id)
  foundation.registry.register(gated.adapter)
  const room = await foundation.orchestrator.createRoom({
    name: 'Delegate race room',
    profileId: 'content',
    participants: [
      { name: 'Alpha', handle: 'a', adapterId: 'fake' },
      { name: 'Slow', handle: 'slow', adapterId: id }
    ]
  })
  return { foundation, roomId: room.id, gated }
}

describe('room task queue and inbox dispatch', () => {
  it('isolates same-handle participant inboxes across rooms and dispatches only the owning room', async () => {
    const roomAAdapter = fake('builder-a', [
      {
        steps: [
          { kind: 'approval', approvalId: 'hold-a', title: 'First room A task' },
          { kind: 'event', event: { type: 'text.delta', delta: 'A first done' } }
        ]
      },
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'A second done' } }] }
    ])
    const roomBAdapter = fake('builder-b', [
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'B task done' } }] }
    ])
    const foundation = createHarness([roomAAdapter, roomBAdapter])
    const roomA = await foundation.orchestrator.createRoom({
      name: 'Room A',
      profileId: 'content',
      participants: [{ name: 'Builder', handle: 'builder', adapterId: 'builder-a' }]
    })
    const roomB = await foundation.orchestrator.createRoom({
      name: 'Room B',
      profileId: 'content',
      participants: [{ name: 'Builder', handle: 'builder', adapterId: 'builder-b' }]
    })

    const first = await foundation.orchestrator.postMessage({
      roomId: roomA.id,
      text: '@builder first task'
    })
    const firstTaskId = first.taskIds[0]!
    await waitFor(() => isBusy(foundation, roomA.id, 'builder'))

    const second = await foundation.orchestrator.postMessage({
      roomId: roomA.id,
      text: '@builder second task'
    })
    const secondTaskId = second.taskIds[0]!
    expect(
      foundation.store.inbox
        .list('builder', { unreadOnly: true })
        .filter((entry) => entry.message.contextId === roomA.id && entry.taskId === secondTaskId)
    ).toHaveLength(1)

    const roomBPosted = await foundation.orchestrator.postMessage({
      roomId: roomB.id,
      text: '@builder room B task'
    })
    expect(roomBPosted.taskIds).toHaveLength(1)
    await waitFor(
      () =>
        foundation.orchestrator
          .snapshot(roomB.id)
          ?.tasks.find((task) => task.id === roomBPosted.taskIds[0])?.status.state === 'completed'
    )

    const sessionA = sessionFor(foundation, 'builder', roomA.id)
    const sessionB = sessionFor(foundation, 'builder', roomB.id)
    expect(turnInputs(foundation, sessionA.id)).toEqual(['@builder first task'])
    expect(turnInputs(foundation, sessionB.id)).toEqual(['@builder room B task'])

    const unreadAfterB = foundation.store.inbox.list('builder', { unreadOnly: true })
    expect(unreadAfterB).toHaveLength(1)
    expect(unreadAfterB[0]).toMatchObject({
      taskId: secondTaskId,
      kind: 'task-assigned'
    })
    expect(unreadAfterB[0]?.message.contextId).toBe(roomA.id)

    await foundation.orchestrator.respond(roomA.id, 'builder', {
      kind: 'approval',
      approvalId: 'hold-a',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator.snapshot(roomA.id)?.tasks.find((task) => task.id === secondTaskId)
          ?.status.state === 'completed'
    )

    expect(turnInputs(foundation, sessionA.id)).toEqual([
      '@builder first task',
      '@builder second task'
    ])
    expect(turnInputs(foundation, sessionB.id)).toEqual(['@builder room B task'])
    expect(unreadIds(foundation, 'builder')).toEqual([])
    const snapshotA = foundation.orchestrator.snapshot(roomA.id)!
    expect(snapshotA.tasks.find((task) => task.id === firstTaskId)?.status.state).toBe('completed')
    expect(snapshotA.tasks.find((task) => task.id === secondTaskId)?.status.state).toBe('completed')
  })

  it('does not dispatch another room unread message entries to a same-handle participant', async () => {
    const roomAAdapter = fake('iso-a')
    const roomBAdapter = fake('iso-b', [
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'B done' } }] }
    ])
    const foundation = createHarness([roomAAdapter, roomBAdapter])
    const roomA = await foundation.orchestrator.createRoom({
      name: 'Room A',
      profileId: 'content',
      participants: [{ name: 'Builder', handle: 'builder', adapterId: 'iso-a' }]
    })
    const roomB = await foundation.orchestrator.createRoom({
      name: 'Room B',
      profileId: 'content',
      participants: [{ name: 'Builder', handle: 'builder', adapterId: 'iso-b' }]
    })
    foundation.store.inbox.deliver({
      id: 'room-a-note',
      recipient: 'builder',
      sender: 'user',
      taskId: null,
      kind: 'message',
      message: {
        id: 'room-a-note-msg',
        contextId: roomA.id,
        taskId: null,
        from: 'user',
        to: 'builder',
        parts: [{ kind: 'text', text: 'room A note' }],
        createdAt: 1
      },
      createdAt: 1,
      readAt: null
    })

    const posted = await foundation.orchestrator.postMessage({
      roomId: roomB.id,
      text: '@builder room B task'
    })
    await waitFor(
      () =>
        foundation.orchestrator
          .snapshot(roomB.id)
          ?.tasks.find((task) => task.id === posted.taskIds[0])?.status.state === 'completed'
    )

    const sessionB = sessionFor(foundation, 'builder', roomB.id)
    expect(turnInputs(foundation, sessionB.id)).toEqual(['@builder room B task'])
    const note = foundation.store.inbox.list('builder').find((entry) => entry.id === 'room-a-note')
    expect(note?.readAt).toBeNull()
    expect(findSession(foundation, 'builder', roomA.id)).toBeNull()
  })

  it('leaves entries after a rejected send unread and retries only them in the owning room', async () => {
    const foundation = createHarness([])
    const room = await foundation.orchestrator.createRoom({
      name: 'Retry room',
      profileId: 'content',
      participants: [{ name: 'Worker', handle: 'worker', adapterId: 'fake' }]
    })
    const otherRoom = await foundation.orchestrator.createRoom({
      name: 'Other room',
      profileId: 'content'
    })

    const attempts: Array<{ roomId: string; handle: string; text: string }> = []
    let rejectAt: number | null = 2
    const stubRuntime = {
      open: async (
        targetRoom: Room,
        participant: RoomParticipant
      ): Promise<RuntimeEventContext> => ({
        roomId: targetRoom.id,
        handle: participant.handle,
        sessionId: 'stub-session'
      }),
      send: async (
        roomId: string,
        handle: string,
        input: RuntimeInput,
        options: { prefer?: RuntimeInputMode } = {}
      ): Promise<RuntimeSendResult> => {
        const attemptNo = attempts.length + 1
        const mode = options.prefer ?? 'queue'
        attempts.push({ roomId, handle, text: input.text })
        const rejected = rejectAt === attemptNo
        const receipt: Receipt = {
          commandId: `cmd-${attemptNo}`,
          status: rejected ? 'rejected' : 'accepted',
          mode,
          attemptId: `turn-${attemptNo}`,
          ...(rejected ? { reason: 'Runtime is busy' } : {})
        }
        return { receipt, mode }
      }
    }
    const env: RoomTaskEnv = {
      deps: {
        rooms: foundation.rooms,
        roomStore: foundation.roomStore,
        sessions: foundation.store,
        graph: foundation.tasks,
        registry: foundation.registry,
        runtime: stubRuntime as unknown as RuntimePool,
        now: () => 100,
        idFactory: () => 'env-id'
      },
      state: {
        active: new Map(),
        waiters: new Map(),
        statuses: new Map(),
        turnText: new Map(),
        lastError: new Map()
      },
      now: () => 100,
      idFactory: () => 'env-id'
    }

    const deliver = (id: string, contextId: string, text: string, createdAt: number): void => {
      foundation.store.inbox.deliver({
        id,
        recipient: 'worker',
        sender: 'user',
        taskId: null,
        kind: 'message',
        message: {
          id: `msg-${id}`,
          contextId,
          taskId: null,
          from: 'user',
          to: 'worker',
          parts: [{ kind: 'text', text }],
          createdAt
        },
        createdAt,
        readAt: null
      })
    }
    deliver('other-room', otherRoom.id, 'other room prompt', 0)
    deliver('first', room.id, 'first prompt', 1)
    deliver('second', room.id, 'second prompt', 2)

    await expect(dispatchInbox(env, room, 'worker')).rejects.toThrow('Runtime is busy')
    expect(attempts.map((attempt) => attempt.text)).toEqual(['first prompt', 'second prompt'])
    expect(unreadIds(foundation, 'worker')).toEqual(['other-room', 'second'])

    rejectAt = null
    attempts.length = 0
    const results = await dispatchInbox(env, room, 'worker')
    expect(results).toHaveLength(1)
    expect(results[0]?.receipt.status).toBe('accepted')
    expect(attempts.map((attempt) => attempt.text)).toEqual(['second prompt'])
    expect(unreadIds(foundation, 'worker')).toEqual(['other-room'])
    const readIds = foundation.store.inbox
      .list('worker')
      .filter((entry) => entry.readAt !== null)
      .map((entry) => entry.id)
    expect(readIds).toEqual(['first', 'second'])
  })

  it('holds a queued second task prompt until the busy first task completes', async () => {
    const worker = fake('queue-a', [
      {
        steps: [
          { kind: 'approval', approvalId: 'hold-first', title: 'First task' },
          { kind: 'event', event: { type: 'text.delta', delta: 'first done' } }
        ]
      },
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'second done' } }] }
    ])
    const foundation = createHarness([worker])
    const room = await foundation.orchestrator.createRoom({
      name: 'Queue room',
      profileId: 'content',
      participants: [{ name: 'Worker', handle: 'a', adapterId: 'queue-a' }]
    })

    const first = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a first task'
    })
    const firstTaskId = first.taskIds[0]!
    await waitFor(() => isBusy(foundation, room.id, 'a'))
    const session = sessionFor(foundation, 'a', room.id)

    const second = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a second task'
    })
    const secondTaskId = second.taskIds[0]!

    expect(turnInputs(foundation, session.id)).toEqual(['@a first task'])
    const midway = foundation.orchestrator.snapshot(room.id)!
    expect(midway.tasks.find((task) => task.id === firstTaskId)?.status.state).toBe('working')
    expect(midway.tasks.find((task) => task.id === secondTaskId)?.status.state).toBe('submitted')
    expect(
      foundation.store.inbox
        .list('a', { unreadOnly: true })
        .filter((entry) => entry.taskId === secondTaskId)
    ).toHaveLength(1)

    await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-first',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === secondTaskId)
          ?.status.state === 'completed'
    )

    expect(turnInputs(foundation, session.id)).toEqual(['@a first task', '@a second task'])
    const final = foundation.orchestrator.snapshot(room.id)!
    expect(final.tasks.find((task) => task.id === firstTaskId)?.status.state).toBe('completed')
    expect(final.tasks.find((task) => task.id === secondTaskId)?.status.state).toBe('completed')
  })

  it('runs the queued task when the front task is canceled', async () => {
    const worker = fake('queue-cancel-front', [
      { steps: [{ kind: 'approval', approvalId: 'hold-front', title: 'Front task' }] },
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'queued done' } }] }
    ])
    const foundation = createHarness([worker])
    const room = await foundation.orchestrator.createRoom({
      name: 'Cancel front room',
      profileId: 'content',
      participants: [{ name: 'Worker', handle: 'a', adapterId: 'queue-cancel-front' }]
    })

    const first = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a front task'
    })
    const firstTaskId = first.taskIds[0]!
    await waitFor(() => isBusy(foundation, room.id, 'a'))
    const session = sessionFor(foundation, 'a', room.id)
    const second = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a queued task'
    })
    const secondTaskId = second.taskIds[0]!

    const canceled = await foundation.orchestrator.cancelTask(room.id, firstTaskId)
    expect(canceled.map((task) => task.id)).toEqual([firstTaskId])

    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === secondTaskId)
          ?.status.state === 'completed'
    )
    const final = foundation.orchestrator.snapshot(room.id)!
    expect(final.tasks.find((task) => task.id === firstTaskId)?.status.state).toBe('canceled')
    expect(final.tasks.find((task) => task.id === secondTaskId)?.status.state).toBe('completed')
    expect(turnInputs(foundation, session.id)).toEqual(['@a front task', '@a queued task'])
    expect(unreadIds(foundation, 'a')).toEqual([])
  })

  it('cancels a queued non-front task without touching the active task or sending its prompt', async () => {
    const worker = fake('queue-cancel-queued', [
      {
        steps: [
          { kind: 'approval', approvalId: 'hold-active', title: 'Active task' },
          { kind: 'event', event: { type: 'text.delta', delta: 'active done' } }
        ]
      }
    ])
    const foundation = createHarness([worker])
    const room = await foundation.orchestrator.createRoom({
      name: 'Cancel queued room',
      profileId: 'content',
      participants: [{ name: 'Worker', handle: 'a', adapterId: 'queue-cancel-queued' }]
    })

    const first = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a active task'
    })
    const firstTaskId = first.taskIds[0]!
    await waitFor(() => isBusy(foundation, room.id, 'a'))
    const session = sessionFor(foundation, 'a', room.id)
    const second = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a queued task'
    })
    const secondTaskId = second.taskIds[0]!

    const canceled = await foundation.orchestrator.cancelTask(room.id, secondTaskId)
    expect(canceled.map((task) => task.id)).toEqual([secondTaskId])
    const midway = foundation.orchestrator.snapshot(room.id)!
    expect(midway.tasks.find((task) => task.id === firstTaskId)?.status.state).toBe('working')
    expect(midway.tasks.find((task) => task.id === secondTaskId)?.status.state).toBe('canceled')
    expect(isBusy(foundation, room.id, 'a')).toBe(true)
    expect(turnInputs(foundation, session.id)).toEqual(['@a active task'])

    await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-active',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === firstTaskId)
          ?.status.state === 'completed'
    )
    const final = foundation.orchestrator.snapshot(room.id)!
    expect(final.tasks.find((task) => task.id === firstTaskId)?.status.state).toBe('completed')
    expect(final.tasks.find((task) => task.id === secondTaskId)?.status.state).toBe('canceled')
    expect(turnInputs(foundation, session.id)).toEqual(['@a active task'])
  })

  it('wakes a waiting delegating parent when its delegated child is canceled', async () => {
    const parent = fake('wake-parent', [
      {
        steps: [
          { kind: 'approval', approvalId: 'hold-parent', title: 'Parent delegating' },
          { kind: 'event', event: { type: 'text.delta', delta: 'Parent first turn ended' } }
        ]
      },
      {
        steps: [
          { kind: 'event', event: { type: 'text.delta', delta: 'Parent finished after cancel' } }
        ]
      }
    ])
    const child = fake('wake-child', [
      { steps: [{ kind: 'approval', approvalId: 'hold-child', title: 'Child working' }] }
    ])
    const foundation = createHarness([parent, child])
    const room = await foundation.orchestrator.createRoom({
      name: 'Wake room',
      profileId: 'content',
      participants: [
        { name: 'Parent', handle: 'a', adapterId: 'wake-parent' },
        { name: 'Child', handle: 'b', adapterId: 'wake-child' }
      ]
    })

    const posted = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a parent work'
    })
    const parentTaskId = posted.taskIds[0]!
    await waitFor(() => isBusy(foundation, room.id, 'a'))
    const sessionA = sessionFor(foundation, 'a', room.id)

    const delegated = await foundation.orchestrator.delegateFromSession(
      sessionA.nativeRef ?? undefined,
      { to: 'b', instruction: 'child work' }
    )
    await waitFor(() => isBusy(foundation, room.id, 'b'))

    await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-parent',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator
          .snapshot(room.id)
          ?.participants.find((participant) => participant.handle === 'a')?.status === 'waiting'
    )
    const waiting = foundation.orchestrator.snapshot(room.id)!
    const waitingTask = waiting.tasks.find((task) => task.id === parentTaskId)!
    expect(waitingTask.status.state).toBe('working')
    expect(waitingTask.status.message).toBe('Waiting for delegated work')

    const canceled = await foundation.orchestrator.cancelTask(room.id, delegated.taskId)
    expect(canceled.map((task) => task.id)).toEqual([delegated.taskId])

    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === parentTaskId)
          ?.status.state === 'completed'
    )
    const inputs = turnInputs(foundation, sessionA.id)
    expect(inputs).toHaveLength(2)
    expect(inputs[0]).toBe('@a parent work')
    expect(inputs[1]).toContain('Task canceled:')
    expect(inputs[1]).toContain(delegated.taskId)

    const final = foundation.orchestrator.snapshot(room.id)!
    const parentTask = final.tasks.find((task) => task.id === parentTaskId)!
    expect(parentTask.status.state).toBe('completed')
    expect(parentTask.artifacts[0]?.parts[0]).toEqual({
      kind: 'text',
      text: 'Parent finished after cancel'
    })
  })

  it('wakes an open delegating parent when a queued child fails to dispatch', async () => {
    const parent = fake('fail-parent', [
      {
        steps: [
          { kind: 'approval', approvalId: 'hold-a', title: 'Parent' },
          { kind: 'event', event: { type: 'text.delta', delta: 'A first done' } }
        ]
      },
      {
        steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'parent handled failure' } }]
      }
    ])
    const child = fake('fail-child', [
      {
        steps: [
          { kind: 'approval', approvalId: 'hold-b', title: 'Front task' },
          { kind: 'event', event: { type: 'text.delta', delta: 'front done' } }
        ]
      }
    ])
    const foundation = createHarness([
      parent,
      rejectingAdapter(child, 'fail-me', 'send rejected for fail-me')
    ])
    const room = await foundation.orchestrator.createRoom({
      name: 'Failure wake room',
      profileId: 'content',
      participants: [
        { name: 'Parent', handle: 'a', adapterId: 'fail-parent' },
        { name: 'Worker', handle: 'b', adapterId: 'fail-child' }
      ]
    })
    const posted = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a root task'
    })
    const parentTaskId = posted.taskIds[0]!
    await waitFor(() => isBusy(foundation, room.id, 'a'))
    const sessionA = sessionFor(foundation, 'a', room.id)

    const front = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@b front task'
    })
    await waitFor(() => isBusy(foundation, room.id, 'b'))

    const delegated = await foundation.orchestrator.delegateFromSession(
      sessionA.nativeRef ?? undefined,
      { to: 'b', instruction: 'fail-me' }
    )
    await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-a',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator
          .snapshot(room.id)
          ?.participants.find((participant) => participant.handle === 'a')?.status === 'waiting'
    )

    await foundation.orchestrator.respond(room.id, 'b', {
      kind: 'approval',
      approvalId: 'hold-b',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === parentTaskId)
          ?.status.state === 'completed'
    )

    const final = foundation.orchestrator.snapshot(room.id)!
    expect(final.tasks.find((task) => task.id === front.taskIds[0])?.status.state).toBe('completed')
    const failedChild = final.tasks.find((task) => task.id === delegated.taskId)!
    expect(failedChild.status.state).toBe('failed')
    expect(failedChild.status.message).toBe('send rejected for fail-me')
    const parentTask = final.tasks.find((task) => task.id === parentTaskId)!
    expect(parentTask.status.state).toBe('completed')
    expect(parentTask.artifacts[0]?.parts[0]).toEqual({
      kind: 'text',
      text: 'parent handled failure'
    })
    expect(turnInputs(foundation, sessionA.id)).toEqual([
      '@a root task',
      'Task failed: send rejected for fail-me'
    ])
    expect(unreadIds(foundation, 'b')).toEqual([])
  })

  it('does not send a canceled prompt when runtime open resolves after cancel', async () => {
    const foundation = createHarness([])
    const gated = gatedAdapter('slow-open')
    foundation.registry.register(gated.adapter)
    const room = await foundation.orchestrator.createRoom({
      name: 'Deferred open room',
      profileId: 'content',
      participants: [{ name: 'Slow', handle: 'slow', adapterId: 'slow-open' }]
    })

    const posting = foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@slow work'
    })
    await waitFor(() => foundation.orchestrator.snapshot(room.id)?.tasks.length === 1)
    const taskId = foundation.orchestrator.snapshot(room.id)!.tasks[0]!.id
    await waitFor(() => gated.started())

    const canceled = await foundation.orchestrator.cancelTask(room.id, taskId)
    expect(canceled.map((task) => task.id)).toEqual([taskId])
    expect(
      foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === taskId)?.status
        .state
    ).toBe('canceled')

    gated.release()
    const posted = await posting
    expect(posted.taskIds).toEqual([taskId])
    expect(gated.sent).toEqual([])
    expect(
      foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === taskId)?.status
        .state
    ).toBe('canceled')
    expect(unreadIds(foundation, 'slow')).toEqual([])
  })

  it('keeps a queued wakeup turn from settling the next queued task when steer is unavailable', async () => {
    const worker = fake(
      'steerless-a',
      [
        {
          steps: [
            { kind: 'approval', approvalId: 'hold-task1', title: 'Task 1' },
            { kind: 'event', event: { type: 'text.delta', delta: 'task1 done' } }
          ]
        },
        { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'wakeup turn text' } }] },
        { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'task2 done' } }] }
      ],
      false
    )
    const childWorker = fake('steerless-b', [
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'child result' } }] }
    ])
    const foundation = createHarness([worker, childWorker])
    const room = await foundation.orchestrator.createRoom({
      name: 'Steerless room',
      profileId: 'content',
      participants: [
        { name: 'Worker', handle: 'a', adapterId: 'steerless-a' },
        { name: 'Child', handle: 'b', adapterId: 'steerless-b' }
      ]
    })
    const first = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a task1'
    })
    const firstTaskId = first.taskIds[0]!
    await waitFor(() => isBusy(foundation, room.id, 'a'))
    const sessionA = sessionFor(foundation, 'a', room.id)
    const second = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a task2'
    })
    const secondTaskId = second.taskIds[0]!

    const child = await foundation.orchestrator.delegateFromSession(
      sessionA.nativeRef ?? undefined,
      { to: 'b', instruction: 'child work' }
    )
    await waitFor(() => {
      const childDone =
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === child.taskId)
          ?.status.state === 'completed'
      const resultRead = foundation.store.inbox
        .list('a')
        .some(
          (entry) =>
            entry.kind === 'task-result' && entry.taskId === child.taskId && entry.readAt !== null
        )
      return childDone && resultRead
    })

    await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-task1',
      decision: 'approved'
    })
    await waitFor(() => {
      const tasks = foundation.orchestrator.snapshot(room.id)?.tasks ?? []
      return [firstTaskId, secondTaskId].every(
        (id) => tasks.find((task) => task.id === id)?.status.state === 'completed'
      )
    })

    const final = foundation.orchestrator.snapshot(room.id)!
    const firstTask = final.tasks.find((task) => task.id === firstTaskId)!
    const secondTask = final.tasks.find((task) => task.id === secondTaskId)!
    expect(firstTask.artifacts[0]?.parts[0]).toEqual({ kind: 'text', text: 'task1 done' })
    expect(secondTask.artifacts[0]?.parts[0]).toEqual({ kind: 'text', text: 'task2 done' })
    expect(turnInputs(foundation, sessionA.id)).toEqual(['@a task1', 'child result', '@a task2'])
    expect(unreadIds(foundation, 'a')).toEqual([])
  })

  it.each([true, false])(
    'does not wake a delegating participant with a waited delegate result: steer=%s',
    async (canSteer) => {
      const workerA = fake(
        'waitless-a',
        [
          {
            steps: [
              { kind: 'approval', approvalId: 'hold-wait', title: 'Hold' },
              { kind: 'event', event: { type: 'text.delta', delta: 'A done' } }
            ]
          }
        ],
        canSteer
      )
      const workerB = fake('waitless-b', [
        { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'B RESULT' } }] }
      ])
      const foundation = createHarness([workerA, workerB])
      const room = await foundation.orchestrator.createRoom({
        name: 'Wait room',
        profileId: 'content',
        participants: [
          { name: 'Alpha', handle: 'a', adapterId: 'waitless-a' },
          { name: 'Beta', handle: 'b', adapterId: 'waitless-b' }
        ]
      })
      const posted = await foundation.orchestrator.postMessage({
        roomId: room.id,
        text: '@a go'
      })
      const rootTaskId = posted.taskIds[0]!
      await waitFor(() => isBusy(foundation, room.id, 'a'))
      const sessionA = sessionFor(foundation, 'a', room.id)

      const result = await foundation.orchestrator.delegate(
        { roomId: room.id, from: 'a' },
        { to: 'b', instruction: 'do b', wait: true, timeoutMs: 5_000 }
      )
      expect(result).toMatchObject({ status: 'completed', summary: 'B RESULT' })
      const resultEntry = foundation.store.inbox
        .list('a')
        .find((entry) => entry.kind === 'task-result' && entry.taskId === result.taskId)
      expect(resultEntry?.readAt).not.toBeNull()

      await foundation.orchestrator.respond(room.id, 'a', {
        kind: 'approval',
        approvalId: 'hold-wait',
        decision: 'approved'
      })
      await waitFor(
        () =>
          foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === rootTaskId)
            ?.status.state === 'completed'
      )
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(turnInputs(foundation, sessionA.id)).toEqual(['@a go'])
      expect(
        foundation.store
          .listEvents(sessionA.id)
          .some((event) => event.type === 'diagnostics' && event.code === 'input.steered')
      ).toBe(false)
    }
  )

  it('keeps inbox delivery when a delegate wait times out', async () => {
    const workerA = fake(
      'timeout-a',
      [{ steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'A done' } }] }],
      false
    )
    const workerB = fake('timeout-b', [
      { steps: [{ kind: 'approval', approvalId: 'hold-timeout', title: 'Hold' }] }
    ])
    const foundation = createHarness([workerA, workerB])
    const room = await foundation.orchestrator.createRoom({
      name: 'Timeout room',
      profileId: 'content',
      participants: [
        { name: 'Alpha', handle: 'a', adapterId: 'timeout-a' },
        { name: 'Beta', handle: 'b', adapterId: 'timeout-b' }
      ]
    })
    const delegating = foundation.orchestrator.delegate(
      { roomId: room.id, from: 'a' },
      { to: 'b', instruction: 'slow b', wait: true, timeoutMs: 30 }
    )
    await waitFor(() => isBusy(foundation, room.id, 'b'))
    const result = await delegating
    expect(result.timedOut).toBe(true)

    await foundation.orchestrator.respond(room.id, 'b', {
      kind: 'approval',
      approvalId: 'hold-timeout',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === result.taskId)
          ?.status.state === 'completed'
    )
    await waitFor(() =>
      foundation.store
        .listSessions()
        .some((record) => record.metadata?.handle === 'a' && record.metadata?.roomId === room.id)
    )
    const sessionA = sessionFor(foundation, 'a', room.id)
    await waitFor(() => turnInputs(foundation, sessionA.id).length > 0)
    expect(turnInputs(foundation, sessionA.id)).toContain('Completed.')
  })

  it('fails an interrupted working task on restart and advances the queued task', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-task-restart-'))
    tempDirs.push(dir)
    const dbFile = join(dir, 'harness.db')
    const workspaceRoot = join(dir, 'workspaces')
    const first = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [fake('restart-a')]
    })
    const room = await first.orchestrator.createRoom({
      name: 'Restart room',
      profileId: 'content',
      participants: [{ name: 'Alpha', handle: 'a', adapterId: 'restart-a' }]
    })
    const interrupted = first.tasks.createTask({
      id: 'task-interrupted',
      contextId: room.id,
      from: 'user',
      to: 'a',
      instruction: 'first work'
    })
    first.tasks.updateState(interrupted.id, 'working')
    const queued = first.tasks.createTask({
      id: 'task-queued',
      contextId: room.id,
      from: 'user',
      to: 'a',
      instruction: '@a queued'
    })
    first.store.inbox.deliver({
      id: 'inbox-queued',
      recipient: 'a',
      sender: 'user',
      taskId: queued.id,
      kind: 'task-assigned',
      message: {
        id: 'msg-queued',
        contextId: room.id,
        taskId: queued.id,
        from: 'user',
        to: 'a',
        parts: [{ kind: 'text', text: '@a queued' }],
        createdAt: 1
      },
      createdAt: 1,
      readAt: null
    })
    await first.orchestrator.close()
    first.close()

    const second = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [
        fake('restart-a', [
          { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'queued done' } }] }
        ])
      ]
    })
    foundations.push(second)
    await waitFor(() => {
      const tasks = second.orchestrator.snapshot(room.id)?.tasks ?? []
      return (
        tasks.find((task) => task.id === 'task-interrupted')?.status.state === 'failed' &&
        tasks.find((task) => task.id === 'task-queued')?.status.state === 'completed'
      )
    })
    const snapshot = second.orchestrator.snapshot(room.id)!
    expect(snapshot.tasks.find((task) => task.id === 'task-interrupted')?.status).toMatchObject({
      state: 'failed',
      message: expect.stringContaining('restart')
    })
    expect(
      snapshot.tasks.find((task) => task.id === 'task-queued')?.artifacts[0]?.parts[0]
    ).toEqual({ kind: 'text', text: 'queued done' })
  })

  it('restores queued tasks after restart instead of skipping past a resumable pending approval', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-task-pending-'))
    tempDirs.push(dir)
    const dbFile = join(dir, 'harness.db')
    const workspaceRoot = join(dir, 'workspaces')
    const pendingWorker = (scripts: FakeTurnScript[] = []): FakeRuntimeAdapter =>
      new FakeRuntimeAdapter({
        id: 'pending-a',
        scripts,
        capabilities: { steer: false, resumePending: true }
      })
    const first = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [
        pendingWorker([
          {
            steps: [{ kind: 'approval', approvalId: 'hold-restart', title: 'Hold' }]
          }
        ])
      ]
    })
    const room = await first.orchestrator.createRoom({
      name: 'Pending room',
      profileId: 'content',
      participants: [{ name: 'Alpha', handle: 'a', adapterId: 'pending-a' }]
    })
    const firstPosted = await first.orchestrator.postMessage({
      roomId: room.id,
      text: '@a first'
    })
    await waitFor(() => isBusy(first, room.id, 'a'))
    const queued = await first.orchestrator.postMessage({
      roomId: room.id,
      text: '@a queued'
    })
    await first.orchestrator.close()
    first.close()

    const second = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [pendingWorker()]
    })
    foundations.push(second)
    await waitFor(
      () =>
        second.orchestrator
          .snapshot(room.id)
          ?.participants.find((participant) => participant.handle === 'a')?.status === 'waiting'
    )
    const posted = await second.orchestrator.postMessage({
      roomId: room.id,
      text: '@a second'
    })
    const snapshot = second.orchestrator.snapshot(room.id)!
    expect(snapshot.tasks.find((task) => task.id === firstPosted.taskIds[0])?.status.state).toBe(
      'working'
    )
    expect(snapshot.tasks.find((task) => task.id === queued.taskIds[0])?.status.state).toBe(
      'submitted'
    )
    expect(snapshot.tasks.find((task) => task.id === posted.taskIds[0])?.status.state).toBe(
      'submitted'
    )
    expect(snapshot.participants.find((participant) => participant.handle === 'a')?.status).toBe(
      'waiting'
    )
  })

  it('fails a lost pending approval on restart and advances the queue', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-task-lost-pending-'))
    tempDirs.push(dir)
    const dbFile = join(dir, 'harness.db')
    const workspaceRoot = join(dir, 'workspaces')
    const first = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [
        fake(
          'lost-pending-a',
          [{ steps: [{ kind: 'approval', approvalId: 'hold-lost', title: 'Hold' }] }],
          false
        )
      ]
    })
    const room = await first.orchestrator.createRoom({
      name: 'Lost pending room',
      profileId: 'content',
      participants: [{ name: 'Alpha', handle: 'a', adapterId: 'lost-pending-a' }]
    })
    const firstPosted = await first.orchestrator.postMessage({
      roomId: room.id,
      text: '@a first'
    })
    await waitFor(() => isBusy(first, room.id, 'a'))
    const queued = await first.orchestrator.postMessage({
      roomId: room.id,
      text: '@a queued'
    })
    await first.orchestrator.close()
    first.close()

    const second = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [
        fake(
          'lost-pending-a',
          [{ steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'queued done' } }] }],
          false
        )
      ]
    })
    foundations.push(second)
    await waitFor(() => {
      const tasks = second.orchestrator.snapshot(room.id)?.tasks ?? []
      return (
        tasks.find((task) => task.id === firstPosted.taskIds[0])?.status.state === 'failed' &&
        tasks.find((task) => task.id === queued.taskIds[0])?.status.state === 'completed'
      )
    })
    const snapshot = second.orchestrator.snapshot(room.id)!
    expect(snapshot.tasks.find((task) => task.id === firstPosted.taskIds[0])?.status).toMatchObject(
      {
        state: 'failed',
        message: expect.stringContaining('Runtime cannot resume')
      }
    )
    expect(
      snapshot.tasks.find((task) => task.id === queued.taskIds[0])?.artifacts[0]?.parts[0]
    ).toEqual({ kind: 'text', text: 'queued done' })
  })

  it('fails a restored submitted task whose assignment entry was already read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-task-read-submitted-'))
    tempDirs.push(dir)
    const dbFile = join(dir, 'harness.db')
    const workspaceRoot = join(dir, 'workspaces')
    const first = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [fake('read-a')]
    })
    const room = await first.orchestrator.createRoom({
      name: 'Read submitted room',
      profileId: 'content',
      participants: [{ name: 'Alpha', handle: 'a', adapterId: 'read-a' }]
    })
    const dispatched = first.tasks.createTask({
      id: 'task-dispatched',
      contextId: room.id,
      from: 'user',
      to: 'a',
      instruction: '@a dispatched'
    })
    first.store.inbox.deliver({
      id: 'inbox-dispatched',
      recipient: 'a',
      sender: 'user',
      taskId: dispatched.id,
      kind: 'task-assigned',
      message: {
        id: 'msg-dispatched',
        contextId: room.id,
        taskId: dispatched.id,
        from: 'user',
        to: 'a',
        parts: [{ kind: 'text', text: '@a dispatched' }],
        createdAt: 1
      },
      createdAt: 1,
      readAt: 2
    })
    const queued = first.tasks.createTask({
      id: 'task-next',
      contextId: room.id,
      from: 'user',
      to: 'a',
      instruction: '@a next'
    })
    first.store.inbox.deliver({
      id: 'inbox-next',
      recipient: 'a',
      sender: 'user',
      taskId: queued.id,
      kind: 'task-assigned',
      message: {
        id: 'msg-next',
        contextId: room.id,
        taskId: queued.id,
        from: 'user',
        to: 'a',
        parts: [{ kind: 'text', text: '@a next' }],
        createdAt: 3
      },
      createdAt: 3,
      readAt: null
    })
    await first.orchestrator.close()
    first.close()

    const second = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [
        fake('read-a', [
          { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'next done' } }] }
        ])
      ]
    })
    foundations.push(second)
    await waitFor(() => {
      const tasks = second.orchestrator.snapshot(room.id)?.tasks ?? []
      return (
        tasks.find((task) => task.id === 'task-dispatched')?.status.state === 'failed' &&
        tasks.find((task) => task.id === 'task-next')?.status.state === 'completed'
      )
    })
    const snapshot = second.orchestrator.snapshot(room.id)!
    expect(snapshot.tasks.find((task) => task.id === 'task-dispatched')?.status).toMatchObject({
      state: 'failed',
      message: expect.stringContaining('Interrupted by app restart')
    })
    expect(snapshot.tasks.find((task) => task.id === 'task-next')?.artifacts[0]?.parts[0]).toEqual({
      kind: 'text',
      text: 'next done'
    })
  })

  it('settles a delegated working pair on restart without completing the parent from a wake', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-task-restart-pair-'))
    tempDirs.push(dir)
    const dbFile = join(dir, 'harness.db')
    const workspaceRoot = join(dir, 'workspaces')
    const first = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [
        fake('pair-a', [
          {
            steps: [
              { kind: 'approval', approvalId: 'hold-pair-a', title: 'Parent hold' },
              { kind: 'event', event: { type: 'text.delta', delta: 'parent done' } }
            ]
          }
        ]),
        fake('pair-b', [
          {
            steps: [
              { kind: 'approval', approvalId: 'hold-pair-b', title: 'Child hold' },
              { kind: 'event', event: { type: 'text.delta', delta: 'child done' } }
            ]
          }
        ])
      ]
    })
    const room = await first.orchestrator.createRoom({
      name: 'Pair room',
      profileId: 'content',
      participants: [
        { name: 'Beta', handle: 'b', adapterId: 'pair-b' },
        { name: 'Alpha', handle: 'a', adapterId: 'pair-a' }
      ]
    })
    const posted = await first.orchestrator.postMessage({
      roomId: room.id,
      text: '@a parent work'
    })
    await waitFor(() => isBusy(first, room.id, 'a'))
    const sessionA = sessionFor(first, 'a', room.id)
    const child = await first.orchestrator.delegateFromSession(sessionA.nativeRef ?? undefined, {
      to: 'b',
      instruction: 'child work'
    })
    await waitFor(() => isBusy(first, room.id, 'b'))
    await waitFor(
      () =>
        first.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === child.taskId)?.status
          .state === 'working'
    )
    await first.orchestrator.close()
    first.close()

    const second = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [fake('pair-a'), fake('pair-b')]
    })
    foundations.push(second)
    await waitFor(() => {
      const tasks = second.orchestrator.snapshot(room.id)?.tasks ?? []
      return [posted.taskIds[0], child.taskId].every(
        (id) => tasks.find((task) => task.id === id)?.status.state === 'failed'
      )
    })
    const snapshot = second.orchestrator.snapshot(room.id)!
    expect(snapshot.tasks.find((task) => task.id === posted.taskIds[0])?.status.state).toBe(
      'failed'
    )
    expect(snapshot.tasks.find((task) => task.id === child.taskId)?.status.state).toBe('failed')
  })

  it('does not treat an older unanswered prompt as pending for a later interrupted task', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-task-old-prompt-'))
    tempDirs.push(dir)
    const dbFile = join(dir, 'harness.db')
    const workspaceRoot = join(dir, 'workspaces')
    const first = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [fake('floor-a')]
    })
    const room = await first.orchestrator.createRoom({
      name: 'Floor room',
      profileId: 'content',
      participants: [{ name: 'Alpha', handle: 'a', adapterId: 'floor-a' }]
    })
    first.rooms.attachSession(room.id, 'a', 'session-floor')
    first.roomStore.appendEvent(room.id, {
      type: 'runtime',
      at: 1,
      roomId: room.id,
      sessionId: 'session-floor',
      event: {
        type: 'approval.requested',
        sessionId: 'session-floor',
        turnId: 'turn-old',
        at: 1,
        approvalId: 'old-approval',
        title: 'Old approval'
      }
    })
    const current = first.tasks.createTask({
      id: 'task-current',
      contextId: room.id,
      from: 'user',
      to: 'a',
      instruction: 'current work'
    })
    first.tasks.updateState(current.id, 'working')
    first.roomStore.appendEvent(room.id, {
      type: 'task',
      at: 2,
      roomId: room.id,
      taskId: current.id,
      state: 'working',
      from: 'user',
      to: 'a',
      parentTaskId: null
    })
    await first.orchestrator.close()
    first.close()

    const second = createHarnessFoundation(dbFile, {
      workspaceRoot,
      adapters: [fake('floor-a')]
    })
    foundations.push(second)
    await waitFor(
      () =>
        second.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === current.id)?.status
          .state === 'failed'
    )
    expect(
      second.orchestrator.snapshot(room.id)?.participants.find((p) => p.handle === 'a')?.status
    ).not.toBe('waiting')
  })

  it('returns canceled promptly when a waiting delegate is canceled during open', async () => {
    const { foundation, roomId, gated } = await setupDelegateRace('slow-wait')
    const delegating = foundation.orchestrator.delegate(
      { roomId, from: 'a' },
      { to: 'slow', instruction: 'slow work', wait: true, timeoutMs: 5_000 }
    )
    await waitFor(() => gated.started())
    const taskId = foundation.orchestrator
      .snapshot(roomId)!
      .tasks.find((task) => task.to === 'slow')!.id
    const canceled = await foundation.orchestrator.cancelTask(roomId, taskId)
    expect(canceled.map((task) => task.id)).toEqual([taskId])

    const releasedAt = Date.now()
    gated.release()
    const result = await delegating
    expect(Date.now() - releasedAt).toBeLessThan(2_000)
    expect(result).toEqual({ taskId, status: 'canceled' })
    expect(result.timedOut).toBeUndefined()
    expect(gated.sent).toEqual([])
  })

  it('reports canceled for a non-waiting delegate canceled during open', async () => {
    const { foundation, roomId, gated } = await setupDelegateRace('slow-nowait')
    const delegating = foundation.orchestrator.delegate(
      { roomId, from: 'a' },
      { to: 'slow', instruction: 'slow work', wait: false }
    )
    await waitFor(() => gated.started())
    const taskId = foundation.orchestrator
      .snapshot(roomId)!
      .tasks.find((task) => task.to === 'slow')!.id
    await foundation.orchestrator.cancelTask(roomId, taskId)
    gated.release()
    const result = await delegating
    expect(result).toEqual({ taskId, status: 'canceled' })
    expect(gated.sent).toEqual([])
  })

  it('untracks a thrown runtime send so the next task is attributed to itself', async () => {
    const worker = fake('throw-a', [
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'task2 done' } }] }
    ])
    let throwNext = true
    const foundation = createHarness([
      interceptingAdapter(worker, () => {
        if (!throwNext) return null
        throwNext = false
        return new Error('send exploded')
      })
    ])
    const room = await foundation.orchestrator.createRoom({
      name: 'Throw room',
      profileId: 'content',
      participants: [{ name: 'Worker', handle: 'a', adapterId: 'throw-a' }]
    })

    const first = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a task1'
    })
    expect(first.failures).toEqual([{ handle: 'a', error: 'send exploded' }])
    expect(first.taskIds).toEqual([])
    const afterFailure = foundation.orchestrator.snapshot(room.id)!
    const failedTask = afterFailure.tasks.find((task) => task.to === 'a')!
    expect(failedTask.status.state).toBe('failed')
    expect(failedTask.status.message).toBe('send exploded')

    const second = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a task2'
    })
    expect(second.failures).toBeUndefined()
    const secondTaskId = second.taskIds[0]!
    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === secondTaskId)
          ?.status.state === 'completed'
    )
    const final = foundation.orchestrator.snapshot(room.id)!
    const secondTask = final.tasks.find((task) => task.id === secondTaskId)!
    expect(secondTask.artifacts[0]?.parts[0]).toEqual({ kind: 'text', text: 'task2 done' })
    const session = sessionFor(foundation, 'a', room.id)
    expect(turnInputs(foundation, session.id)).toEqual(['@a task2'])
  })
})
