import { TaskState } from '@a2a-js/sdk'
import type { DatabaseSync } from 'node:sqlite'
import { RETENTION_DEFAULTS, type RetentionPolicy } from './retention'
import { inTransaction } from './sqlite/sql'

/** Options for one retention pass; defaults use `RETENTION_DEFAULTS`. */
export interface PruneRetentionOptions {
  now?: number
  policy?: RetentionPolicy
}

/** Rows removed by one retention pass. */
export interface PruneRetentionResult {
  roomEvents: number
  harnessEvents: number
  a2aTasks: number
}

const DAY_MS = 24 * 60 * 60 * 1000

const TERMINAL_A2A_STATES = new Set<number>([
  TaskState.TASK_STATE_COMPLETED,
  TaskState.TASK_STATE_FAILED,
  TaskState.TASK_STATE_CANCELED,
  TaskState.TASK_STATE_REJECTED
])

const TERMINAL_ROOM_STATES = new Set(['completed', 'failed', 'canceled', 'rejected'])

interface OwnerEventRow {
  seq: number
  at: number
}

interface Protection {
  skip: boolean
  floor: number | null
}

function isTerminalRoomState(state: unknown): boolean {
  return typeof state === 'string' && TERMINAL_ROOM_STATES.has(state)
}

function nonTerminalA2aRoomIds(db: DatabaseSync): Set<string> {
  const rows = db.prepare('SELECT state, task_json FROM a2a_tasks').all() as unknown as Array<{
    state: number
    task_json: string
  }>
  const rooms = new Set<string>()
  for (const row of rows) {
    if (TERMINAL_A2A_STATES.has(row.state)) continue
    try {
      const task = JSON.parse(row.task_json) as {
        metadata?: { a2a?: { roomId?: unknown } }
      }
      const roomId = task.metadata?.a2a?.roomId
      if (typeof roomId === 'string' && roomId.length > 0) rooms.add(roomId)
    } catch {
      // A malformed task row cannot protect a room; leave it for task pruning.
    }
  }
  return rooms
}

function roomProtection(db: DatabaseSync, roomId: string, a2aRooms: Set<string>): Protection {
  if (a2aRooms.has(roomId)) return { skip: true, floor: null }
  const tasks = db
    .prepare(
      `SELECT id, state FROM harness_tasks
       WHERE context_id = ?`
    )
    .all(roomId) as unknown as Array<{ id: string; state: string }>
  const active = tasks.filter((task) => !isTerminalRoomState(task.state))
  if (active.length === 0) return { skip: false, floor: null }
  const findStart = db.prepare(
    `SELECT MIN(seq) AS seq FROM harness_room_events
     WHERE room_id = ? AND type = 'task' AND json_extract(payload, '$.taskId') = ?`
  )
  let floor = Number.POSITIVE_INFINITY
  for (const task of active) {
    const row = findStart.get(roomId, task.id) as { seq: number | null } | undefined
    if (row?.seq === null || row?.seq === undefined) return { skip: true, floor: null }
    floor = Math.min(floor, row.seq)
  }
  return { skip: false, floor }
}

function pruneOwnerEvents(
  db: DatabaseSync,
  table: 'harness_room_events' | 'harness_events',
  ownerColumn: 'room_id' | 'session_id',
  owner: string,
  protection: Protection,
  cutoff: number,
  policy: RetentionPolicy
): number {
  if (protection.skip) return 0
  const rows = db
    .prepare(`SELECT seq, at FROM ${table} WHERE ${ownerColumn} = ? ORDER BY seq ASC`)
    .all(owner) as unknown as OwnerEventRow[]
  if (rows.length === 0) return 0
  const keep = new Array<boolean>(rows.length).fill(false)
  let kept = 0
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    if (protection.floor !== null && row.seq >= protection.floor) {
      keep[index] = true
      kept += 1
    }
  }
  for (let index = 0; index < rows.length; index += 1) {
    if (keep[index]) continue
    const recent = rows[index].at >= cutoff
    const amongNewest = index >= rows.length - policy.eventMinPerOwner
    if (recent || amongNewest) {
      keep[index] = true
      kept += 1
    }
  }
  let deleted = 0
  const remove = db.prepare(`DELETE FROM ${table} WHERE seq = ?`)
  for (let index = 0; index < rows.length; index += 1) {
    if (keep[index]) continue
    remove.run(rows[index].seq)
    deleted += 1
  }
  // Hard cap applies to non-protected events; protected events always stay.
  if (kept > policy.eventMaxPerOwner) {
    for (let index = 0; index < rows.length && kept > policy.eventMaxPerOwner; index += 1) {
      if (!keep[index]) continue
      if (protection.floor !== null && rows[index].seq >= protection.floor) continue
      keep[index] = false
      kept -= 1
      remove.run(rows[index].seq)
      deleted += 1
    }
  }
  return deleted
}

