// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../shared/labels'
import { CODE_ROOM_PROFILE, snapshotRoomProfile } from '../../../shared/harness/profiles'
import type {
  CreateRoomInput,
  PostRoomMessageResult,
  Room,
  RoomAdapterInfo,
  RoomChangedEvent,
  RoomParticipantView,
  RoomSnapshot
} from '../../../shared/harness/room'
import type { Task } from '../../../shared/harness/domain'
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
    workspace: { path: `/workspace/${id}`, kind: 'worktree' },
    participants: [],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1,
    ...patch
  }
}

function participant(handle: string): RoomParticipantView {
  return {
    handle,
    name: handle,
    kind: 'runtime',
    adapterId: 'opencode',
    status: 'idle',
    busy: false
  }
}

function snapshot(roomId = 'room-1', patch: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    room: room(roomId),
    participants: [participant('builder')],
    messages: [],
    tasks: [],
    events: [],
    ...patch
  }
}

function task(id = 'task-1', state: Task['status']['state'] = 'canceled'): Task {
  return {
    id,
    contextId: 'room-1',
    parentTaskId: null,
    from: 'user',
    to: 'builder',
    status: { state, updatedAt: 2 },
    artifacts: [],
    createdAt: 1,
    updatedAt: 2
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
  for (let index = 0; index < 6; index += 1) await Promise.resolve()
}

interface FakeApi {
  api: {
    onRoomChanged: ReturnType<typeof vi.fn>
    listRooms: ReturnType<typeof vi.fn>
    getRoomSnapshot: ReturnType<typeof vi.fn>
    createRoom: ReturnType<typeof vi.fn>
    postRoomMessage: ReturnType<typeof vi.fn>
    cancelRoomTask: ReturnType<typeof vi.fn>
    listRoomAdapters: ReturnType<typeof vi.fn>
    respondRoom: ReturnType<typeof vi.fn>
  }
  push: (change: RoomChangedEvent) => void
  unsubscribe: ReturnType<typeof vi.fn>
}

function installApi(): FakeApi {
  let listener: ((change: RoomChangedEvent) => void) | null = null
  const unsubscribe = vi.fn(() => {
    listener = null
  })
  const api = {
    onRoomChanged: vi.fn((next: (change: RoomChangedEvent) => void) => {
      listener = next
      return unsubscribe
    }),
    listRooms: vi.fn(async () => [] as Room[]),
    getRoomSnapshot: vi.fn(async (roomId: string) => snapshot(roomId)),
    createRoom: vi.fn(async (input: CreateRoomInput) => room('created', { name: input.name })),
    postRoomMessage: vi.fn(async (): Promise<PostRoomMessageResult> => ({
      messages: [],
      taskIds: []
    })),
    cancelRoomTask: vi.fn(async () => [] as Task[]),
    listRoomAdapters: vi.fn(async () => [] as RoomAdapterInfo[]),
    respondRoom: vi.fn(async () => null)
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api, push: (change) => listener?.(change), unsubscribe }
}

beforeEach(() => {
  vi.useFakeTimers()
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useAppStore.setState({ harnessOrchestrator: true })
})

afterEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useRoomsStore gate', () => {
  it('makes no API calls and subscribes to nothing while the orchestrator flag is off', async () => {
    const { api } = installApi()
    useAppStore.setState({ harnessOrchestrator: false })

    useRoomsStore.getState().start()
    await useRoomsStore.getState().refreshRooms()
    useRoomsStore.getState().selectRoom('room-1')
    await expect(useRoomsStore.getState().createRoom({ name: 'No flag' })).resolves.toBeNull()
    await expect(useRoomsStore.getState().postMessage('room-1', 'hello')).resolves.toBe(false)
    await expect(useRoomsStore.getState().cancelTask('room-1', 'task-1')).resolves.toBe(false)
    await settle()

    expect(api.onRoomChanged).not.toHaveBeenCalled()
    expect(api.listRooms).not.toHaveBeenCalled()
    expect(api.getRoomSnapshot).not.toHaveBeenCalled()
    expect(api.createRoom).not.toHaveBeenCalled()
    expect(api.postRoomMessage).not.toHaveBeenCalled()
    expect(api.cancelRoomTask).not.toHaveBeenCalled()
    expect(api.listRoomAdapters).not.toHaveBeenCalled()
  })
})

