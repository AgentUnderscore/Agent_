import { TaskState } from '@a2a-js/sdk'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAppDatabase, type AppDatabase } from './database'
import { runStartupStorageMaintenance } from './maintenance'
import { RETENTION_DEFAULTS, type RetentionPolicy } from './retention'
import { pruneRetention } from './retention-prune'

const NOW = 2_000_000_000_000
const DAY = 24 * 60 * 60 * 1000
const databases: AppDatabase[] = []

function openDb(): AppDatabase {
  const database = openAppDatabase(':memory:')
  databases.push(database)
  return database
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const database of databases.splice(0)) database.close()
})

function policy(patch: Partial<RetentionPolicy>): RetentionPolicy {
  return { ...RETENTION_DEFAULTS, ...patch }
}

function addRoomEvent(db: AppDatabase, roomId: string, at: number, payload = '{}'): number {
  const result = db.db
    .prepare('INSERT INTO harness_room_events (room_id, type, at, payload) VALUES (?, ?, ?, ?)')
    .run(roomId, 'message', at, payload)
  return Number(result.lastInsertRowid)
}

function addRoomTaskEvent(
  db: AppDatabase,
  patch: { id: string; roomId: string; state: string; at?: number }
): number {
  const at = patch.at ?? NOW - 200 * DAY
  db.db
    .prepare(
      `INSERT INTO harness_tasks
         (id, context_id, from_agent, to_agent, state, created_at, updated_at, task_json)
       VALUES (?, ?, 'user', 'agent', ?, ?, ?, ?)`
    )
    .run(patch.id, patch.roomId, patch.state, at, at, JSON.stringify({ id: patch.id }))
  const result = db.db
    .prepare('INSERT INTO harness_room_events (room_id, type, at, payload) VALUES (?, ?, ?, ?)')
    .run(
      patch.roomId,
      'task',
      at,
      JSON.stringify({
        type: 'task',
        at,
        roomId: patch.roomId,
        taskId: patch.id,
        state: patch.state,
        from: 'user',
        to: 'agent',
        parentTaskId: null
      })
    )
  return Number(result.lastInsertRowid)
}

function addRoomTaskOnly(
  db: AppDatabase,
  patch: { id: string; roomId: string; state: string }
): void {
  const at = NOW - 200 * DAY
  db.db
    .prepare(
      `INSERT INTO harness_tasks
         (id, context_id, from_agent, to_agent, state, created_at, updated_at, task_json)
       VALUES (?, ?, 'user', 'agent', ?, ?, ?, ?)`
    )
    .run(patch.id, patch.roomId, patch.state, at, at, JSON.stringify({ id: patch.id }))
}

function addHarnessSession(db: AppDatabase, id: string, state: 'active' | 'closed'): void {
  db.db
    .prepare(
      `INSERT INTO harness_sessions
         (id, adapter_id, state, created_at, updated_at)
       VALUES (?, 'fake', ?, 0, 0)`
    )
    .run(id, state)
}

function addHarnessEvent(db: AppDatabase, sessionId: string, at: number): number {
  const result = db.db
    .prepare('INSERT INTO harness_events (session_id, type, at, payload) VALUES (?, ?, ?, ?)')
    .run(sessionId, 'text.delta', at, JSON.stringify({ type: 'text.delta', sessionId, at }))
  return Number(result.lastInsertRowid)
}

function addA2aTask(
  db: AppDatabase,
  patch: {
    exposureId: string
    taskId: string
    state: number
    updatedAt: number
    roomId?: string
  }
): void {
  const task = {
    id: patch.taskId,
    contextId: 'ctx-1',
    ...(patch.roomId
      ? {
          metadata: {
            a2a: {
              exposureId: patch.exposureId,
              roomId: patch.roomId,
              roomTaskId: `room-${patch.taskId}`,
              handle: 'agent'
            }
          }
        }
      : {})
  }
  db.db
    .prepare(
      `INSERT INTO a2a_tasks
         (exposure_id, task_id, context_id, state, task_json, created_at, updated_at)
       VALUES (?, ?, 'ctx-1', ?, ?, ?, ?)`
    )
    .run(
      patch.exposureId,
      patch.taskId,
      patch.state,
      JSON.stringify(task),
      patch.updatedAt,
      patch.updatedAt
    )
}

function roomSeqs(db: AppDatabase, roomId: string): number[] {
  return (
    db.db
      .prepare('SELECT seq FROM harness_room_events WHERE room_id = ? ORDER BY seq ASC')
      .all(roomId) as unknown as Array<{ seq: number }>
  ).map((row) => row.seq)
}

describe('retention defaults', () => {
  it('matches the documented retention policy', () => {
    expect(RETENTION_DEFAULTS).toEqual({
      eventKeepDays: 30,
      eventMinPerOwner: 5_000,
      eventMaxPerOwner: 20_000,
      a2aTaskKeepDays: 90,
      a2aTaskMaxPerExposure: 10_000,
      memoryTombstoneDays: 180
    })
  })
})

