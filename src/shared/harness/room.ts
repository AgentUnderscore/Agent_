import type { Artifact, Message, MessagePart, Task, TaskState, WorkspaceRef } from './domain'
import type { RuntimeEvent } from './events'
import type { RuntimeCapabilities, RuntimeModel } from './runtime'
import type { RoomProfile, RoomProfileSnapshot } from './room-policy'

export type {
  ApprovalPolicy,
  BudgetPolicy,
  RiskClass,
  RoomProfile,
  RoomProfileSnapshot,
  ToolGrant,
  WorkspaceLocation,
  WorkspacePolicy,
  WorkspaceProviderKind,
  WorkspaceSeed
} from './room-policy'

/** Whether a room member is backed by a runtime harness or is a human. */
export type ParticipantKind = 'runtime' | 'human'

/** Current orchestration status of one room participant. */
export type ParticipantStatus = 'idle' | 'working' | 'queued' | 'waiting' | 'closed' | 'error'

/** One persisted member of a room. Runtime participants bind to one adapter session. */
export interface RoomParticipant {
  /** Mention handle without the `@`, unique within the room. */
  handle: string
  name: string
  kind: ParticipantKind
  /** Runtime adapter id for runtime participants, such as `opencode` or `fake`. */
  adapterId?: string
  description?: string
  /** Optional model string passed to the runtime session. */
  model?: string
  /** Harness session binding id used to resume or reopen this participant's runtime. */
  sessionId?: string
  /** Concrete workspace assigned to this participant, when policy provides one. */
  workspace?: WorkspaceRef | null
  metadata?: Record<string, unknown>
}

/** One runtime participant requested when creating or extending a room. */
export interface RoomParticipantInput {
  name: string
  /** Optional handle; derived from the name when omitted. */
  handle?: string
  /** Registered runtime adapter id, such as `opencode` or `fake`. */
  adapterId: string
  description?: string
  model?: string
  metadata?: Record<string, unknown>
}

/** Generic peer room. The room shape is identical for code, content, research, and system work. */
export interface Room {
  id: string
  name: string
  /** Peer rooms are the Slice 1 room mode; legacy chats remain native and untouched. */
  mode: 'peer'
  /** Canonical durable project folder; workspace cleanup never deletes this folder. */
  projectFolder?: string
  /** Declarative profile/policy snapshot captured when the room was created. */
  policy: RoomProfileSnapshot
  /** Room-level workspace binding, or null for artifact-only (`none`) policy. */
  workspace: WorkspaceRef | null
  participants: RoomParticipant[]
  /** Human handle used for direct messages and task results; defaults to `user`. */
  owner: string
  createdAt: number
  updatedAt: number
  metadata?: Record<string, unknown>
}

/** Fields accepted when creating a peer room. */
export interface CreateRoomInput {
  name: string
  /** Built-in profile id; ignored when `profile` is supplied. */
  profileId?: string
  /** Custom declarative profile; snapshotted into the room. */
  profile?: RoomProfile
  /** Canonical project folder that owns durable files, when the room belongs to one. */
  projectFolder?: string
  owner?: string
  participants?: RoomParticipantInput[]
  metadata?: Record<string, unknown>
}

/** One transcript event emitted by the room orchestrator before its sequence is assigned. */
export type RoomEvent =
  | { type: 'room.created'; at: number; roomId: string; profileId: string }
  | { type: 'message'; at: number; roomId: string; message: Message }
  | {
      type: 'task'
      at: number
      roomId: string
      taskId: string
      state: TaskState
      from: string
      to: string
      parentTaskId: string | null
      message?: string
    }
  | { type: 'artifact'; at: number; roomId: string; taskId: string; artifact: Artifact }
  | {
      type: 'participant'
      at: number
      roomId: string
      handle: string
      status: ParticipantStatus
      detail?: string
    }
  | { type: 'runtime'; at: number; roomId: string; sessionId: string; event: RuntimeEvent }
  | { type: 'error'; at: number; roomId: string; message: string; handle?: string }

/** A persisted room event with its room-local sequence number. */
export type StoredRoomEvent = RoomEvent & { seq: number }

/** A room participant plus live orchestration state for the renderer. */
export interface RoomParticipantView extends RoomParticipant {
  status: ParticipantStatus
  busy: boolean
}

/** Everything the renderer needs for one room view. */
export interface RoomSnapshot {
  room: Room
  participants: RoomParticipantView[]
  messages: Message[]
  tasks: Task[]
  events: StoredRoomEvent[]
}

/** Push payload when one room's transcript or state changed. */
export interface RoomChangedEvent {
  roomId: string
}

/** Input for posting a human message into a room, optionally routing by mention or target. */
export interface PostRoomMessageInput {
  roomId: string
  text: string
  /** Explicit target handle; omitted routes by `@handle` mentions in the text. */
  to?: string
  /** Explicit target handles for a targeted retry of only undelivered mentions. */
  targets?: string[]
  /** Optional extra message parts carried with the instruction. */
  parts?: Message['parts']
}

/** Result of posting a room message: the persisted messages and any root tasks created. */
export interface PostRoomMessageResult {
  messages: Message[]
  taskIds: string[]
  /** Targets whose dispatch failed after validation; retry only these handles. */
  failures?: Array<{ handle: string; error: string }>
}

/** Arguments the `delegate` host tool sends from a participant session. */
export interface DelegateRequest {
  to: string
  instruction: string
  inputs?: MessagePart[]
  /** Wait for a short task to finish before returning; async by default. */
  wait?: boolean
  /** Maximum wait in milliseconds when `wait` is true. */
  timeoutMs?: number
}

/** Result returned to a delegating participant or tool caller. */
export interface DelegateResult {
  taskId: string
  status: TaskState
  summary?: string
  artifacts?: Artifact[]
  /** True when a wait ended before the task reached a terminal state. */
  timedOut?: boolean
}

/** One registered runtime adapter exposed to the flag-gated rooms UI. */
export interface RoomAdapterInfo {
  id: string
  /** Adapter-provided display name, such as an ACP profile name. */
  name?: string
  capabilities: RuntimeCapabilities
  models?: RuntimeModel[]
}