describe('useRoomsStore adapter catalog', () => {
  const opencodeAdapter: RoomAdapterInfo = {
    id: 'opencode',
    capabilities: {
      steer: true,
      queue: true,
      approvals: true,
      questions: true,
      resume: true,
      modelSelection: true,
      reasoningEffort: false,
      fastMode: false,
      modes: [],
      configOptions: {},
      compact: true,
      fork: true,
      diff: true,
      streaming: 'token',
      sandbox: 'host'
    }
  }

  it('loads the adapter catalog on open and distinguishes an empty catalog from null', async () => {
    const { api } = installApi()
    api.listRoomAdapters.mockResolvedValueOnce([opencodeAdapter])

    useRoomsStore.getState().setCreateOpen(true)
    expect(useRoomsStore.getState().adaptersLoading).toBe(true)
    await settle()

    expect(api.listRoomAdapters).toHaveBeenCalledTimes(1)
    expect(useRoomsStore.getState().adapters).toEqual([opencodeAdapter])
    expect(useRoomsStore.getState().adaptersLoading).toBe(false)
    expect(useRoomsStore.getState().adaptersError).toBeNull()

    useRoomsStore.getState().setCreateOpen(false)
    api.listRoomAdapters.mockResolvedValueOnce([])
    useRoomsStore.getState().setCreateOpen(true)
    await settle()
    expect(useRoomsStore.getState().adapters).toEqual([])
    expect(useRoomsStore.getState().adaptersError).toBeNull()
  })

  it('records an adapter catalog failure and retries with the same action', async () => {
    const { api } = installApi()
    api.listRoomAdapters.mockRejectedValueOnce(new Error('offline'))

    await useRoomsStore.getState().loadAdapters()
    expect(useRoomsStore.getState().adapters).toBeNull()
    expect(useRoomsStore.getState().adaptersLoading).toBe(false)
    expect(useRoomsStore.getState().adaptersError).toBe(label('rooms.create.adaptersError'))

    api.listRoomAdapters.mockResolvedValueOnce([opencodeAdapter])
    await useRoomsStore.getState().loadAdapters()
    expect(api.listRoomAdapters).toHaveBeenCalledTimes(2)
    expect(useRoomsStore.getState().adapters).toEqual([opencodeAdapter])
    expect(useRoomsStore.getState().adaptersError).toBeNull()
  })

  it('deduplicates in-flight catalog requests', async () => {
    const { api } = installApi()
    const pending = deferred<RoomAdapterInfo[]>()
    api.listRoomAdapters.mockReturnValueOnce(pending.promise)

    const first = useRoomsStore.getState().loadAdapters()
    const second = useRoomsStore.getState().loadAdapters()
    useRoomsStore.getState().setCreateOpen(true)
    expect(api.listRoomAdapters).toHaveBeenCalledTimes(1)
    expect(useRoomsStore.getState().adaptersLoading).toBe(true)

    pending.resolve([opencodeAdapter])
    await Promise.all([first, second])
    expect(useRoomsStore.getState().adapters).toEqual([opencodeAdapter])
    expect(useRoomsStore.getState().adaptersLoading).toBe(false)
  })

  it('refuses catalog IPC while the experimental flag is off', async () => {
    const { api } = installApi()
    useAppStore.setState({ harnessOrchestrator: false })

    await useRoomsStore.getState().loadAdapters()
    useRoomsStore.getState().setCreateOpen(true)
    await settle()

    expect(api.listRoomAdapters).not.toHaveBeenCalled()
    expect(useRoomsStore.getState().adapters).toBeNull()
    expect(useRoomsStore.getState().adaptersLoading).toBe(false)
  })

  it('drops a late catalog response after teardown', async () => {
    const { api } = installApi()
    const pending = deferred<RoomAdapterInfo[]>()
    api.listRoomAdapters.mockReturnValueOnce(pending.promise)

    const request = useRoomsStore.getState().loadAdapters()
    stopRoomsStore()
    pending.resolve([opencodeAdapter])
    await request

    expect(useRoomsStore.getState().adapters).toBeNull()
    expect(useRoomsStore.getState().adaptersLoading).toBe(false)
    expect(useRoomsStore.getState().adaptersError).toBeNull()
  })

  it('clears catalog state and ignores a late response when the flag turns off', async () => {
    const { api } = installApi()
    const pending = deferred<RoomAdapterInfo[]>()
    api.listRoomAdapters.mockReturnValueOnce(pending.promise)

    const request = useRoomsStore.getState().loadAdapters()
    useAppStore.setState({ harnessOrchestrator: false })
    expect(useRoomsStore.getState().adapters).toBeNull()
    expect(useRoomsStore.getState().adaptersLoading).toBe(false)

    pending.resolve([opencodeAdapter])
    await request
    expect(useRoomsStore.getState().adapters).toBeNull()
    expect(useRoomsStore.getState().adaptersLoading).toBe(false)
  })
})