describe('pruneRetention events', () => {
  it('keeps recent events and the newest minimum, pruning older excess', () => {
    const db = openDb()
    for (let index = 0; index < 5; index += 1) addRoomEvent(db, 'room-1', NOW - 100 * DAY)
    const recent = addRoomEvent(db, 'room-1', NOW - DAY)
    const afterRecent1 = addRoomEvent(db, 'room-1', NOW - 100 * DAY)
    const afterRecent2 = addRoomEvent(db, 'room-1', NOW - 100 * DAY)

    const result = pruneRetention(db.db, {
      now: NOW,
      policy: policy({ eventKeepDays: 30, eventMinPerOwner: 3, eventMaxPerOwner: 100 })
    })

    expect(result.roomEvents).toBe(5)
    expect(roomSeqs(db, 'room-1')).toEqual([recent, afterRecent1, afterRecent2])
  })

  it('hard-caps each owner at the maximum even when all events are recent', () => {
    const db = openDb()
    const seqs = [1, 2, 3, 4, 5].map(() => addRoomEvent(db, 'room-1', NOW - DAY))
    const result = pruneRetention(db.db, {
      now: NOW,
      policy: policy({ eventMinPerOwner: 1, eventMaxPerOwner: 3 })
    })
    expect(result.roomEvents).toBe(2)
    expect(roomSeqs(db, 'room-1')).toEqual(seqs.slice(2))
  })

  it('protects active harness sessions and prunes only closed sessions', () => {
    const db = openDb()
    addHarnessSession(db, 'ses-active', 'active')
    addHarnessSession(db, 'ses-closed', 'closed')
    for (let index = 0; index < 4; index += 1) {
      addHarnessEvent(db, 'ses-active', NOW - 100 * DAY)
      addHarnessEvent(db, 'ses-closed', NOW - 100 * DAY)
      addHarnessEvent(db, 'ses-unbound', NOW - 100 * DAY)
    }

    const result = pruneRetention(db.db, {
      now: NOW,
      policy: policy({ eventMinPerOwner: 1, eventMaxPerOwner: 2 })
    })

    expect(result.harnessEvents).toBe(3)
    const count = (sessionId: string): number =>
      (
        db.db
          .prepare('SELECT COUNT(*) AS count FROM harness_events WHERE session_id = ?')
          .get(sessionId) as { count: number }
      ).count
    expect(count('ses-active')).toBe(4)
    expect(count('ses-unbound')).toBe(4)
    expect(count('ses-closed')).toBe(1)
  })

  it('keeps room events from the earliest non-terminal room task start sequence', () => {
    const db = openDb()
    addRoomEvent(db, 'room-active', NOW - 100 * DAY)
    addRoomEvent(db, 'room-active', NOW - 100 * DAY)
    const startSeq = addRoomTaskEvent(db, {
      id: 'task-active',
      roomId: 'room-active',
      state: 'working'
    })
    for (let index = 0; index < 4; index += 1) addRoomEvent(db, 'room-active', NOW - 100 * DAY)

    addRoomTaskEvent(db, { id: 'task-done', roomId: 'room-done', state: 'completed' })
    let lastDoneSeq = 0
    for (let index = 0; index < 4; index += 1) {
      lastDoneSeq = addRoomEvent(db, 'room-done', NOW - 100 * DAY)
    }

    addRoomTaskOnly(db, { id: 'task-unbound', roomId: 'room-unbound', state: 'submitted' })
    for (let index = 0; index < 3; index += 1) {
      addRoomEvent(db, 'room-unbound', NOW - 100 * DAY)
    }

    const result = pruneRetention(db.db, {
      now: NOW,
      policy: policy({ eventMinPerOwner: 1, eventMaxPerOwner: 100 })
    })

    expect(roomSeqs(db, 'room-active')).toEqual([
      startSeq,
      startSeq + 1,
      startSeq + 2,
      startSeq + 3,
      startSeq + 4
    ])
    expect(roomSeqs(db, 'room-done')).toEqual([lastDoneSeq])
    expect(roomSeqs(db, 'room-unbound')).toHaveLength(3)
    expect(result.roomEvents).toBe(6)
  })

  it('lets protected floor events exceed the hard cap instead of dropping them', () => {
    const db = openDb()
    for (let index = 0; index < 3; index += 1) {
      addRoomEvent(db, 'room-1', NOW - 100 * DAY)
    }
    const startSeq = addRoomTaskEvent(db, {
      id: 'task-active',
      roomId: 'room-1',
      state: 'working'
    })
    for (let index = 0; index < 2; index += 1) addRoomEvent(db, 'room-1', NOW - 100 * DAY)

    const result = pruneRetention(db.db, {
      now: NOW,
      policy: policy({ eventMinPerOwner: 1, eventMaxPerOwner: 2 })
    })

    expect(result.roomEvents).toBe(3)
    expect(roomSeqs(db, 'room-1')).toEqual([startSeq, startSeq + 1, startSeq + 2])
  })

  it('protects all events for rooms referenced by a non-terminal A2A task', () => {
    const db = openDb()
    for (let index = 0; index < 5; index += 1) {
      addRoomEvent(db, 'room-a2a', NOW - 100 * DAY)
      addRoomEvent(db, 'room-done', NOW - 100 * DAY)
    }
    addA2aTask(db, {
      exposureId: 'exp-1',
      taskId: 'a2a-live',
      state: TaskState.TASK_STATE_INPUT_REQUIRED,
      updatedAt: NOW - 200 * DAY,
      roomId: 'room-a2a'
    })
    addA2aTask(db, {
      exposureId: 'exp-1',
      taskId: 'a2a-done',
      state: TaskState.TASK_STATE_COMPLETED,
      updatedAt: NOW - 200 * DAY,
      roomId: 'room-done'
    })

    const result = pruneRetention(db.db, {
      now: NOW,
      policy: policy({ eventMinPerOwner: 1, eventMaxPerOwner: 100 })
    })

    expect(roomSeqs(db, 'room-a2a')).toHaveLength(5)
    expect(roomSeqs(db, 'room-done')).toHaveLength(1)
    expect(result.roomEvents).toBe(4)
  })
})

