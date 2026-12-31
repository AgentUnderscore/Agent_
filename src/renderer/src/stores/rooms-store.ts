import { create } from 'zustand'
import { label } from '../../../shared/labels'
import type { CreateRoomInput, PostRoomMessageResult, Room } from '../../../shared/harness/room'
import { useAppStore } from './app-store'
import { loadRoomAdapters, teardownRoomAdapters } from './rooms-adapters'
import { messageOf } from './store-utils'
import type { RoomsState } from './rooms-state'

/** When to use: type the peer-room renderer store state and actions. */
export type { RoomsState } from './rooms-state'

type RoomsSet = (
  partial: Partial<RoomsState> | ((state: RoomsState) => Partial<RoomsState>)
) => void
type RoomsGet = () => RoomsState

let subscribers = 0
let unsubscribe: (() => void) | null = null
let roomsSeq = 0
let roomsInFlight = 0
let roomsTrailing = false
let roomsTimer: ReturnType<typeof setTimeout> | null = null
let snapshotSeq = 0
let snapshotInFlightRoom: string | null = null
let snapshotTrailingRoom: string | null = null
let snapshotPendingRoom: string | null = null
let snapshotTimer: ReturnType<typeof setTimeout> | null = null

function enabled(): boolean {
  return useAppStore.getState().harnessOrchestrator
}

function clearRoomsTimer(): void {
  if (roomsTimer === null) return
  clearTimeout(roomsTimer)
  roomsTimer = null
}

function clearSnapshotTimer(): void {
  if (snapshotTimer === null) return
  clearTimeout(snapshotTimer)
  snapshotTimer = null
}

function withoutDraft(drafts: Record<string, string>, roomId: string): Record<string, string> {
  if (!(roomId in drafts)) return drafts
  const next = { ...drafts }
  delete next[roomId]
  return next
}

function upsertRoom(list: Room[] | null, room: Room): Room[] {
  if (!list) return [room]
  return list.some((item) => item.id === room.id)
    ? list.map((item) => (item.id === room.id ? room : item))
    : [...list, room]
}

/** Drop a snapshot and mark the selected room unavailable without losing its id. */
function markMissing(set: RoomsSet, roomId: string): void {
  snapshotSeq += 1
  snapshotInFlightRoom = null
  clearSnapshotTimer()
  snapshotPendingRoom = null
  snapshotTrailingRoom = null
  set({
    selectedRoomId: roomId,
    snapshot: null,
    snapshotLoading: false,
    snapshotError: null,
    snapshotMissing: true
  })
}

function applyRooms(set: RoomsSet, get: RoomsGet, list: Room[]): void {
  const selected = get().selectedRoomId
  set({
    rooms: list,
    roomsLoaded: true,
    roomsLoading: false,
    roomsError: null
  })
  if (selected === null) return
  if (!list.some((room) => room.id === selected)) {
    markMissing(set, selected)
    return
  }
  if (get().snapshotMissing) {
    set({ snapshotMissing: false, snapshotLoading: true, snapshotError: null })
    void fetchSnapshot(set, get, selected)
  }
}

async function fetchRooms(set: RoomsSet, get: RoomsGet): Promise<void> {
  if (!enabled()) return
  const seq = ++roomsSeq
  roomsInFlight += 1
  set({ roomsLoading: true, roomsError: null })
  try {
    const list = await window.api.listRooms()
    if (seq !== roomsSeq) return
    applyRooms(set, get, list)
  } catch {
    if (seq !== roomsSeq) return
    set({ roomsLoaded: true, roomsLoading: false, roomsError: label('rooms.loadError') })
  } finally {
    roomsInFlight = Math.max(0, roomsInFlight - 1)
    if (seq === roomsSeq && roomsTrailing) {
      roomsTrailing = false
      void fetchRooms(set, get)
    }
  }
}

