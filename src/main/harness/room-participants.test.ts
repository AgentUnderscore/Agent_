import { describe, expect, it } from 'vitest'
import { RoomParticipantIndex } from './room-participants'

describe('RoomParticipantIndex', () => {
  it('resolves a live runtime session id with its room project folder', () => {
    const index = new RoomParticipantIndex(
      {
        resolve: (id) =>
          id === 'native-1'
            ? { roomId: 'room-1', handle: 'researcher', sessionId: 's1' }
            : null
      },
      {
        get: (id) =>
          id === 'room-1'
            ? ({ id, projectFolder: '/work/project' } as never)
            : null
      }
    )
    expect(index.resolve('native-1')).toEqual({
      roomId: 'room-1',
      handle: 'researcher',
      projectFolder: '/work/project'
    })
    expect(index.resolve('missing')).toBeNull()
    expect(index.resolve(undefined)).toBeNull()
  })

  it('omits projectFolder for rooms without one', () => {
    const index = new RoomParticipantIndex(
      { resolve: () => ({ roomId: 'room-2', handle: 'planner', sessionId: 's2' }) },
      { get: () => ({ id: 'room-2' }) as never }
    )
    expect(index.resolve('s2')).toEqual({ roomId: 'room-2', handle: 'planner' })
  })
})