function pruneRoomEvents(db: DatabaseSync, cutoff: number, policy: RetentionPolicy): number {
  const owners = db
    .prepare('SELECT DISTINCT room_id FROM harness_room_events')
    .all() as unknown as Array<{ room_id: string }>
  const a2aRooms = nonTerminalA2aRoomIds(db)
  let deleted = 0
  for (const { room_id: roomId } of owners) {
    const protection = roomProtection(db, roomId, a2aRooms)
    deleted += pruneOwnerEvents(
      db,
      'harness_room_events',
      'room_id',
      roomId,
      protection,
      cutoff,
      policy
    )
  }
  return deleted
}

function pruneHarnessEvents(db: DatabaseSync, cutoff: number, policy: RetentionPolicy): number {
  const sessions = db.prepare('SELECT id, state FROM harness_sessions').all() as unknown as Array<{
    id: string
    state: string
  }>
  const states = new Map(sessions.map((session) => [session.id, session.state]))
  const owners = db
    .prepare('SELECT DISTINCT session_id FROM harness_events')
    .all() as unknown as Array<{ session_id: string }>
  let deleted = 0
  for (const { session_id: sessionId } of owners) {
    // Only closed sessions age out; active (or unbound) sessions are replayed.
    const protection: Protection =
      states.get(sessionId) === 'closed' ? { skip: false, floor: null } : { skip: true, floor: null }
    deleted += pruneOwnerEvents(
      db,
      'harness_events',
      'session_id',
      sessionId,
      protection,
      cutoff,
      policy
    )
  }
  return deleted
}

function pruneA2aTasks(db: DatabaseSync, cutoff: number, policy: RetentionPolicy): number {
  const exposures = db
    .prepare('SELECT DISTINCT exposure_id FROM a2a_tasks')
    .all() as unknown as Array<{ exposure_id: string }>
  const remove = db.prepare('DELETE FROM a2a_tasks WHERE exposure_id = ? AND task_id = ?')
  let deleted = 0
  for (const { exposure_id: exposureId } of exposures) {
    const rows = db
      .prepare(
        `SELECT task_id, state, updated_at FROM a2a_tasks
         WHERE exposure_id = ? ORDER BY updated_at DESC, task_id ASC`
      )
      .all(exposureId) as unknown as Array<{ task_id: string; state: number; updated_at: number }>
    const nonTerminal = rows.filter((row) => !TERMINAL_A2A_STATES.has(row.state)).length
    const terminalBudget = Math.max(0, policy.a2aTaskMaxPerExposure - nonTerminal)
    let terminalSeen = 0
    for (const row of rows) {
      if (!TERMINAL_A2A_STATES.has(row.state)) continue
      const keep = terminalSeen < terminalBudget && row.updated_at >= cutoff
      terminalSeen += 1
      if (keep) continue
      remove.run(exposureId, row.task_id)
      deleted += 1
    }
  }
  return deleted
}

/**
 * When to use: app startup after the app database migrates and before services
 * read, or tests; prunes old room/harness events and terminal A2A tasks using
 * the retention defaults while protecting active sessions, pending
 * reconstruction floors and non-terminal A2A tasks.
 */
export function pruneRetention(
  db: DatabaseSync,
  options: PruneRetentionOptions = {}
): PruneRetentionResult {
  const now = options.now ?? Date.now()
  const policy = options.policy ?? RETENTION_DEFAULTS
  const eventCutoff = now - policy.eventKeepDays * DAY_MS
  const taskCutoff = now - policy.a2aTaskKeepDays * DAY_MS
  return inTransaction(db, () => ({
    roomEvents: pruneRoomEvents(db, eventCutoff, policy),
    harnessEvents: pruneHarnessEvents(db, eventCutoff, policy),
    a2aTasks: pruneA2aTasks(db, taskCutoff, policy)
  }))
}
