import { randomUUID } from 'node:crypto'
import type { WorkspaceRef } from '../../shared/harness/domain'
import { findRoomProfile, snapshotRoomProfile } from '../../shared/harness/profiles'
import type {
  CreateRoomInput,
  Room,
  RoomParticipant,
  RoomParticipantInput,
  RoomProfile
} from '../../shared/harness/room'
import type { RoomStore } from './room-store'
import { bindParticipantWorkspace, bindRoomWorkspace } from './workspace-binding'
import type { WorkspaceBindOptions } from './workspace-provider'

/** Options for constructing the room registry. */
export interface RoomRegistryOptions {
  /** App-managed root for room/participant workspaces; never the project folder. */
  workspaceRoot: string
  /** Optional workspace provider overrides or test seams. */
  workspace?: WorkspaceBindOptions
  now?: () => number
  idFactory?: () => string
}

function slugHandle(name: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'agent'
  return base.slice(0, 32)
}

function uniqueHandle(name: string, taken: Set<string>): string {
  const base = slugHandle(name)
  let handle = base
  let suffix = 2
  while (taken.has(handle)) {
    handle = `${base.slice(0, 28)}-${suffix}`
    suffix += 1
  }
  return handle
}

function normalizeOwner(raw: string | undefined): string {
  const owner = raw?.trim().toLowerCase() || 'user'
  if (!/^[a-z0-9][a-z0-9-]*$/.test(owner)) {
    throw new Error(`Invalid room owner handle: ${raw ?? owner}`)
  }
  return owner
}

function resolveProfile(input: CreateRoomInput): RoomProfile {
  if (input.profile) return input.profile
  const preset = input.profileId ? findRoomProfile(input.profileId) : null
  if (!preset) throw new Error(`Unknown room profile: ${input.profileId ?? ''}`)
  return preset
}

function buildParticipant(input: RoomParticipantInput, taken: Set<string>): RoomParticipant {
  const name = input.name.trim()
  if (!name) throw new Error('Participant name must not be empty')
  const adapterId = input.adapterId.trim()
  if (!adapterId) throw new Error('Participant adapter id must not be empty')
  const handle = input.handle ? input.handle.trim() : uniqueHandle(name, taken)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(handle)) {
    throw new Error(`Invalid participant handle: ${handle}`)
  }
  if (taken.has(handle)) throw new Error(`Duplicate participant handle: ${handle}`)
  taken.add(handle)
  return {
    handle,
    name,
    kind: 'runtime',
    adapterId,
    ...(input.description ? { description: input.description } : {}),
    ...(input.model ? { model: input.model } : {}),
    ...(input.metadata ? { metadata: input.metadata } : {})
  }
}

/**
 * When to use: peer rooms need generic profile/policy snapshotting, participant
 * registration, and minimal workspace binding persisted in the harness store.
 */
export class RoomRegistry {
  private readonly now: () => number
  private readonly idFactory: () => string

  constructor(
    private readonly store: RoomStore,
    private readonly options: RoomRegistryOptions
  ) {
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
  }

  /** Create a room, snapshotting its profile/policy and binding its room workspace. */
  async create(input: CreateRoomInput): Promise<Room> {
    const name = input.name.trim()
    if (!name) throw new Error('Room name must not be empty')
    if (!input.profile && !input.profileId) throw new Error('Room profile is required')
    const policy = snapshotRoomProfile(resolveProfile(input))
    const id = this.idFactory()
    const projectFolder = input.projectFolder?.trim() || undefined
    const now = this.now()
    const workspace = await bindRoomWorkspace(
      policy.workspace,
      {
        workspaceRoot: this.options.workspaceRoot,
        roomId: id,
        ...(projectFolder ? { projectFolder } : {})
      },
      this.options.workspace
    )
    const owner = normalizeOwner(input.owner)
    const taken = new Set<string>([owner])
    const participants = (input.participants ?? []).map((item) => buildParticipant(item, taken))
    const room: Room = {
      id,
      name,
      mode: 'peer',
      ...(projectFolder ? { projectFolder } : {}),
      policy,
      workspace,
      participants,
      owner,
      createdAt: now,
      updatedAt: now,
      ...(input.metadata ? { metadata: input.metadata } : {})
    }
    this.store.saveRoom(room)
    this.store.appendEvent(id, {
      type: 'room.created',
      at: now,
      roomId: id,
      profileId: policy.profileId
    })
    return room
  }

  /** Read one room by id, or null when it does not exist. */
  get(id: string): Room | null {
    return this.store.getRoom(id)
  }

  /** List every stored room oldest first. */
  list(): Room[] {
    return this.store.listRooms()
  }

  /** Add one runtime participant to an existing room. */
  async addParticipant(roomId: string, input: RoomParticipantInput): Promise<Room> {
    const room = this.requireRoom(roomId)
    const taken = new Set([room.owner, ...room.participants.map((item) => item.handle)])
    const participant = buildParticipant(input, taken)
    const now = this.now()
    const next: Room = {
      ...room,
      participants: [...room.participants, participant],
      updatedAt: now
    }
    this.store.saveRoom(next)
    return next
  }

  /** Bind and persist a participant's concrete workspace path when policy gives one. */
  async bindParticipant(roomId: string, handle: string): Promise<WorkspaceRef | null> {
    const room = this.requireRoom(roomId)
    const participant = room.participants.find((item) => item.handle === handle)
    if (!participant) throw new Error(`Participant not found: ${handle}`)
    const workspace = await bindParticipantWorkspace(
      room,
      participant,
      this.options.workspaceRoot,
      this.options.workspace
    )
    if (workspace) {
      // Re-read after the async bind so concurrent session/workspace writes survive.
      const latest = this.requireRoom(roomId)
      if (!latest.participants.some((item) => item.handle === handle)) {
        throw new Error(`Participant not found: ${handle}`)
      }
      const next: Room = {
        ...latest,
        participants: latest.participants.map((item) =>
          item.handle === handle ? { ...item, workspace } : item
        ),
        updatedAt: this.now()
      }
      this.store.saveRoom(next)
    }
    return workspace
  }

  /** Attach the participant's runtime session binding id to the room record. */
  attachSession(roomId: string, handle: string, sessionId: string): Room {
    const room = this.requireRoom(roomId)
    const next: Room = {
      ...room,
      participants: room.participants.map((item) =>
        item.handle === handle ? { ...item, sessionId } : item
      ),
      updatedAt: this.now()
    }
    this.store.saveRoom(next)
    return next
  }

  private requireRoom(roomId: string): Room {
    const room = this.store.getRoom(roomId)
    if (!room) throw new Error(`Room not found: ${roomId}`)
    return room
  }
}
