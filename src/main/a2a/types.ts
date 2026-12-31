import type { PeerRoomOrchestrator } from '../harness/room-orchestrator'

/** Orchestrator operations used by the A2A server boundary. */
export type A2aOrchestrator = Pick<
  PeerRoomOrchestrator,
  'listRooms' | 'createRoom' | 'postMessage' | 'snapshot' | 'respond' | 'cancelTask'
>

/** Mapping persisted on A2A task metadata and kept per active task. */
export interface A2aTaskMapping {
  exposureId: string
  roomId: string
  roomTaskId: string
  handle: string
}