/** Coalesce change bursts, with one trailing refresh when a fetch is in flight. */
function queueRoomsRefresh(set: RoomsSet, get: RoomsGet): void {
  if (!enabled()) return
  if (roomsInFlight > 0) {
    roomsTrailing = true
    return
  }
  if (roomsTimer !== null) return
  roomsTimer = setTimeout(() => {
    roomsTimer = null
    if (!enabled()) return
    if (roomsInFlight > 0) {
      roomsTrailing = true
      return
    }
    void fetchRooms(set, get)
  }, 0)
}

async function fetchSnapshot(set: RoomsSet, get: RoomsGet, roomId: string): Promise<void> {
  if (!enabled() || get().selectedRoomId !== roomId) return
  const seq = ++snapshotSeq
  snapshotInFlightRoom = roomId
  const hasCurrent = get().snapshot?.room.id === roomId
  set({ snapshotLoading: !hasCurrent, snapshotError: null, snapshotMissing: false })
  try {
    const next = await window.api.getRoomSnapshot(roomId)
    if (seq !== snapshotSeq || get().selectedRoomId !== roomId) return
    set({
      snapshot: next,
      snapshotMissing: next === null,
      snapshotLoading: false,
      snapshotError: null
    })
  } catch {
    if (seq !== snapshotSeq || get().selectedRoomId !== roomId) return
    set({ snapshotLoading: false, snapshotError: label('rooms.detailError') })
  } finally {
    if (seq === snapshotSeq) {
      snapshotInFlightRoom = null
      const trailing = snapshotTrailingRoom
      snapshotTrailingRoom = null
      if (trailing && trailing === get().selectedRoomId) {
        queueSnapshotRefresh(set, get, trailing)
      }
    }
  }
}

/** Coalesce push bursts for one room into one queued snapshot fetch. */
function queueSnapshotRefresh(set: RoomsSet, get: RoomsGet, roomId: string): void {
  if (!enabled() || get().selectedRoomId !== roomId) return
  if (snapshotInFlightRoom === roomId) {
    snapshotTrailingRoom = roomId
    return
  }
  snapshotPendingRoom = roomId
  if (snapshotTimer !== null) return
  snapshotTimer = setTimeout(() => {
    snapshotTimer = null
    const target = snapshotPendingRoom
    snapshotPendingRoom = null
    if (!target || !enabled() || get().selectedRoomId !== target) return
    void fetchSnapshot(set, get, target)
  }, 0)
}

function clearSnapshotState(set: RoomsSet, roomId: string | null): void {
  snapshotSeq += 1
  snapshotInFlightRoom = null
  clearSnapshotTimer()
  snapshotPendingRoom = null
  snapshotTrailingRoom = null
  set({
    selectedRoomId: roomId,
    snapshot: null,
    snapshotLoading: roomId !== null,
    snapshotError: null,
    snapshotMissing: false
  })
}

function startSubscription(set: RoomsSet, get: RoomsGet): void {
  if (!enabled()) return
  subscribers += 1
  if (subscribers > 1) return
  unsubscribe = window.api.onRoomChanged((change) => {
    if (!enabled()) return
    queueRoomsRefresh(set, get)
    if (get().selectedRoomId === change.roomId) {
      queueSnapshotRefresh(set, get, change.roomId)
    }
  })
  void fetchRooms(set, get)
  const selected = get().selectedRoomId
  if (selected) queueSnapshotRefresh(set, get, selected)
}

function stopSubscription(set: RoomsSet, forced = false): void {
  if (!forced) {
    if (subscribers === 0) return
    subscribers -= 1
    if (subscribers > 0) return
  } else {
    subscribers = 0
  }
  unsubscribe?.()
  unsubscribe = null
  clearRoomsTimer()
  clearSnapshotTimer()
  roomsSeq += 1
  roomsInFlight = 0
  roomsTrailing = false
  snapshotSeq += 1
  snapshotInFlightRoom = null
  snapshotTrailingRoom = null
  snapshotPendingRoom = null
  teardownRoomAdapters()
  set({
    liveMessage: null,
    createOpen: false,
    adapters: null,
    adaptersLoading: false,
    adaptersError: null
  })
}