describe('useRoomsStore loading', () => {
  it('loads the room list on start and the selected snapshot on select', async () => {
    const { api } = installApi()
    const list = [room('a'), room('b')]
    api.listRooms.mockResolvedValue(list)

    useRoomsStore.getState().start()
    expect(useRoomsStore.getState().roomsLoading).toBe(true)
    expect(useRoomsStore.getState().roomsLoaded).toBe(false)
    await settle()

    expect(api.onRoomChanged).toHaveBeenCalledTimes(1)
    expect(api.listRooms).toHaveBeenCalledTimes(1)
    expect(useRoomsStore.getState().rooms).toEqual(list)
    expect(useRoomsStore.getState().roomsLoading).toBe(false)
    expect(useRoomsStore.getState().roomsLoaded).toBe(true)

    useRoomsStore.getState().selectRoom('a')
    expect(useRoomsStore.getState().selectedRoomId).toBe('a')
    expect(useRoomsStore.getState().snapshotLoading).toBe(true)
    await settle()

    expect(api.getRoomSnapshot).toHaveBeenCalledWith('a')
    expect(useRoomsStore.getState().snapshot).toEqual(snapshot('a'))
    expect(useRoomsStore.getState().snapshotLoading).toBe(false)
    expect(useRoomsStore.getState().snapshotMissing).toBe(false)

    useRoomsStore.getState().selectRoom('a')
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(1)
    useRoomsStore.getState().selectRoom(null)
    expect(useRoomsStore.getState().selectedRoomId).toBeNull()
    expect(useRoomsStore.getState().snapshot).toBeNull()
    expect(useRoomsStore.getState().snapshotLoading).toBe(false)
  })

  it('clears the previous snapshot immediately when selection changes', async () => {
    const { api } = installApi()
    api.getRoomSnapshot.mockResolvedValue(snapshot('b'))
    useRoomsStore.setState({ selectedRoomId: 'a', snapshot: snapshot('a') })

    useRoomsStore.getState().selectRoom('b')

    expect(useRoomsStore.getState().selectedRoomId).toBe('b')
    expect(useRoomsStore.getState().snapshot).toBeNull()
    expect(useRoomsStore.getState().snapshotLoading).toBe(true)
    expect(useRoomsStore.getState().snapshotError).toBeNull()
    expect(useRoomsStore.getState().snapshotMissing).toBe(false)

    await settle()
    expect(useRoomsStore.getState().snapshot).toEqual(snapshot('b'))
  })

  it('keeps loaded rooms and records an error when the list refresh fails, then retries', async () => {
    const { api } = installApi()
    const loaded = [room('a')]
    api.listRooms.mockResolvedValueOnce(loaded)

    await useRoomsStore.getState().refreshRooms()
    expect(useRoomsStore.getState().rooms).toEqual(loaded)

    api.listRooms.mockRejectedValueOnce(new Error('offline'))
    await useRoomsStore.getState().refreshRooms()

    expect(useRoomsStore.getState().rooms).toEqual(loaded)
    expect(useRoomsStore.getState().roomsLoading).toBe(false)
    expect(useRoomsStore.getState().roomsLoaded).toBe(true)
    expect(useRoomsStore.getState().roomsError).toBe(label('rooms.loadError'))

    api.listRooms.mockResolvedValueOnce([room('b')])
    await useRoomsStore.getState().refreshRooms()

    expect(useRoomsStore.getState().roomsError).toBeNull()
    expect(useRoomsStore.getState().rooms).toEqual([room('b')])
  })

  it('records a snapshot failure, keeps a loaded snapshot, and retries', async () => {
    const { api } = installApi()
    api.getRoomSnapshot.mockResolvedValueOnce(snapshot('a'))

    useRoomsStore.getState().selectRoom('a')
    await settle()
    const loaded = snapshot('a')
    expect(useRoomsStore.getState().snapshot).toEqual(loaded)

    api.getRoomSnapshot.mockRejectedValueOnce(new Error('offline'))
    await useRoomsStore.getState().refreshSnapshot()

    expect(useRoomsStore.getState().snapshot).toEqual(loaded)
    expect(useRoomsStore.getState().snapshotError).toBe(label('rooms.detailError'))
    expect(useRoomsStore.getState().snapshotLoading).toBe(false)

    const reloaded = snapshot('a', { room: room('a', { updatedAt: 2 }) })
    api.getRoomSnapshot.mockResolvedValueOnce(reloaded)
    await useRoomsStore.getState().refreshSnapshot()

    expect(useRoomsStore.getState().snapshot).toEqual(reloaded)
    expect(useRoomsStore.getState().snapshotError).toBeNull()
  })

  it('marks the selected room missing when its snapshot returns null', async () => {
    const { api } = installApi()
    api.getRoomSnapshot.mockResolvedValueOnce(null)

    useRoomsStore.getState().selectRoom('a')
    await settle()

    expect(useRoomsStore.getState().selectedRoomId).toBe('a')
    expect(useRoomsStore.getState().snapshot).toBeNull()
    expect(useRoomsStore.getState().snapshotMissing).toBe(true)
    expect(useRoomsStore.getState().snapshotLoading).toBe(false)
  })

  it('retains an unavailable selected id when the room disappears elsewhere, and recovers when it returns', async () => {
    const { api } = installApi()
    const a = room('a')
    const b = room('b')
    api.listRooms.mockResolvedValueOnce([a, b])
    await useRoomsStore.getState().refreshRooms()

    api.getRoomSnapshot.mockResolvedValueOnce(snapshot('a'))
    useRoomsStore.getState().selectRoom('a')
    await settle()

    api.listRooms.mockResolvedValueOnce([b])
    await useRoomsStore.getState().refreshRooms()

    expect(useRoomsStore.getState().selectedRoomId).toBe('a')
    expect(useRoomsStore.getState().snapshot).toBeNull()
    expect(useRoomsStore.getState().snapshotMissing).toBe(true)
    expect(useRoomsStore.getState().rooms).toEqual([b])

    api.listRooms.mockResolvedValueOnce([a, b])
    const recovery = deferred<RoomSnapshot | null>()
    api.getRoomSnapshot.mockReturnValueOnce(recovery.promise)
    await useRoomsStore.getState().refreshRooms()

    expect(useRoomsStore.getState().snapshotMissing).toBe(false)
    expect(useRoomsStore.getState().snapshotLoading).toBe(true)
    recovery.resolve(snapshot('a'))
    await settle()
    expect(useRoomsStore.getState().snapshot).toEqual(snapshot('a'))
    expect(useRoomsStore.getState().snapshotLoading).toBe(false)
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)
  })
})

