// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../shared/labels'
import { CODE_ROOM_PROFILE, snapshotRoomProfile } from '../../../shared/harness/profiles'
import type {
  Room,
  RoomParticipantView,
  RoomSnapshot,
  StoredRoomEvent
} from '../../../shared/harness/room'
import type { Receipt } from '../../../shared/harness/runtime'
import type { RuntimeEvent } from '../../../shared/harness/events'
import { pendingRoomPrompts } from '../components/rooms/room-interactions-model'
import { useAppStore } from './app-store'
import { stopRoomsStore, useRoomsStore } from './rooms-store'

const initialAppState = useAppStore.getState()
const initialRoomsState = useRoomsStore.getState()

function room(id = 'room-1', patch: Partial<Room> = {}): Room {
  return {
    id,
    name: `Room ${id}`,
    mode: 'peer',
    policy: snapshotRoomProfile(CODE_ROOM_PROFILE),
    workspace: null,
    participants: [],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1,
    ...patch
  }
}

function participant(handle: string, sessionId: string): RoomParticipantView {
  return {
    handle,
    name: handle,
    kind: 'runtime',
    adapterId: 'claude',
    sessionId,
    status: 'working',
    busy: true
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

type EventInput = DistributiveOmit<RuntimeEvent, 'sessionId' | 'at'> & { at?: number }

function runtime(seq: number, sessionId: string, event: EventInput): StoredRoomEvent {
  return {
    type: 'runtime',
    seq,
    at: seq,
    roomId: 'room-1',
    sessionId,
    event: { sessionId, at: seq, ...event } as RuntimeEvent
  }
}

const APPROVAL = runtime(1, 'session-a', {
  type: 'approval.requested',
  approvalId: 'a1',
  title: 'Run tests'
})

const QUESTION = runtime(2, 'session-b', {
  type: 'question.requested',
  questionId: 'q1',
  prompt: 'Which file?',
  options: ['one.ts', 'two.ts']
})

function snapshot(
  roomId = 'room-1',
  events: StoredRoomEvent[] = [APPROVAL, QUESTION],
  participants: RoomParticipantView[] = [
    participant('builder', 'session-a'),
    participant('reviewer', 'session-b')
  ]
): RoomSnapshot {
  return { room: room(roomId), participants, messages: [], tasks: [], events }
}

function receipt(status: Receipt['status'], extra: Partial<Receipt> = {}): Receipt {
  return {
    commandId: 'cmd-1',
    status,
    mode: 'respond',
    attemptId: 'attempt-1',
    ...extra
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

async function settle(): Promise<void> {
  for (let index = 0; index < 8; index += 1) await Promise.resolve()
}

const initialSnapshot = snapshot()
const approvalKey = pendingRoomPrompts(initialSnapshot)[0]!.key
const questionKey = pendingRoomPrompts(initialSnapshot)[1]!.key

function api(): {
  onRoomChanged: ReturnType<typeof vi.fn>
  listRooms: ReturnType<typeof vi.fn>
  getRoomSnapshot: ReturnType<typeof vi.fn>
  createRoom: ReturnType<typeof vi.fn>
  postRoomMessage: ReturnType<typeof vi.fn>
  cancelRoomTask: ReturnType<typeof vi.fn>
  listRoomAdapters: ReturnType<typeof vi.fn>
  respondRoom: ReturnType<typeof vi.fn>
} {
  const value = {
    onRoomChanged: vi.fn(() => () => {}),
    listRooms: vi.fn(async () => [] as Room[]),
    getRoomSnapshot: vi.fn(async (roomId: string): Promise<RoomSnapshot | null> =>
      snapshot(roomId)
    ),
    createRoom: vi.fn(async (input: { name: string }) => room('created', { name: input.name })),
    postRoomMessage: vi.fn(async () => ({ messages: [], taskIds: [] })),
    cancelRoomTask: vi.fn(async () => []),
    listRoomAdapters: vi.fn(async () => []),
    respondRoom: vi.fn(async () => receipt('accepted') as Receipt | null)
  }
  Object.defineProperty(window, 'api', { value, configurable: true })
  return value
}

let mock: ReturnType<typeof api>

beforeEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useAppStore.setState({ harnessOrchestrator: true })
  mock = api()
})

afterEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function load(): void {
  useRoomsStore.setState({
    selectedRoomId: 'room-1',
    snapshot: initialSnapshot,
    responsePending: {},
    responseErrors: {},
    liveMessage: null
  })
}

describe('useRoomsStore respond', () => {
  it('sends the exact approval payload, locks only that prompt and refreshes', async () => {
    load()
    const pending = deferred<Receipt | null>()
    mock.respondRoom.mockReturnValueOnce(pending.promise)

    const request = useRoomsStore.getState().respond('room-1', 'builder', {
      kind: 'approval',
      approvalId: 'a1',
      decision: 'approved'
    })
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(true)
    expect(useRoomsStore.getState().responsePending[questionKey]).toBeUndefined()
    expect(mock.respondRoom).toHaveBeenCalledWith({
      roomId: 'room-1',
      handle: 'builder',
      response: { kind: 'approval', approvalId: 'a1', decision: 'approved' }
    })

    pending.resolve(receipt('accepted'))
    await expect(request).resolves.toBe(true)
    await settle()

    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(useRoomsStore.getState().responseErrors[approvalKey]).toBeNull()
    expect(useRoomsStore.getState().liveMessage).toBe(label('rooms.interaction.submitted'))
    expect(mock.getRoomSnapshot).toHaveBeenCalledWith('room-1')
  })

  it('sends the exact question payload and treats a queued receipt as submitted', async () => {
    load()
    mock.respondRoom.mockResolvedValueOnce(receipt('queued'))

    await expect(
      useRoomsStore.getState().respond('room-1', 'reviewer', {
        kind: 'question',
        questionId: 'q1',
        answer: 'one.ts'
      })
    ).resolves.toBe(true)

    expect(mock.respondRoom).toHaveBeenCalledWith({
      roomId: 'room-1',
      handle: 'reviewer',
      response: { kind: 'question', questionId: 'q1', answer: 'one.ts' }
    })
    expect(useRoomsStore.getState().liveMessage).toBe(label('rooms.interaction.submitted'))
    expect(mock.getRoomSnapshot).toHaveBeenCalledWith('room-1')
  })

  it('runs different prompts concurrently, blocks duplicates and keeps cleanup per key', async () => {
    load()
    const first = deferred<Receipt | null>()
    const second = deferred<Receipt | null>()
    mock.respondRoom.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const approval = useRoomsStore.getState().respond('room-1', 'builder', {
      kind: 'approval',
      approvalId: 'a1',
      decision: 'denied'
    })
    await expect(
      useRoomsStore.getState().respond('room-1', 'builder', {
        kind: 'approval',
        approvalId: 'a1',
        decision: 'approved'
      })
    ).resolves.toBe(false)
    expect(mock.respondRoom).toHaveBeenCalledTimes(1)

    const question = useRoomsStore.getState().respond('room-1', 'reviewer', {
      kind: 'question',
      questionId: 'q1',
      answer: 'two.ts'
    })
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(true)
    expect(useRoomsStore.getState().responsePending[questionKey]).toBe(true)
    expect(mock.respondRoom).toHaveBeenCalledTimes(2)

    first.resolve(receipt('accepted'))
    await approval
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(useRoomsStore.getState().responsePending[questionKey]).toBe(true)

    second.resolve(receipt('accepted'))
    await question
    await settle()
    expect(useRoomsStore.getState().responsePending[questionKey]).toBe(false)
  })

  it('holds prompt locks until the current refresh settles when refreshes overlap', async () => {
    load()
    const firstRefresh = deferred<RoomSnapshot | null>()
    const secondRefresh = deferred<RoomSnapshot | null>()
    mock.respondRoom.mockResolvedValue(receipt('accepted'))
    mock.getRoomSnapshot
      .mockReturnValueOnce(firstRefresh.promise)
      .mockReturnValueOnce(secondRefresh.promise)

    const approval = useRoomsStore.getState().respond('room-1', 'builder', {
      kind: 'approval',
      approvalId: 'a1',
      decision: 'approved'
    })
    await settle()
    expect(mock.getRoomSnapshot).toHaveBeenCalledTimes(1)
    const question = useRoomsStore.getState().respond('room-1', 'reviewer', {
      kind: 'question',
      questionId: 'q1',
      answer: 'one.ts'
    })
    await settle()
    expect(mock.getRoomSnapshot).toHaveBeenCalledTimes(2)

    firstRefresh.resolve(snapshot('room-1', [QUESTION]))
    await settle()
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(true)
    expect(useRoomsStore.getState().responsePending[questionKey]).toBe(true)
    expect(useRoomsStore.getState().snapshot).toEqual(initialSnapshot)

    secondRefresh.resolve(snapshot('room-1', []))
    await Promise.all([approval, question])
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(useRoomsStore.getState().responsePending[questionKey]).toBe(false)
    expect(useRoomsStore.getState().snapshot?.events).toEqual([])
  })

  it('records rejected receipts with and without a reason and still refreshes', async () => {
    load()
    mock.respondRoom
      .mockResolvedValueOnce(receipt('rejected', { reason: 'stale approval' }))
      .mockResolvedValueOnce(receipt('rejected'))
    mock.getRoomSnapshot.mockResolvedValue(snapshot('room-1', []))

    await expect(
      useRoomsStore.getState().respond('room-1', 'builder', {
        kind: 'approval',
        approvalId: 'a1',
        decision: 'approved'
      })
    ).resolves.toBe(false)
    expect(useRoomsStore.getState().responseErrors[approvalKey]).toBe(
      label('rooms.interaction.rejected', { error: 'stale approval' })
    )
    expect(useRoomsStore.getState().liveMessage).toBe(
      label('rooms.interaction.rejected', { error: 'stale approval' })
    )
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(mock.getRoomSnapshot).toHaveBeenCalledTimes(1)

    useRoomsStore.setState({ snapshot: initialSnapshot })
    await expect(
      useRoomsStore.getState().respond('room-1', 'builder', {
        kind: 'approval',
        approvalId: 'a1',
        decision: 'approved'
      })
    ).resolves.toBe(false)
    expect(useRoomsStore.getState().responseErrors[approvalKey]).toBe(
      label('rooms.interaction.rejectedDefault')
    )
    expect(mock.getRoomSnapshot).toHaveBeenCalledTimes(2)
  })

  it('treats a null receipt as unavailable, not success, and refreshes', async () => {
    load()
    mock.respondRoom.mockResolvedValueOnce(null)

    await expect(
      useRoomsStore.getState().respond('room-1', 'reviewer', {
        kind: 'question',
        questionId: 'q1',
        answer: 'one.ts'
      })
    ).resolves.toBe(false)

    expect(useRoomsStore.getState().responseErrors[questionKey]).toBe(
      label('rooms.interaction.unavailable')
    )
    expect(useRoomsStore.getState().liveMessage).toBe(label('rooms.interaction.unavailable'))
    expect(useRoomsStore.getState().liveMessage).not.toBe(label('rooms.interaction.submitted'))
    expect(useRoomsStore.getState().responsePending[questionKey]).toBe(false)
    expect(mock.getRoomSnapshot).toHaveBeenCalledWith('room-1')
  })

  it('records thrown errors inline and as a failure live message, then refreshes', async () => {
    load()
    mock.respondRoom.mockRejectedValueOnce(new Error('socket closed'))

    await expect(
      useRoomsStore.getState().respond('room-1', 'builder', {
        kind: 'approval',
        approvalId: 'a1',
        decision: 'approved'
      })
    ).resolves.toBe(false)

    const expected = label('rooms.interaction.error', { error: 'socket closed' })
    expect(useRoomsStore.getState().responseErrors[approvalKey]).toBe(expected)
    expect(useRoomsStore.getState().liveMessage).toBe(expected)
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(mock.getRoomSnapshot).toHaveBeenCalledWith('room-1')
  })

  it('clears a previous error at retry and keeps the prompt lock through refresh', async () => {
    load()
    useRoomsStore.setState({
      responseErrors: { [approvalKey]: label('rooms.interaction.unavailable') }
    })
    const refreshed = deferred<RoomSnapshot | null>()
    mock.respondRoom.mockResolvedValueOnce(receipt('accepted'))
    mock.getRoomSnapshot.mockReturnValueOnce(refreshed.promise)

    const request = useRoomsStore.getState().respond('room-1', 'builder', {
      kind: 'approval',
      approvalId: 'a1',
      decision: 'approved'
    })
    await settle()
    expect(mock.respondRoom).toHaveBeenCalledTimes(1)
    expect(useRoomsStore.getState().responseErrors[approvalKey]).toBeNull()
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(true)

    refreshed.resolve(snapshot('room-1', [QUESTION]))
    await expect(request).resolves.toBe(true)
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(useRoomsStore.getState().snapshot?.events).toEqual([QUESTION])
  })

  it('exposes a snapshot refresh failure without claiming the prompt disappeared', async () => {
    load()
    mock.respondRoom.mockResolvedValueOnce(receipt('accepted'))
    mock.getRoomSnapshot.mockRejectedValueOnce(new Error('offline'))

    await expect(
      useRoomsStore.getState().respond('room-1', 'builder', {
        kind: 'approval',
        approvalId: 'a1',
        decision: 'approved'
      })
    ).resolves.toBe(true)

    expect(useRoomsStore.getState().snapshot).toEqual(initialSnapshot)
    expect(useRoomsStore.getState().snapshotError).toBe(label('rooms.detailError'))
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(useRoomsStore.getState().liveMessage).toBe(label('rooms.interaction.submitted'))
  })

  it('does not refresh a room after selection moves away and cleans pending', async () => {
    load()
    const pending = deferred<Receipt | null>()
    mock.respondRoom.mockReturnValueOnce(pending.promise)
    mock.getRoomSnapshot.mockResolvedValue(snapshot('room-b', []))

    const request = useRoomsStore.getState().respond('room-1', 'builder', {
      kind: 'approval',
      approvalId: 'a1',
      decision: 'approved'
    })
    useRoomsStore.getState().selectRoom('room-b')
    await settle()
    mock.getRoomSnapshot.mockClear()

    pending.resolve(receipt('accepted'))
    await expect(request).resolves.toBe(true)
    expect(mock.getRoomSnapshot).not.toHaveBeenCalledWith('room-1')
    expect(useRoomsStore.getState().responsePending[approvalKey]).toBe(false)
    expect(useRoomsStore.getState().selectedRoomId).toBe('room-b')
  })

  it('ignores a stale response refresh after switching rooms', async () => {
    load()
    const refreshA = deferred<RoomSnapshot | null>()
    mock.respondRoom.mockResolvedValueOnce(receipt('accepted'))
    mock.getRoomSnapshot.mockReturnValueOnce(refreshA.promise)

    const request = useRoomsStore.getState().respond('room-1', 'builder', {
      kind: 'approval',
      approvalId: 'a1',
      decision: 'approved'
    })
    await settle()
    mock.getRoomSnapshot.mockResolvedValueOnce(snapshot('room-b', []))
    useRoomsStore.getState().selectRoom('room-b')
    await settle()
    const roomB = useRoomsStore.getState().snapshot

    refreshA.resolve(snapshot('room-1', []))
    await request
    await settle()
    expect(useRoomsStore.getState().snapshot).toEqual(roomB)
    expect(useRoomsStore.getState().selectedRoomId).toBe('room-b')
  })

  it('refuses to dispatch while the flag is off or the prompt is gone', async () => {
    load()
    useAppStore.setState({ harnessOrchestrator: false })
    await expect(
      useRoomsStore.getState().respond('room-1', 'builder', {
        kind: 'approval',
        approvalId: 'a1',
        decision: 'approved'
      })
    ).resolves.toBe(false)
    expect(mock.respondRoom).not.toHaveBeenCalled()

    useAppStore.setState({ harnessOrchestrator: true })
    await expect(
      useRoomsStore.getState().respond('room-1', 'builder', {
        kind: 'approval',
        approvalId: 'missing',
        decision: 'approved'
      })
    ).resolves.toBe(false)
    await expect(
      useRoomsStore.getState().respond('other-room', 'builder', {
        kind: 'approval',
        approvalId: 'a1',
        decision: 'approved'
      })
    ).resolves.toBe(false)
    expect(mock.respondRoom).not.toHaveBeenCalled()
  })
})
