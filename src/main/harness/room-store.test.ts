import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Message } from '../../shared/harness/domain'
import type { Room } from '../../shared/harness/room'
import { openHarnessDatabase } from './database'
import { RoomStore } from './room-store'

const NOW = 1_700_000_000_000
const tempDirs: string[] = []

function tempFile(name = 'rooms.db'): string {
  const dir = mkdtempSync(join(tmpdir(), 'harness-room-store-'))
  tempDirs.push(dir)
  return join(dir, name)
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function roomFixture(id = 'room-1'): Room {
  return {
    id,
    name: 'Content room',
    mode: 'peer',
    policy: {
      profileId: 'content',
      profileName: 'Content room',
      workspace: { provider: 'shared', perParticipant: false },
      tools: [{ id: 'browser', scopes: ['external.read'] }],
      approvals: { requireFor: ['spend'] },
      budgets: { maxDurationMs: 1000 }
    },
    workspace: { path: '/tmp/rooms/room-1/shared', kind: 'shared' },
    participants: [],
    owner: 'user',
    createdAt: NOW,
    updatedAt: NOW
  }
}

function messageFixture(id = 'message-1'): Message {
  return {
    id,
    contextId: 'room-1',
    taskId: null,
    from: 'user',
    to: 'room-1',
    parts: [{ kind: 'text', text: 'hello' }],
    createdAt: NOW
  }
}

describe('RoomStore', () => {
  it('persists rooms, events and messages across reopen', () => {
    const file = tempFile()
    const first = openHarnessDatabase(file)
    const store = new RoomStore(first)
    store.saveRoom(roomFixture())
    const created = store.appendEvent('room-1', {
      type: 'room.created',
      at: NOW,
      roomId: 'room-1',
      profileId: 'content'
    })
    const message = messageFixture()
    const stored = store.appendMessage('room-1', message)
    first.close()

    const second = openHarnessDatabase(file)
    const reopened = new RoomStore(second)
    expect(reopened.getRoom('room-1')).toEqual(roomFixture())
    expect(reopened.listRooms()).toEqual([roomFixture()])
    expect(reopened.listEvents('room-1')).toEqual([created, stored])
    expect(reopened.listEvents('room-1', created.seq)).toEqual([stored])
    expect(reopened.listMessages('room-1')).toEqual([message])
    expect(reopened.getRoom('missing')).toBeNull()
    second.close()
  })

  it('updates a room and keeps event sequences per room', () => {
    const db = openHarnessDatabase(':memory:')
    const store = new RoomStore(db)
    const room = roomFixture()
    store.saveRoom(room)
    store.saveRoom({ ...room, name: 'Renamed', updatedAt: NOW + 10 })
    store.appendEvent('room-1', {
      type: 'error',
      at: NOW,
      roomId: 'room-1',
      message: 'first'
    })
    store.appendEvent('room-2', {
      type: 'error',
      at: NOW,
      roomId: 'room-2',
      message: 'other room'
    })
    const second = store.appendEvent('room-1', {
      type: 'error',
      at: NOW + 1,
      roomId: 'room-1',
      message: 'second'
    })

    expect(store.getRoom('room-1')?.name).toBe('Renamed')
    expect(store.listEvents('room-1').map((event) => event.type)).toEqual([
      'error',
      'error'
    ])
    expect(store.listEvents('room-1')[1]?.seq).toBe(second.seq)
    expect(store.listMessages('room-1')).toEqual([])
    db.close()
  })
})