describe('useRoomsStore stale guards', () => {
  it('ignores an older list response after a newer refresh starts', async () => {
    const { api } = installApi()
    const first = deferred<Room[]>()
    const second = deferred<Room[]>()
    api.listRooms.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    const older = useRoomsStore.getState().refreshRooms()
    const newer = useRoomsStore.getState().refreshRooms()
    expect(api.listRooms).toHaveBeenCalledTimes(2)

    second.resolve([room('new')])
    await newer
    expect(useRoomsStore.getState().rooms).toEqual([room('new')])
    expect(useRoomsStore.getState().roomsLoading).toBe(false)

    first.resolve([room('old')])
    await older
    expect(useRoomsStore.getState().rooms).toEqual([room('new')])
    expect(useRoomsStore.getState().roomsLoading).toBe(false)
  })

  it('ignores a stale snapshot response after selection moves to another room', async () => {
    const { api } = installApi()
    const first = deferred<RoomSnapshot | null>()
    const second = deferred<RoomSnapshot | null>()
    api.getRoomSnapshot.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    useRoomsStore.getState().selectRoom('a')
    useRoomsStore.getState().selectRoom('b')

    second.resolve(snapshot('b'))
    await settle()
    expect(useRoomsStore.getState().snapshot).toEqual(snapshot('b'))

    first.resolve(snapshot('a'))
    await settle()
    expect(useRoomsStore.getState().snapshot).toEqual(snapshot('b'))
    expect(useRoomsStore.getState().selectedRoomId).toBe('b')
    expect(useRoomsStore.getState().snapshotLoading).toBe(false)
  })
})

describe('useRoomsStore push refreshes', () => {
  it('coalesces a burst of room-changed pushes into one list refresh', async () => {
    const { api, push } = installApi()
    api.listRooms.mockResolvedValue([room('a')])
    useRoomsStore.getState().start()
    await settle()
    api.listRooms.mockClear()
    api.getRoomSnapshot.mockClear()

    push({ roomId: 'a' })
    push({ roomId: 'a' })
    expect(api.listRooms).not.toHaveBeenCalled()
    expect(api.getRoomSnapshot).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(api.listRooms).toHaveBeenCalledTimes(1)
    expect(api.getRoomSnapshot).not.toHaveBeenCalled()
  })

  it('refreshes the selected snapshot once for a coalesced push burst', async () => {
    const { api, push } = installApi()
    api.listRooms.mockResolvedValue([room('a')])
    useRoomsStore.getState().start()
    await settle()
    useRoomsStore.getState().selectRoom('a')
    await settle()
    api.listRooms.mockClear()
    api.getRoomSnapshot.mockClear()

    push({ roomId: 'a' })
    push({ roomId: 'a' })
    await vi.advanceTimersByTimeAsync(1)
    await settle()

    expect(api.listRooms).toHaveBeenCalledTimes(1)
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(1)
    expect(api.getRoomSnapshot).toHaveBeenCalledWith('a')
  })

  it('schedules one trailing list refresh when a push arrives during an in-flight fetch', async () => {
    const { api, push } = installApi()
    api.listRooms.mockResolvedValueOnce([room('a')])
    useRoomsStore.getState().start()
    await settle()

    const pending = deferred<Room[]>()
    api.listRooms.mockReturnValueOnce(pending.promise).mockResolvedValueOnce([room('b')])
    const inFlight = useRoomsStore.getState().refreshRooms()
    push({ roomId: 'a' })
    expect(api.listRooms).toHaveBeenCalledTimes(2)

    pending.resolve([room('a')])
    await inFlight
    await settle()

    expect(api.listRooms).toHaveBeenCalledTimes(3)
    expect(useRoomsStore.getState().rooms).toEqual([room('b')])
  })

  it('schedules one trailing snapshot refresh when a push arrives during an in-flight snapshot fetch', async () => {
    const { api, push } = installApi()
    api.listRooms.mockResolvedValue([room('a')])
    useRoomsStore.getState().start()
    await settle()
    useRoomsStore.getState().selectRoom('a')
    await settle()
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(1)

    const pending = deferred<RoomSnapshot | null>()
    api.getRoomSnapshot
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(snapshot('a', { room: room('a', { updatedAt: 3 }) }))
    const inFlight = useRoomsStore.getState().refreshSnapshot()
    push({ roomId: 'a' })
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)

    pending.resolve(snapshot('a', { room: room('a', { updatedAt: 2 }) }))
    await inFlight
    await vi.advanceTimersByTimeAsync(1)
    await settle()

    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(3)
    expect(useRoomsStore.getState().snapshot?.room.updatedAt).toBe(3)
  })
})