describe('startup retention maintenance', () => {
  it('runs one retention pass with defaults and reports the pruned counts', () => {
    const db = openDb()
    const insert = db.db.prepare(
      'INSERT INTO harness_room_events (room_id, type, at, payload) VALUES (?, ?, ?, ?)'
    )
    db.db.exec('BEGIN')
    for (let index = 0; index < 5001; index += 1) {
      insert.run('room-1', 'message', NOW - 100 * DAY, '{}')
    }
    db.db.exec('COMMIT')
    vi.spyOn(console, 'info').mockImplementation(() => {})

    const result = runStartupStorageMaintenance(db.db, () => NOW)
    expect(result).toEqual({ roomEvents: 1, harnessEvents: 0, a2aTasks: 0 })
    expect(roomSeqs(db, 'room-1')).toHaveLength(5000)
  })

  it('returns null and keeps startup alive when pruning fails', () => {
    const raw = new DatabaseSync(':memory:')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(runStartupStorageMaintenance(raw)).toBeNull()
      expect(warn).toHaveBeenCalled()
    } finally {
      raw.close()
    }
  })
})

describe('pruneRetention A2A tasks', () => {
  it('prunes terminal tasks by age and per-exposure cap while keeping non-terminal rows', () => {
    const db = openDb()
    addA2aTask(db, {
      exposureId: 'exp-1',
      taskId: 'working-old',
      state: TaskState.TASK_STATE_WORKING,
      updatedAt: NOW - 500 * DAY
    })
    addA2aTask(db, {
      exposureId: 'exp-1',
      taskId: 'input-old',
      state: TaskState.TASK_STATE_INPUT_REQUIRED,
      updatedAt: NOW - 500 * DAY
    })
    addA2aTask(db, {
      exposureId: 'exp-1',
      taskId: 'done-old',
      state: TaskState.TASK_STATE_COMPLETED,
      updatedAt: NOW - 100 * DAY
    })
    addA2aTask(db, {
      exposureId: 'exp-1',
      taskId: 'done-recent',
      state: TaskState.TASK_STATE_COMPLETED,
      updatedAt: NOW - DAY
    })
    addA2aTask(db, {
      exposureId: 'exp-1',
      taskId: 'failed-recent',
      state: TaskState.TASK_STATE_FAILED,
      updatedAt: NOW - 2 * DAY
    })
    for (let index = 0; index < 4; index += 1) {
      addA2aTask(db, {
        exposureId: 'exp-2',
        taskId: `working-${index}`,
        state: TaskState.TASK_STATE_WORKING,
        updatedAt: NOW - 500 * DAY
      })
    }
    addA2aTask(db, {
      exposureId: 'exp-2',
      taskId: 'done-recent',
      state: TaskState.TASK_STATE_CANCELED,
      updatedAt: NOW - DAY
    })

    const result = pruneRetention(db.db, {
      now: NOW,
      policy: policy({ a2aTaskKeepDays: 90, a2aTaskMaxPerExposure: 3 })
    })

    expect(result.a2aTasks).toBe(3)
    const remaining = (
      db.db.prepare('SELECT exposure_id, task_id FROM a2a_tasks').all() as unknown as Array<{
        exposure_id: string
        task_id: string
      }>
    ).map((row) => `${row.exposure_id}:${row.task_id}`)
    expect(remaining.sort()).toEqual(
      [
        'exp-1:working-old',
        'exp-1:input-old',
        'exp-1:done-recent',
        'exp-2:working-0',
        'exp-2:working-1',
        'exp-2:working-2',
        'exp-2:working-3'
      ].sort()
    )
  })
})
