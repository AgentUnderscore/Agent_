import { describe, expect, it } from 'vitest'
import {
  cancelRoomTaskSchema,
  createRoomSchema,
  postRoomMessageSchema,
  roomIdSchema
} from './room-contracts'

describe('room contracts', () => {
  it('validates room creation and defaults participants to empty', () => {
    expect(createRoomSchema.parse({ name: '  Room  ', profileId: 'code' })).toEqual({
      name: 'Room',
      profileId: 'code',
      participants: []
    })
    expect(
      createRoomSchema.parse({
        name: 'Room',
        profileId: 'content',
        projectFolder: ' C:/project ',
        participants: [{ name: 'Ada', handle: 'ada', adapterId: 'opencode' }]
      }).participants
    ).toHaveLength(1)
    expect(() =>
      createRoomSchema.parse({
        name: 'Room',
        profileId: 'content',
        participants: [{ name: 'Bad', handle: 'Bad Handle', adapterId: 'opencode' }]
      })
    ).toThrow()
    expect(() =>
      createRoomSchema.parse({
        name: 'Room',
        profileId: 'content',
        participants: Array.from({ length: 13 }, (_, index) => ({
          name: `P${index}`,
          adapterId: 'opencode'
        }))
      })
    ).toThrow()
  })

  it('validates message, lookup and cancellation payloads', () => {
    expect(postRoomMessageSchema.parse({ roomId: 'r1', text: ' @a hello ' })).toEqual({
      roomId: 'r1',
      text: '@a hello'
    })
    expect(
      postRoomMessageSchema.parse({
        roomId: 'r1',
        text: 'retry',
        targets: ['@a', 'b'],
        parts: [
          { kind: 'file', uri: 'file:///spec.md', name: 'spec.md' },
          { kind: 'data', data: { priority: 2 } }
        ]
      }).parts
    ).toEqual([
      { kind: 'file', uri: 'file:///spec.md', name: 'spec.md' },
      { kind: 'data', data: { priority: 2 } }
    ])
    expect(
      createRoomSchema.parse({
        name: 'Room',
        profileId: 'content',
        metadata: { source: 'test' },
        participants: [{ name: 'Ada', adapterId: 'opencode', metadata: { role: 'writer' } }]
      }).metadata
    ).toEqual({ source: 'test' })
    expect(() =>
      createRoomSchema.parse({
        name: 'Room',
        profileId: 'content',
        metadata: { nested: undefined }
      })
    ).not.toThrow()
    expect(() =>
      postRoomMessageSchema.parse({ roomId: 'r1', text: 'retry', targets: [] })
    ).toThrow()
    expect(() => postRoomMessageSchema.parse({ roomId: 'r1', text: '   ' })).toThrow()
    expect(roomIdSchema.parse({ roomId: 'r1' })).toEqual({ roomId: 'r1' })
    expect(cancelRoomTaskSchema.parse({ roomId: 'r1', taskId: 't1' })).toEqual({
      roomId: 'r1',
      taskId: 't1'
    })
  })
})
