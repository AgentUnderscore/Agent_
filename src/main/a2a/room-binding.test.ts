import { describe, expect, it, vi } from 'vitest'
import type { CreateRoomInput, Room } from '../../shared/harness/room'
import type { PeerRoomOrchestrator } from '../harness/room-orchestrator'
import { exposureFingerprint, type ResolvedExposure } from './exposures'
import { ensureExposureRoom } from './room-binding'

const exposure: ResolvedExposure = {
  exposure: { id: 'researcher', kind: 'agent', targetId: 'bot-1' },
  id: 'researcher',
  kind: 'agent',
  targetId: 'bot-1',
  name: 'Researcher',
  description: 'Researches',
  participants: [{ name: 'Researcher', adapterId: 'opencode', metadata: { botID: 'bot-1' } }]
}

function room(id: string): Room {
  return {
    id,
    name: 'Researcher · ctx',
    mode: 'peer',
    policy: {
      profileId: 'content',
      profileName: 'Content',
      workspace: { provider: 'shared' },
      tools: [],
      approvals: { requireFor: [] },
      budgets: {}
    },
    workspace: null,
    participants: [
      { handle: 'researcher', name: 'Researcher', kind: 'runtime', adapterId: 'opencode' }
    ],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1,
    metadata: { a2a: { exposureId: 'researcher', contextId: 'ctx-1' } }
  }
}

describe('ensureExposureRoom', () => {
  it('single-flights concurrent room creation for the same exposure and context', async () => {
    let resolveCreate: ((value: Room) => void) | null = null
    const createRoom = vi.fn(
      () =>
        new Promise<Room>((resolve) => {
          resolveCreate = resolve
        })
    )
    const orchestrator = {
      listRooms: () => [],
      createRoom
    } as unknown as Pick<PeerRoomOrchestrator, 'listRooms' | 'createRoom'>

    const first = ensureExposureRoom(orchestrator, exposure, 'ctx-1')
    const second = ensureExposureRoom(orchestrator, exposure, 'ctx-1')
    expect(second).toBe(first)
    await Promise.resolve()
    expect(createRoom).toHaveBeenCalledTimes(1)
    resolveCreate!(room('room-1'))
    const [left, right] = await Promise.all([first, second])
    expect(left.room.id).toBe('room-1')
    expect(right.room.id).toBe('room-1')
    expect(left.handle).toBe('researcher')
    expect(createRoom).toHaveBeenCalledTimes(1)
  })

  it('clears the single-flight entry after a failed create so retries can succeed', async () => {
    const createRoom = vi
      .fn()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValueOnce(room('room-2'))
    const orchestrator = {
      listRooms: () => [],
      createRoom
    } as unknown as Pick<PeerRoomOrchestrator, 'listRooms' | 'createRoom'>

    await expect(ensureExposureRoom(orchestrator, exposure, 'ctx-2')).rejects.toThrow('disk full')
    const retried = await ensureExposureRoom(orchestrator, exposure, 'ctx-2')
    expect(retried.room.id).toBe('room-2')
    expect(createRoom).toHaveBeenCalledTimes(2)
  })

  it('creates a distinct room with new participants when an exposure is retargeted for the same context', async () => {
    const rooms: Room[] = []
    const createRoom = vi.fn(async (input: CreateRoomInput): Promise<Room> => {
      const created = room(`room-${rooms.length + 1}`)
      created.name = input.name
      created.participants = input.participants!.map((participant, index) => ({
        handle: index === 0 ? 'researcher' : participant.name.toLowerCase(),
        name: participant.name,
        kind: 'runtime' as const,
        adapterId: participant.adapterId,
        metadata: participant.metadata
      }))
      created.metadata = input.metadata
      rooms.push(created)
      return created
    })
    const orchestrator = {
      listRooms: () => rooms,
      createRoom
    } as unknown as Pick<PeerRoomOrchestrator, 'listRooms' | 'createRoom'>
    const retargeted: ResolvedExposure = {
      ...exposure,
      targetId: 'bot-2',
      name: 'Writer',
      description: 'Writes',
      participants: [{ name: 'Writer', adapterId: 'opencode', metadata: { botID: 'bot-2' } }]
    }

    const first = await ensureExposureRoom(orchestrator, exposure, 'ctx-same')
    const second = await ensureExposureRoom(orchestrator, retargeted, 'ctx-same')
    expect(createRoom).toHaveBeenCalledTimes(2)
    expect(first.room.id).toBe('room-1')
    expect(second.room.id).toBe('room-2')
    expect(first.room.metadata?.a2a).toMatchObject({
      exposureId: 'researcher',
      contextId: 'ctx-same',
      fingerprint: exposureFingerprint(exposure)
    })
    expect(second.room.metadata?.a2a).toMatchObject({
      exposureId: 'researcher',
      contextId: 'ctx-same',
      fingerprint: exposureFingerprint(retargeted)
    })
    expect(first.room.participants[0]?.metadata).toEqual({ botID: 'bot-1' })
    expect(second.room.participants[0]?.metadata).toEqual({ botID: 'bot-2' })
  })
})