describe('useRoomsStore subscription lifecycle', () => {
  it('ref-counts mounts so only the last stop unsubscribes', async () => {
    const { api, push, unsubscribe } = installApi()
    api.listRooms.mockResolvedValue([])

    useRoomsStore.getState().start()
    useRoomsStore.getState().start()
    await settle()
    expect(api.onRoomChanged).toHaveBeenCalledTimes(1)
    expect(api.listRooms).toHaveBeenCalledTimes(1)

    useRoomsStore.getState().stop()
    expect(unsubscribe).not.toHaveBeenCalled()
    useRoomsStore.setState({ createOpen: true, liveMessage: 'retained' })
    push({ roomId: 'x' })
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(api.listRooms).toHaveBeenCalledTimes(2)

    useRoomsStore.getState().stop()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    expect(useRoomsStore.getState().createOpen).toBe(false)
    expect(useRoomsStore.getState().liveMessage).toBeNull()

    api.listRooms.mockClear()
    push({ roomId: 'x' })
    await vi.advanceTimersByTimeAsync(1)
    await settle()
    expect(api.listRooms).not.toHaveBeenCalled()
  })

  it('cancels a queued refresh when the last view stops', async () => {
    const { api, push } = installApi()
    api.listRooms.mockResolvedValueOnce([room('a')])
    useRoomsStore.getState().start()
    await settle()
    api.listRooms.mockClear()

    push({ roomId: 'a' })
    useRoomsStore.getState().stop()
    await vi.advanceTimersByTimeAsync(1)
    await settle()

    expect(api.listRooms).not.toHaveBeenCalled()
  })

  it('ignores an in-flight list response that resolves after stop', async () => {
    const { api } = installApi()
    api.listRooms.mockResolvedValueOnce([room('a')])
    useRoomsStore.getState().start()
    await settle()

    const pending = deferred<Room[]>()
    api.listRooms.mockReturnValueOnce(pending.promise)
    const inFlight = useRoomsStore.getState().refreshRooms()
    useRoomsStore.getState().stop()

    pending.resolve([room('late')])
    await inFlight
    await settle()

    expect(useRoomsStore.getState().rooms).toEqual([room('a')])
    expect(api.listRooms).toHaveBeenCalledTimes(2)
  })

  it('resubscribes and reloads on a StrictMode-style unmount and remount', async () => {
    const { api } = installApi()
    api.listRooms.mockResolvedValue([room('a')])

    useRoomsStore.getState().start()
    await settle()
    useRoomsStore.getState().stop()
    useRoomsStore.getState().start()
    await settle()

    expect(api.onRoomChanged).toHaveBeenCalledTimes(2)
    expect(api.listRooms).toHaveBeenCalledTimes(2)
    expect(useRoomsStore.getState().rooms).toEqual([room('a')])
  })
})

