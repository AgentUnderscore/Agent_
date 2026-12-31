import type {
  CreateRoomInput,
  Room,
  RoomAdapterInfo,
  RoomSnapshot
} from '../../../shared/harness/room'
import type { RuntimeResponse } from '../../../shared/harness/runtime'

/** The renderer store contract for experimental peer rooms. */
export interface RoomsState {
  /** All rooms, or null before the first successful list load. */
  rooms: Room[] | null
  /** True while a room list request is in flight. */
  roomsLoading: boolean
  /** True once the list has settled at least once. */
  roomsLoaded: boolean
  /** Last list load or refresh failure; loaded rooms stay visible. */
  roomsError: string | null
  /** The selected room id, retained across view switches. */
  selectedRoomId: string | null
  /** The selected snapshot, cleared immediately when selection changes. */
  snapshot: RoomSnapshot | null
  /** True while the selected snapshot has no loaded copy yet. */
  snapshotLoading: boolean
  /** Last snapshot failure; a previously loaded snapshot stays visible. */
  snapshotError: string | null
  /** True when the selected room is gone or the snapshot came back null. */
  snapshotMissing: boolean
  /** Per-room composer drafts, preserved across selection and view switches. */
  drafts: Record<string, string>
  /** Shared create dialog visibility, opened from the sidebar action. */
  createOpen: boolean
  /** True while createRoom is in flight. */
  createPending: boolean
  /** Last creation failure shown inside the create dialog. */
  createError: string | null
  /** Registered runtime adapters, or null before the first successful catalog load. */
  adapters: RoomAdapterInfo[] | null
  /** True while a catalog request is in flight. */
  adaptersLoading: boolean
  /** Last catalog load failure, or null. */
  adaptersError: string | null
  /** Per-room pending state for posting a message. */
  postPending: Record<string, boolean>
  /** Per-room post failure message. */
  postErrors: Record<string, string | null>
  /** Failed targets awaiting a targeted retry, keyed by room id and trimmed text. */
  postRetry: Record<string, { text: string; targets: string[] }>
  /** Per-task pending state for cancelling a task. */
  cancelPending: Record<string, boolean>
  /** Per-task cancellation failure message. */
  cancelErrors: Record<string, string | null>
  /** Per-prompt pending state while a response is in flight. */
  responsePending: Record<string, boolean>
  /** Per-prompt response failure message. */
  responseErrors: Record<string, string | null>
  /** Last outcome for the page's polite live region. */
  liveMessage: string | null
  /** Bumps on each announcement so repeated identical text re-announces. */
  liveRevision: number
  /** Subscribe to room changes and load the room list. */
  start(): void
  /** Unsubscribe when the last mounted room view leaves. */
  stop(): void
  /** Fetch the room list immediately. */
  refreshRooms(): Promise<void>
  /** Select a room, clearing the old snapshot and loading the new one. */
  selectRoom(roomId: string | null): void
  /** Re-fetch the selected room snapshot. */
  refreshSnapshot(): Promise<void>
  /** Open or close the shared create-room dialog. */
  setCreateOpen(open: boolean): void
  /** Fetch the adapter catalog unless a request is already in flight. */
  loadAdapters(): Promise<void>
  /** Create one room; returns it on success or null on failure. */
  createRoom(input: CreateRoomInput): Promise<Room | null>
  /** Post a trimmed message into one room; clears its draft on matching success. */
  postMessage(roomId: string, text: string): Promise<boolean>
  /** Request one task's cancellation, then refresh the snapshot. */
  cancelTask(roomId: string, taskId: string): Promise<boolean>
  /** Answer one pending approval or question, then refresh the snapshot. */
  respond(roomId: string, handle: string, response: RuntimeResponse): Promise<boolean>
  /** Update one room's composer draft. */
  setDraft(roomId: string, text: string): void
}