async function refreshRoomIfSelected(set: RoomsSet, get: RoomsGet, roomId: string): Promise<void> {
  if (!enabled() || get().selectedRoomId !== roomId) return
  try {
    await refreshSnapshotAction(set, get)
  } catch {
    // Snapshot errors are recorded by fetchSnapshot; a delivered post is not undone.
  }
}

function uniqueFailureHandles(failures: NonNullable<PostRoomMessageResult['failures']>): string[] {
  return [...new Set(failures.map((failure) => failure.handle))]
}

function failureMessage(
  result: PostRoomMessageResult,
  failures: NonNullable<PostRoomMessageResult['failures']>
): string {
  const handles = uniqueFailureHandles(failures).join(', ')
  const errors = [...new Set(failures.map((failure) => failure.error))].join('; ')
  const accepted = result.taskIds.length > 0 || result.messages.length > 0
  return label(accepted ? 'rooms.composer.partialError' : 'rooms.composer.allFailed', {
    handles,
    error: errors
  })
}

async function refreshRoomsAction(set: RoomsSet, get: RoomsGet): Promise<void> {
  if (!enabled()) return
  clearRoomsTimer()
  roomsTrailing = false
  await fetchRooms(set, get)
}

async function refreshSnapshotAction(set: RoomsSet, get: RoomsGet): Promise<void> {
  const roomId = get().selectedRoomId
  if (!enabled() || !roomId) return
  clearSnapshotTimer()
  snapshotPendingRoom = null
  snapshotTrailingRoom = null
  await fetchSnapshot(set, get, roomId)
}

async function createRoomAction(
  set: RoomsSet,
  get: RoomsGet,
  input: CreateRoomInput
): Promise<Room | null> {
  if (!enabled()) return null
  if (get().createPending) return null
  set({ createPending: true, createError: null })
  try {
    const room = await window.api.createRoom(input)
    set((state) => ({
      createPending: false,
      createError: null,
      roomsLoaded: true,
      rooms: upsertRoom(state.rooms, room),
      liveMessage: label('rooms.created', { name: room.name })
    }))
    get().selectRoom(room.id)
    return room
  } catch (error) {
    set({
      createPending: false,
      createError: label('rooms.create.error', { error: messageOf(error) })
    })
    return null
  }
}

async function postMessageAction(
  set: RoomsSet,
  get: RoomsGet,
  roomId: string,
  text: string
): Promise<boolean> {
  if (!enabled()) return false
  const trimmed = text.trim()
  if (!trimmed || get().postPending[roomId]) return false
  const stored = get().postRetry[roomId]
  const retry =
    stored && stored.text === trimmed && stored.targets.length > 0 ? stored.targets : null
  set((state) => ({
    postPending: { ...state.postPending, [roomId]: true },
    postErrors: { ...state.postErrors, [roomId]: null }
  }))
  try {
    const result = retry?.length
      ? await window.api.postRoomMessage({ roomId, text: trimmed, targets: retry })
      : await window.api.postRoomMessage({ roomId, text: trimmed })
    const failures = result.failures ?? []
    if (failures.length > 0) {
      set((state) => ({
        postErrors: { ...state.postErrors, [roomId]: failureMessage(result, failures) },
        postRetry: {
          ...state.postRetry,
          [roomId]: { text: trimmed, targets: uniqueFailureHandles(failures) }
        }
      }))
      await refreshRoomIfSelected(set, get, roomId)
      set((state) => ({ postPending: { ...state.postPending, [roomId]: false } }))
      return false
    }
    set((state) => {
      const postRetry = { ...state.postRetry }
      delete postRetry[roomId]
      return {
        postErrors: { ...state.postErrors, [roomId]: null },
        postRetry,
        drafts: state.drafts[roomId] === text ? withoutDraft(state.drafts, roomId) : state.drafts,
        liveMessage: label('rooms.composer.sent')
      }
    })
    await refreshRoomIfSelected(set, get, roomId)
    set((state) => ({ postPending: { ...state.postPending, [roomId]: false } }))
    return true
  } catch (error) {
    set((state) => ({
      postPending: { ...state.postPending, [roomId]: false },
      postErrors: {
        ...state.postErrors,
        [roomId]: label('rooms.composer.error', { error: messageOf(error) })
      }
    }))
    return false
  }
}