describe('useRoomsStore creation', () => {
  it('creates a room once, selects it and does not retry create when the snapshot fetch fails', async () => {
    const { api } = installApi()
    const created = room('created', { name: 'Design room' })
    api.createRoom.mockResolvedValue(created)
    api.getRoomSnapshot.mockRejectedValue(new Error('snapshot down'))
    const input: CreateRoomInput = {
      name: 'Design room',
      profileId: 'code',
      participants: []
    }

    const result = await useRoomsStore.getState().createRoom(input)
    await settle()

    expect(result).toEqual(created)
    expect(api.createRoom).toHaveBeenCalledTimes(1)
    expect(api.createRoom).toHaveBeenCalledWith(input)
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(1)
    expect(api.getRoomSnapshot).toHaveBeenCalledWith('created')
    expect(useRoomsStore.getState().rooms).toEqual([created])
    expect(useRoomsStore.getState().roomsLoaded).toBe(true)
    expect(useRoomsStore.getState().selectedRoomId).toBe('created')
    expect(useRoomsStore.getState().snapshotError).toBe(label('rooms.detailError'))
    expect(useRoomsStore.getState().createError).toBeNull()
    expect(useRoomsStore.getState().createPending).toBe(false)
    expect(useRoomsStore.getState().liveMessage).toBe(
      label('rooms.created', { name: 'Design room' })
    )
  })

  it('blocks a duplicate create while one is pending and refuses to close the dialog', async () => {
    const { api } = installApi()
    const pending = deferred<Room>()
    api.createRoom.mockReturnValueOnce(pending.promise)
    const input: CreateRoomInput = { name: 'One', profileId: 'code' }

    const first = useRoomsStore.getState().createRoom(input)
    expect(useRoomsStore.getState().createPending).toBe(true)
    await expect(useRoomsStore.getState().createRoom(input)).resolves.toBeNull()
    expect(api.createRoom).toHaveBeenCalledTimes(1)

    useRoomsStore.getState().setCreateOpen(true)
    useRoomsStore.getState().setCreateOpen(false)
    expect(useRoomsStore.getState().createOpen).toBe(true)

    pending.resolve(room('one', { name: 'One' }))
    await first
    expect(useRoomsStore.getState().createPending).toBe(false)
    useRoomsStore.getState().setCreateOpen(false)
    expect(useRoomsStore.getState().createOpen).toBe(false)
  })

  it('records a create failure, keeps rooms untouched and clears the error on reopen', async () => {
    const { api } = installApi()
    api.createRoom.mockRejectedValueOnce(new Error('disk full'))

    const result = await useRoomsStore.getState().createRoom({
      name: 'Broken',
      profileId: 'code'
    })

    expect(result).toBeNull()
    expect(useRoomsStore.getState().createPending).toBe(false)
    expect(useRoomsStore.getState().createError).toBe(
      label('rooms.create.error', { error: 'disk full' })
    )
    expect(useRoomsStore.getState().rooms).toBeNull()
    expect(useRoomsStore.getState().selectedRoomId).toBeNull()

    useRoomsStore.getState().setCreateOpen(true)
    expect(useRoomsStore.getState().createError).toBeNull()
  })
})

