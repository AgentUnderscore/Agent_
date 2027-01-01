import type { Room, StoredRoomEvent } from '../../shared/harness/room'
import { advanceTaskQueue, failHeadTask } from './room-task-queue'
import {
  keyOf,
  removeTask,
  restoreParticipantQueue,
  setStatus,
  TERMINAL_TASK_STATES,
  type RoomTaskEnv
} from './room-task-support'

function hasPendingPrompt(events: StoredRoomEvent[], sessionId: string | undefined): boolean {
  if (!sessionId) return false
  const pending = new Set<string>()
  for (const stored of events) {
    if (stored.type !== 'runtime' || stored.sessionId !== sessionId) continue
    const event = stored.event
    if (event.type === 'approval.requested') pending.add(`approval:${event.approvalId}`)
    else if (event.type === 'approval.answered') pending.delete(`approval:${event.approvalId}`)
    else if (event.type === 'question.requested') pending.add(`question:${event.questionId}`)
    else if (event.type === 'question.answered') pending.delete(`question:${event.questionId}`)
  }
  return pending.size > 0
}

function pendingPromptFor(env: RoomTaskEnv, room: Room, handle: string): boolean {
  const participant = room.participants.find((item) => item.handle === handle)
  if (!participant?.sessionId) return false
  return hasPendingPrompt(env.deps.roomStore.listEvents(room.id), participant.sessionId)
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

async function reconcileParticipant(
  env: RoomTaskEnv,
  roomId: string,
  handle: string
): Promise<void> {
  const key = keyOf(roomId, handle)
  while (true) {
    const room = env.deps.rooms.get(roomId)
    if (!room) return
    restoreParticipantQueue(env, roomId, handle)
    const queue = env.state.active.get(key)
    const headId = queue?.[0]
    if (!headId) return
    const head = env.deps.graph.getTask(headId)
    if (!head || TERMINAL_TASK_STATES.has(head.status.state)) {
      removeTask(env.state, roomId, handle, headId)
      continue
    }
    if (head.status.state === 'working') {
      if (pendingPromptFor(env, room, handle)) {
        setStatus(env, roomId, handle, 'waiting')
        return
      }
      await failHeadTask(env, room, handle, head, new Error('Interrupted by app restart'))
      await advanceTaskQueue(env, room, handle)
      return
    }
    if (head.status.state === 'submitted') {
      await advanceTaskQueue(env, room, handle)
      return
    }
    if (head.status.state === 'input-required' || head.status.state === 'auth-required') {
      setStatus(env, roomId, handle, 'waiting')
      return
    }
    await failHeadTask(env, room, handle, head, new Error('Unsupported task state after restart'))
    await advanceTaskQueue(env, room, handle)
    return
  }
}

/**
 * When to use: after restoring persisted queues, settle interrupted working
 * tasks without a pending prompt, preserve tasks waiting for a human answer,
 * and resume queued work where possible.
 */
export async function reconcileRoomTasks(env: RoomTaskEnv): Promise<void> {
  for (const room of env.deps.rooms.list()) {
    for (const participant of room.participants) {
      if (participant.kind !== 'runtime' || !participant.adapterId) continue
      try {
        await reconcileParticipant(env, room.id, participant.handle)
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
}
