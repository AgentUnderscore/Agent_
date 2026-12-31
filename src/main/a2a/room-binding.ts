import type { Room } from '../../shared/harness/room'
import type { PeerRoomOrchestrator } from '../harness/room-orchestrator'
import { exposureFingerprint, type ResolvedExposure } from './exposures'

/** Room bound to one exposure and A2A context, plus the coordinator handle. */
export interface ExposureRoomBinding {
  room: Room
  handle: string
}

/** Bound room metadata shape stored on rooms created by the A2A server. */
export interface A2aRoomMetadata {
  exposureId: string
  contextId: string
  fingerprint: string
}

/**
 * When to use: rehydrating a suspended A2A task needs the exposure and target
 * fingerprint persisted on its bound room to detect retargeted exposures.
 */
export function roomExposureBinding(room: Room): A2aRoomMetadata | null {
  const value = room.metadata?.a2a
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (
    typeof record.exposureId !== 'string' ||
    typeof record.contextId !== 'string' ||
    typeof record.fingerprint !== 'string'
  ) {
    return null
  }
  return {
    exposureId: record.exposureId,
    contextId: record.contextId,
    fingerprint: record.fingerprint
  }
}

const inFlightBindings = new Map<string, Promise<ExposureRoomBinding>>()

async function resolveExposureRoom(
  orchestrator: Pick<PeerRoomOrchestrator, 'listRooms' | 'createRoom'>,
  exposure: ResolvedExposure,
  contextId: string
): Promise<ExposureRoomBinding> {
  const fingerprint = exposureFingerprint(exposure)
  const existing = orchestrator.listRooms().find((room) => {
    const meta = roomExposureBinding(room)
    return (
      meta?.exposureId === exposure.id &&
      meta.contextId === contextId &&
      meta.fingerprint === fingerprint
    )
  })
  const room =
    existing ??
    (await orchestrator.createRoom({
      name: `${exposure.name} · ${contextId.slice(0, 8)}`,
      profileId: 'content',
      participants: exposure.participants,
      metadata: { a2a: { exposureId: exposure.id, contextId, fingerprint } }
    }))
  const handle = room.participants[0]?.handle
  if (!handle) throw new Error(`Bound room has no coordinator participant: ${room.id}`)
  return { room, handle }
}

/**
 * When to use: an A2A task or follow-up needs the Agent_ room bound to its
 * exposure and contextId, creating the room with the exposed participants once
 * even when concurrent tasks arrive for the same context. The fingerprint keeps
 * a retargeted exposure or edited team on a distinct room.
 */
export function ensureExposureRoom(
  orchestrator: Pick<PeerRoomOrchestrator, 'listRooms' | 'createRoom'>,
  exposure: ResolvedExposure,
  contextId: string
): Promise<ExposureRoomBinding> {
  const key = `${exposure.id}:${exposureFingerprint(exposure)}:${contextId}`
  const running = inFlightBindings.get(key)
  if (running) return running
  const promise = resolveExposureRoom(orchestrator, exposure, contextId)
  inFlightBindings.set(key, promise)
  const clear = (): void => {
    if (inFlightBindings.get(key) === promise) inFlightBindings.delete(key)
  }
  void promise.then(clear, clear)
  return promise
}