describe('useRoomsStore posting', () => {
  it('trims a posted message, clears only the matching draft and announces success', async () => {
    const { api } = installApi()
    useRoomsStore.setState({ drafts: { a: ' hello ', b: 'keep' } })

    await expect(useRoomsStore.getState().postMessage('a', ' hello ')).resolves.toBe(true)

    expect(api.postRoomMessage).toHaveBeenCalledWith({ roomId: 'a', text: 'hello' })
    expect(useRoomsStore.getState().drafts).toEqual({ b: 'keep' })
    expect(useRoomsStore.getState().postPending.a).toBe(false)
    expect(useRoomsStore.getState().postErrors.a).toBeNull()
    expect(useRoomsStore.getState().liveMessage).toBe(label('rooms.composer.sent'))
  })

  it('keeps the draft and records the error when posting fails', async () => {
    const { api } = installApi()
    api.postRoomMessage.mockRejectedValueOnce(new Error('offline'))
    useRoomsStore.setState({ drafts: { a: 'keep me' } })

    await expect(useRoomsStore.getState().postMessage('a', 'keep me')).resolves.toBe(false)

    expect(useRoomsStore.getState().drafts).toEqual({ a: 'keep me' })
    expect(useRoomsStore.getState().postErrors.a).toBe(
      label('rooms.composer.error', { error: 'offline' })
    )
    expect(useRoomsStore.getState().postPending.a).toBe(false)
  })

  it('ignores empty and duplicate in-flight posts and keeps a draft edited while pending', async () => {
    const { api } = installApi()
    await expect(useRoomsStore.getState().postMessage('a', '   ')).resolves.toBe(false)
    expect(api.postRoomMessage).not.toHaveBeenCalled()

    const pending = deferred<PostRoomMessageResult>()
    api.postRoomMessage.mockReturnValueOnce(pending.promise)
    useRoomsStore.setState({ drafts: { a: 'first' } })

    const first = useRoomsStore.getState().postMessage('a', 'first')
    expect(useRoomsStore.getState().postPending.a).toBe(true)
    await expect(useRoomsStore.getState().postMessage('a', 'second')).resolves.toBe(false)
    expect(api.postRoomMessage).toHaveBeenCalledTimes(1)

    useRoomsStore.getState().setDraft('a', 'edited')
    pending.resolve({ messages: [], taskIds: [] })
    await expect(first).resolves.toBe(true)

    expect(useRoomsStore.getState().postPending.a).toBe(false)
    expect(useRoomsStore.getState().drafts).toEqual({ a: 'edited' })
  })

  it('records allFailed when every target fails and no work is accepted', async () => {
    const { api } = installApi()
    api.postRoomMessage.mockResolvedValueOnce({
      messages: [],
      taskIds: [],
      failures: [
        { handle: 'builder', error: 'timeout' },
        { handle: 'builder', error: 'timeout' },
        { handle: 'reviewer', error: 'refused' }
      ]
    })
    useRoomsStore.setState({ drafts: { a: 'hello' } })

    await expect(useRoomsStore.getState().postMessage('a', 'hello')).resolves.toBe(false)

    expect(useRoomsStore.getState().postErrors.a).toBe(
      label('rooms.composer.allFailed', {
        handles: 'builder, reviewer',
        error: 'timeout; refused'
      })
    )
    expect(useRoomsStore.getState().drafts).toEqual({ a: 'hello' })
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder', 'reviewer']
    })
  })

  it('keeps the draft, records partial failure details and retries only failed handles', async () => {
    const { api } = installApi()
    api.postRoomMessage
      .mockResolvedValueOnce({
        messages: [],
        taskIds: ['task-1'],
        failures: [
          { handle: 'builder', error: 'timeout' },
          { handle: 'builder', error: 'timeout' },
          { handle: 'reviewer', error: 'refused' }
        ]
      })
      .mockResolvedValueOnce({ messages: [], taskIds: [] })
    useRoomsStore.setState({
      selectedRoomId: 'a',
      snapshot: snapshot('a'),
      drafts: { a: 'hello', b: 'keep' }
    })

    await expect(useRoomsStore.getState().postMessage('a', 'hello')).resolves.toBe(false)

    expect(api.postRoomMessage).toHaveBeenCalledWith({ roomId: 'a', text: 'hello' })
    expect(useRoomsStore.getState().drafts).toEqual({ a: 'hello', b: 'keep' })
    expect(useRoomsStore.getState().postErrors.a).toBe(
      label('rooms.composer.partialError', {
        handles: 'builder, reviewer',
        error: 'timeout; refused'
      })
    )
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder', 'reviewer']
    })
    expect(useRoomsStore.getState().postPending.a).toBe(false)
    expect(useRoomsStore.getState().liveMessage).not.toBe(label('rooms.composer.sent'))
    expect(api.getRoomSnapshot).toHaveBeenCalledWith('a')

    await expect(useRoomsStore.getState().postMessage('a', 'hello')).resolves.toBe(true)

    expect(api.postRoomMessage).toHaveBeenLastCalledWith({
      roomId: 'a',
      text: 'hello',
      targets: ['builder', 'reviewer']
    })
    expect(useRoomsStore.getState().postRetry).toEqual({})
    expect(useRoomsStore.getState().postErrors.a).toBeNull()
    expect(useRoomsStore.getState().drafts).toEqual({ b: 'keep' })
    expect(useRoomsStore.getState().liveMessage).toBe(label('rooms.composer.sent'))
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)
  })

  it('sends normally and clears retry state when the draft text changes', async () => {
    const { api } = installApi()
    api.postRoomMessage.mockResolvedValueOnce({ messages: [], taskIds: [] })
    useRoomsStore.setState({
      drafts: { a: 'changed' },
      postRetry: { a: { text: 'old', targets: ['builder'] } },
      postErrors: { a: 'old error' }
    })

    await expect(useRoomsStore.getState().postMessage('a', 'changed')).resolves.toBe(true)

    expect(api.postRoomMessage).toHaveBeenCalledWith({ roomId: 'a', text: 'changed' })
    expect(useRoomsStore.getState().postRetry).toEqual({})
    expect(useRoomsStore.getState().postErrors.a).toBeNull()
    expect(useRoomsStore.getState().drafts).toEqual({})
  })

  it('preserves retry targets across stop, remount and selection clearing until retried', async () => {
    const { api } = installApi()
    api.listRooms.mockResolvedValue([room('a')])
    api.getRoomSnapshot.mockResolvedValue(snapshot('a'))
    api.postRoomMessage
      .mockResolvedValueOnce({
        messages: [],
        taskIds: [],
        failures: [{ handle: 'builder', error: 'timeout' }]
      })
      .mockResolvedValueOnce({ messages: [], taskIds: [] })
    useRoomsStore.setState({
      drafts: { a: 'hello' },
      selectedRoomId: 'a',
      snapshot: snapshot('a')
    })

    await expect(useRoomsStore.getState().postMessage('a', 'hello')).resolves.toBe(false)
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })

    useRoomsStore.getState().stop()
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })

    useRoomsStore.getState().start()
    await settle()
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })

    useRoomsStore.getState().selectRoom(null)
    expect(useRoomsStore.getState().selectedRoomId).toBeNull()
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })

    await expect(useRoomsStore.getState().postMessage('a', 'hello')).resolves.toBe(true)
    expect(api.postRoomMessage).toHaveBeenLastCalledWith({
      roomId: 'a',
      text: 'hello',
      targets: ['builder']
    })
    expect(useRoomsStore.getState().postRetry).toEqual({})
  })

  it('keeps retry state for whitespace-only draft edits', () => {
    useRoomsStore.setState({
      drafts: { a: 'hello' },
      postRetry: { a: { text: 'hello', targets: ['builder'] } }
    })

    useRoomsStore.getState().setDraft('a', '  hello  ')

    expect(useRoomsStore.getState().drafts.a).toBe('  hello  ')
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })
  })

  it('keeps retry state when the draft text changes so an edit and undo can still retry', () => {
    useRoomsStore.setState({
      drafts: { a: 'hello' },
      postRetry: { a: { text: 'hello', targets: ['builder'] } }
    })

    useRoomsStore.getState().setDraft('a', 'hello there')

    expect(useRoomsStore.getState().drafts.a).toBe('hello there')
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })
  })

  it('retries failed targets after editing and undoing back to the original draft text', async () => {
    const { api } = installApi()
    api.postRoomMessage
      .mockResolvedValueOnce({
        messages: [],
        taskIds: [],
        failures: [{ handle: 'builder', error: 'timeout' }]
      })
      .mockResolvedValueOnce({ messages: [], taskIds: [] })
    useRoomsStore.setState({ drafts: { a: 'hello' } })

    await expect(useRoomsStore.getState().postMessage('a', 'hello')).resolves.toBe(false)
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })

    useRoomsStore.getState().setDraft('a', 'hello changed')
    expect(useRoomsStore.getState().postRetry.a).toEqual({
      text: 'hello',
      targets: ['builder']
    })
    useRoomsStore.getState().setDraft('a', 'hello')
    expect(useRoomsStore.getState().drafts.a).toBe('hello')

    await expect(useRoomsStore.getState().postMessage('a', 'hello')).resolves.toBe(true)

    expect(api.postRoomMessage.mock.calls.map((call) => call[0])).toEqual([
      { roomId: 'a', text: 'hello' },
      { roomId: 'a', text: 'hello', targets: ['builder'] }
    ])
    expect(useRoomsStore.getState().postRetry).toEqual({})
    expect(useRoomsStore.getState().drafts).toEqual({})
  })

  it('clears retry targets through the test stop hook', () => {
    useRoomsStore.setState({
      postRetry: { a: { text: 'hello', targets: ['builder'] } }
    })

    stopRoomsStore()

    expect(useRoomsStore.getState().postRetry).toEqual({})
  })
})