async function cancelTaskAction(
  set: RoomsSet,
  get: RoomsGet,
  roomId: string,
  taskId: string
): Promise<boolean> {
  if (!enabled()) return false
  if (get().cancelPending[taskId]) return false
  set((state) => ({
    cancelPending: { ...state.cancelPending, [taskId]: true },
    cancelErrors: { ...state.cancelErrors, [taskId]: null }
  }))
  let ok = false
  try {
    const canceled = await window.api.cancelRoomTask({ roomId, taskId })
    ok = true
    set({
      liveMessage:
        canceled.length > 0
          ? label('rooms.task.cancelRequested', { id: taskId })
          : label('rooms.task.alreadyDecided')
    })
  } catch (error) {
    set((state) => ({
      cancelErrors: {
        ...state.cancelErrors,
        [taskId]: label('rooms.task.cancelError', { error: messageOf(error) })
      }
    }))
  }
  try {
    if (enabled() && get().selectedRoomId === roomId) await refreshSnapshotAction(set, get)
  } finally {
    set((state) => ({
      cancelPending: { ...state.cancelPending, [taskId]: false }
    }))
  }
  return ok
}

/** The one renderer store for experimental peer-room list, snapshot and actions. */
export const useRoomsStore = create<RoomsState>()((set, get) => ({
  rooms: null,
  roomsLoading: false,
  roomsLoaded: false,
  roomsError: null,
  selectedRoomId: null,
  snapshot: null,
  snapshotLoading: false,
  snapshotError: null,
  snapshotMissing: false,
  drafts: {},
  createOpen: false,
  createPending: false,
  createError: null,
  adapters: null,
  adaptersLoading: false,
  adaptersError: null,
  postPending: {},
  postErrors: {},
  postRetry: {},
  cancelPending: {},
  cancelErrors: {},
  liveMessage: null,

  start() {
    startSubscription(set, get)
  },

  stop() {
    stopSubscription(set)
  },

  refreshRooms() {
    return refreshRoomsAction(set, get)
  },

  selectRoom(roomId) {
    if (roomId === get().selectedRoomId) return
    clearSnapshotState(set, roomId)
    if (roomId !== null) void fetchSnapshot(set, get, roomId)
  },

  refreshSnapshot() {
    return refreshSnapshotAction(set, get)
  },

  setCreateOpen(open) {
    if (!open && get().createPending) return
    set({ createOpen: open, createError: null })
    if (open) void loadRoomAdapters(set)
  },

  loadAdapters() {
    return loadRoomAdapters(set)
  },

  createRoom(input) {
    return createRoomAction(set, get, input)
  },

  postMessage(roomId, text) {
    return postMessageAction(set, get, roomId, text)
  },

  cancelTask(roomId, taskId) {
    return cancelTaskAction(set, get, roomId, taskId)
  },

  setDraft(roomId, text) {
    set((state) => ({ drafts: { ...state.drafts, [roomId]: text } }))
  }
}))

/** Stop the shared subscription and clear pending timers; used by tests between cases. */
export function stopRoomsStore(): void {
  stopSubscription((partial) => {
    useRoomsStore.setState(
      typeof partial === 'function' ? partial(useRoomsStore.getState()) : partial
    )
  }, true)
  useRoomsStore.setState({ postRetry: {} })
}
