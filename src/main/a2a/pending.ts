import type { RoomParticipant, RoomSnapshot, StoredRoomEvent } from '../../shared/harness/room'

/** Pending approval request reconstructed from room runtime events. */
export interface PendingApproval {
  kind: 'approval'
  id: string
  title: string
  detail?: string
  seq: number
}

/** Pending question request reconstructed from room runtime events. */
export interface PendingQuestion {
  kind: 'question'
  id: string
  prompt: string
  options?: string[]
  seq: number
}

/** Pending approval or question awaiting an A2A follow-up answer. */
export type PendingRequest = PendingApproval | PendingQuestion

/** Pending request plus the room participant handle and session that owns it. */
export type OwnedPendingRequest = PendingRequest & {
  handle: string
  sessionId: string
}

/** Stable key used to remember an answered pending request. */
export function pendingKey(pending: PendingRequest, handle?: string): string {
  return `${handle ? `${handle}:` : ''}${pending.kind}:${pending.id}`
}

/** Participant runtime session id for one room handle, when already opened. */
export function sessionIdForHandle(snapshot: RoomSnapshot, handle: string): string | undefined {
  return snapshot.room.participants.find((participant) => participant.handle === handle)?.sessionId
}

/**
 * Sequence number of the latest room task event, used as the replay floor so a
 * queued task does not inherit pending requests from an earlier task's turn.
 */
export function taskStartSeq(events: StoredRoomEvent[], roomTaskId: string): number {
  let latest = 0
  for (const stored of events) {
    if (stored.type === 'task' && stored.taskId === roomTaskId) latest = stored.seq
  }
  return latest
}

function pendingForSession(
  events: StoredRoomEvent[],
  sessionId: string,
  afterSeq: number
): PendingRequest[] {
  const active = new Map<string, PendingRequest>()
  for (const stored of events) {
    if (stored.seq <= afterSeq || stored.type !== 'runtime') continue
    if (stored.sessionId !== sessionId) continue
    const event = stored.event
    if (event.type === 'approval.requested') {
      active.set(`approval:${event.approvalId}`, {
        kind: 'approval',
        id: event.approvalId,
        title: event.title,
        ...(event.detail ? { detail: event.detail } : {}),
        seq: stored.seq
      })
    } else if (event.type === 'approval.answered') {
      active.delete(`approval:${event.approvalId}`)
    } else if (event.type === 'question.requested') {
      active.set(`question:${event.questionId}`, {
        kind: 'question',
        id: event.questionId,
        prompt: event.prompt,
        ...(event.options ? { options: event.options } : {}),
        seq: stored.seq
      })
    } else if (event.type === 'question.answered') {
      active.delete(`question:${event.questionId}`)
    }
  }
  return [...active.values()]
}

/**
 * When to use: an A2A executor needs the unanswered approval or question that
 * belongs to the current room task turn, reconstructed from room events.
 */
export function findPendingRequest(
  events: StoredRoomEvent[],
  sessionId: string | undefined,
  afterSeq: number,
  ignored?: ReadonlySet<string>
): PendingRequest | null {
  if (!sessionId) return null
  const pending = pendingForSession(events, sessionId, afterSeq)
    .filter((item) => !ignored?.has(pendingKey(item)))
    .sort((left, right) => right.seq - left.seq)
  return pending[0] ?? null
}

function taskTreeIds(snapshot: RoomSnapshot, rootTaskId: string): Set<string> {
  const allowed = new Set([rootTaskId])
  let changed = true
  while (changed) {
    changed = false
    for (const task of snapshot.tasks) {
      const parent = task.parentTaskId
      if (parent && allowed.has(parent) && !allowed.has(task.id)) {
        allowed.add(task.id)
        changed = true
      }
    }
  }
  return allowed
}

function collectOwnedPending(
  snapshot: RoomSnapshot,
  floorFor: (participant: RoomParticipant) => number | null,
  ignored?: ReadonlySet<string>
): OwnedPendingRequest | null {
  const pending: OwnedPendingRequest[] = []
  for (const participant of snapshot.room.participants) {
    if (!participant.sessionId) continue
    const floor = floorFor(participant)
    if (floor === null) continue
    const items = pendingForSession(snapshot.events, participant.sessionId, floor)
    for (const item of items) {
      if (ignored?.has(pendingKey(item, participant.handle))) continue
      pending.push({ ...item, handle: participant.handle, sessionId: participant.sessionId })
    }
  }
  pending.sort((left, right) => right.seq - left.seq)
  return pending[0] ?? null
}

function taskTreeFloor(
  events: StoredRoomEvent[],
  handle: string,
  allowedTasks: ReadonlySet<string>
): number | null {
  let floor: number | null = null
  for (const stored of events) {
    if (
      stored.type === 'task' &&
      stored.state === 'working' &&
      stored.to === handle &&
      allowedTasks.has(stored.taskId)
    ) {
      floor = Math.max(floor ?? 0, stored.seq)
    }
  }
  return floor
}

/**
 * When to use: a room task tree has a pending approval/question on one of its
 * participants; only participants with a working task event in the root tree
 * are eligible, and the floor is their latest such event, avoiding earlier
 * tasks' prompts while not dropping a delegated child's prompt that precedes a
 * parent progress event.
 */
export function findRoomPendingRequest(
  snapshot: RoomSnapshot,
  rootTaskId: string,
  ignored?: ReadonlySet<string>
): OwnedPendingRequest | null {
  const allowedTasks = taskTreeIds(snapshot, rootTaskId)
  return collectOwnedPending(
    snapshot,
    (participant) => taskTreeFloor(snapshot.events, participant.handle, allowedTasks),
    ignored
  )
}

/**
 * When to use: a team exposure may suspend on an approval or question owned by
 * any room participant, so the executor scans every participant session and
 * records which handle and session must receive the follow-up answer.
 */
export function findParticipantPendingRequest(
  snapshot: RoomSnapshot,
  afterSeq: number,
  ignored?: ReadonlySet<string>
): OwnedPendingRequest | null {
  return collectOwnedPending(snapshot, () => afterSeq, ignored)
}
