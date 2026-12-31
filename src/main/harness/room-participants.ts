import type { RoomRegistry } from './room-registry'
import type { RuntimePool } from './runtime-pool'

/** Room participant identity resolved from a live native runtime session id. */
export interface RoomParticipantRef {
  roomId: string
  handle: string
  projectFolder?: string
}

/**
 * When to use: memory host tools need to map a native runtime session id to
 * its room participant without exposing the live runtime pool. The orchestrator
 * exposes one instance as `participants`.
 */
export class RoomParticipantIndex {
  constructor(
    private readonly pool: Pick<RuntimePool, 'resolve'>,
    private readonly rooms: Pick<RoomRegistry, 'get'>
  ) {}

  /** Resolve a native runtime session id to its room participant, or null. */
  resolve(nativeSessionId: string | undefined): RoomParticipantRef | null {
    const context = this.pool.resolve(nativeSessionId)
    if (!context) return null
    const projectFolder = this.rooms.get(context.roomId)?.projectFolder
    return {
      roomId: context.roomId,
      handle: context.handle,
      ...(projectFolder ? { projectFolder } : {})
    }
  }
}
