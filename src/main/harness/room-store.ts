import type { DatabaseSync } from 'node:sqlite'
import type { Message } from '../../shared/harness/domain'
import type { Room, RoomEvent, StoredRoomEvent } from '../../shared/harness/room'

interface RoomRow {
  room_json: string
}

interface EventRow {
  seq: number
  payload: string
}

/**
 * When to use: the experimental orchestrator persists peer rooms, their
 * transcript events, and room messages beside the harness session/task store
 * without growing `HarnessStore` past its method budget.
 */
export class RoomStore {
  private listener: ((roomId: string) => void) | null = null

  constructor(private readonly db: DatabaseSync) {}

  /** Register a listener called after each room event is appended; null clears it. */
  setListener(listener: ((roomId: string) => void) | null): void {
    this.listener = listener
  }

  /** Insert or replace one room record. */
  saveRoom(room: Room): void {
    this.db
      .prepare(
        `INSERT INTO harness_rooms (id, name, created_at, updated_at, room_json)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           updated_at = excluded.updated_at,
           room_json = excluded.room_json`
      )
      .run(room.id, room.name, room.createdAt, room.updatedAt, JSON.stringify(room))
  }

  /** Read one room by id, or null when it does not exist. */
  getRoom(id: string): Room | null {
    const row = this.db
      .prepare('SELECT room_json FROM harness_rooms WHERE id = ?')
      .get(id) as unknown as RoomRow | undefined
    return row ? (JSON.parse(row.room_json) as Room) : null
  }

  /** List every stored room, oldest first. */
  listRooms(): Room[] {
    const rows = this.db
      .prepare('SELECT room_json FROM harness_rooms ORDER BY created_at ASC, id ASC')
      .all() as unknown as RoomRow[]
    return rows.map((row) => JSON.parse(row.room_json) as Room)
  }

  /** Append one room event and return it with its monotonic room-local sequence. */
  appendEvent(roomId: string, event: RoomEvent): StoredRoomEvent {
    const payload = JSON.stringify(event)
    const result = this.db
      .prepare(
        `INSERT INTO harness_room_events (room_id, type, at, payload)
         VALUES (?, ?, ?, ?)`
      )
      .run(roomId, event.type, event.at, payload)
    this.listener?.(roomId)
    return { ...event, seq: Number(result.lastInsertRowid) }
  }

  /** Read a room's events in sequence order, optionally after one sequence. */
  listEvents(roomId: string, afterSeq = 0): StoredRoomEvent[] {
    const rows = this.db
      .prepare(
        `SELECT seq, payload FROM harness_room_events
         WHERE room_id = ? AND seq > ?
         ORDER BY seq ASC`
      )
      .all(roomId, afterSeq) as unknown as EventRow[]
    return rows.map((row) => ({
      ...(JSON.parse(row.payload) as RoomEvent),
      seq: row.seq
    }))
  }

  /** Append one room message as a transcript event. */
  appendMessage(roomId: string, message: Message): StoredRoomEvent {
    return this.appendEvent(roomId, {
      type: 'message',
      at: message.createdAt,
      roomId,
      message
    })
  }

  /** List a room's messages oldest first. */
  listMessages(roomId: string): Message[] {
    const rows = this.db
      .prepare(
        `SELECT seq, payload FROM harness_room_events
         WHERE room_id = ? AND type = 'message'
         ORDER BY seq ASC`
      )
      .all(roomId) as unknown as EventRow[]
    return rows.map((row) => (JSON.parse(row.payload) as Extract<RoomEvent, { type: 'message' }>).message)
  }
}
