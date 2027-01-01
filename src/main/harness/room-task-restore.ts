import type { Room, StoredRoomEvent } from '../../shared/harness/room'
import { advanceTaskQueue, failHeadTask } from './room-task-queue'
import {
  activeHeadTask,
  restoreParticipantQueue,
  setStatus,
  type RoomTaskEnv
} from './room-task-support'

function pendingPromptAfter(
  events: StoredRoomEvent[],
  sessionId: string,
  afterSeq: number
): boolean {
  const pending = new Set<string>()
  for (const stored of events) {
    if (stored.seq <= afterSeq || stored.type !== 'runtime' || stored.sessionId !== sessionId) {
      continue
    }
    const event = stored.event
    if (event.type === 'approval.requested') pending.add(`approval:${event.approvalId}`)
    else if (event.type === 'approval.answered') pending.delete(`approval:${event.approvalId}`)
    else if (event.type === 'question.requested') pending.add(`question:${event.questionId}`)
    else if (event.type === 'question.answered') pending.delete(`question:${event.questionId}`)
  }
  return pending.size > 0
}

function taskFloor(events: StoredRoomEvent[], taskId: string): number {
  let floor = 0
  for (const stored of events) {
    if (stored.type === 'task' && stored.taskId === taskId) floor = Math.max(floor, stored.seq)
  }
  return floor
}

type PendingPromptState = 'none' | 'preserved' | 'lost'

async function pendingPromptState(
  env: RoomTaskEnv,
  room: Room,
  handle: string,
  taskId: string
): Promise<PendingPromptState> {
  const participant = room.participants.find((item) => item.handle === handle)
  if (!participant?.sessionId) return 'none'
  const events = env.deps.roomStore.listEvents(room.id)
  if (!pendingPromptAfter(events, participant.sessionId, taskFloor(events, taskId))) return 'none'
  // A2A-bound rooms keep their own suspended-task restart contract and answer
  // through the A2A executor's resume/failure path.
  if (room.metadata?.a2a) return 'preserved'
  if (!participant.adapterId) return 'lost'
  try {
    const capabilities = await env.deps.registry.require(participant.adapterId).capabilities()
    return capabilities.resume && capabilities.resumePending ? 'preserved' : 'lost'
  } catch {
    return 'lost'
  }
}

function hasUnreadAssignment(
  env: RoomTaskEnv,
  roomId: string,
  handle: string,
  taskId: string
): boolean {
  return env.deps.sessions.inbox
    .list(handle, { unreadOnly: true })
    .some(
      (entry) =>
        entry.message.contextId === roomId &&
        entry.kind === 'task-assigned' &&
        entry.taskId === taskId
    )
}

/**
 * When to use: a new orchestrator over an existing database needs persisted
 * non-terminal room tasks back in the in-memory participant queues before new
 * work arrives.
 */
export function restorePendingQueues(env: RoomTaskEnv): void {
  for (const room of env.deps.rooms.list()) {
    for (const participant of room.participants) {
      if (participant.kind !== 'runtime' || !participant.adapterId) continue
      restoreParticipantQueue(env, room.id, participant.handle)
    }
  }
}

interface ReconcilePlan {
  advances: Array<{ roomId: string; handle: string }>
}

async function failRestartTask(
  env: RoomTaskEnv,
  room: Room,
  handle: string,
  task: Parameters<typeof failHeadTask>[3],
  reason: string
): Promise<void> {
  await failHeadTask(env, room, handle, task, new Error(reason), {
    wake: false,
    consumeResult: true
  })
}

async function decideParticipant(
  env: RoomTaskEnv,
  roomId: string,
  handle: string,
  plan: ReconcilePlan
): Promise<void> {
  while (true) {
    const room = env.deps.rooms.get(roomId)
    if (!room) return
    restoreParticipantQueue(env, roomId, handle)
    const head = activeHeadTask(env, roomId, handle)
    if (!head) return
    if (head.status.state === 'working') {
      const pending = await pendingPromptState(env, room, handle, head.id)
      if (pending === 'preserved') {
        setStatus(env, roomId, handle, 'waiting')
        return
      }
      const reason =
        pending === 'lost'
          ? 'Runtime cannot resume: pending prompt was lost on app restart'
          : 'Interrupted by app restart'
      await failRestartTask(env, room, handle, head, reason)
      continue
    }
    if (head.status.state === 'submitted') {
      if (hasUnreadAssignment(env, roomId, handle, head.id)) {
        plan.advances.push({ roomId, handle })
        return
      }
      await failRestartTask(env, room, handle, head, 'Interrupted by app restart')
      continue
    }
    if (head.status.state === 'input-required' || head.status.state === 'auth-required') {
      const pending = await pendingPromptState(env, room, handle, head.id)
      if (pending === 'preserved') {
        setStatus(env, roomId, handle, 'waiting')
        return
      }
      await failRestartTask(
        env,
        room,
        handle,
        head,
        'Runtime cannot resume: pending prompt was lost on app restart'
      )
      continue
    }
    await failRestartTask(env, room, handle, head, 'Unsupported task state after restart')
  }
}

/**
 * When to use: after restoring persisted queues, settle all interrupted working
 * tasks before dispatching queued work so no restart wake can bind to a stale
 * turn.
 */
export async function reconcileRoomTasks(env: RoomTaskEnv): Promise<void> {
  const plan: ReconcilePlan = { advances: [] }
  for (const room of env.deps.rooms.list()) {
    for (const participant of room.participants) {
      if (participant.kind !== 'runtime' || !participant.adapterId) continue
      try {
        await decideParticipant(env, room.id, participant.handle, plan)
      } catch (error) {
        env.deps.roomStore.appendEvent(room.id, {
          type: 'error',
          at: env.now(),
          roomId: room.id,
          handle: participant.handle,
          message: `Restart reconciliation failed: ${error instanceof Error ? error.message : String(error)}`
        })
      }
    }
  }
  await Promise.all(
    plan.advances.map(async (item) => {
      const room = env.deps.rooms.get(item.roomId)
      if (!room) return
      try {
        await advanceTaskQueue(env, room, item.handle)
      } catch (error) {
        env.deps.roomStore.appendEvent(room.id, {
          type: 'error',
          at: env.now(),
          roomId: room.id,
          handle: item.handle,
          message: `Restart queue advance failed: ${error instanceof Error ? error.message : String(error)}`
        })
      }
    })
  )
}