describe('useRoomsStore task cancellation', () => {
  it('cancels one task with per-task pending, announces it and refreshes the selected snapshot', async () => {
    const { api } = installApi()
    const pending = deferred<Task[]>()
    api.cancelRoomTask.mockReturnValueOnce(pending.promise)
    useRoomsStore.setState({ selectedRoomId: 'a', snapshot: snapshot('a') })

    const request = useRoomsStore.getState().cancelTask('a', 'task-1')
    expect(useRoomsStore.getState().cancelPending['task-1']).toBe(true)
    expect(useRoomsStore.getState().cancelPending['task-2']).toBeUndefined()
    await expect(useRoomsStore.getState().cancelTask('a', 'task-1')).resolves.toBe(false)
    expect(api.cancelRoomTask).toHaveBeenCalledTimes(1)
    expect(api.cancelRoomTask).toHaveBeenCalledWith({ roomId: 'a', taskId: 'task-1' })

    pending.resolve([task('task-1')])
    await expect(request).resolves.toBe(true)

    expect(useRoomsStore.getState().cancelPending['task-1']).toBe(false)
    expect(useRoomsStore.getState().liveMessage).toBe(
      label('rooms.task.cancelRequested', { id: 'task-1' })
    )
    expect(api.getRoomSnapshot).toHaveBeenCalledWith('a')
  })

  it('announces an already-decided task when cancel returns no tasks', async () => {
    const { api } = installApi()
    api.cancelRoomTask.mockResolvedValueOnce([])
    useRoomsStore.setState({ selectedRoomId: 'a', snapshot: snapshot('a') })

    await expect(useRoomsStore.getState().cancelTask('a', 'task-1')).resolves.toBe(true)

    expect(useRoomsStore.getState().liveMessage).toBe(label('rooms.task.alreadyDecided'))
    expect(useRoomsStore.getState().liveMessage).not.toBe(
      label('rooms.task.cancelRequested', { id: 'task-1' })
    )
    expect(useRoomsStore.getState().cancelPending['task-1']).toBe(false)
    expect(api.getRoomSnapshot).toHaveBeenCalledWith('a')
  })

  it('records a cancel failure without retrying the ambiguous call and still refreshes', async () => {
    const { api } = installApi()
    api.cancelRoomTask.mockRejectedValueOnce(new Error('timeout'))
    useRoomsStore.setState({ selectedRoomId: 'a', snapshot: snapshot('a') })

    await expect(useRoomsStore.getState().cancelTask('a', 'task-1')).resolves.toBe(false)

    expect(api.cancelRoomTask).toHaveBeenCalledTimes(1)
    expect(useRoomsStore.getState().cancelErrors['task-1']).toBe(
      label('rooms.task.cancelError', { error: 'timeout' })
    )
    expect(useRoomsStore.getState().cancelPending['task-1']).toBe(false)
    expect(api.getRoomSnapshot).toHaveBeenCalledWith('a')
  })
})
