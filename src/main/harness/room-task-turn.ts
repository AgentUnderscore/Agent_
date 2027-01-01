import type { Task } from '../../shared/harness/domain'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { Room } from '../../shared/harness/room'
import type { RuntimeEventContext } from './runtime-pool'
import { advanceTaskQueue, cancelTaskCascade, wakeParticipant } from './room-task-queue'
import {
  appendTaskEvent,
  hasOpenChildren,
  keyOf,
  markResultRead,
  removeTask,
  requireRoom,
  resolveWaiters,
  resultMessage,
  setStatus,
  TERMINAL_TASK_STATES,
  type RoomTaskEnv
} from './room-task-support'

async function completeActiveTask(
  env: RoomTaskEnv,
  room: Room,
  task: Task,
  text: string
): Promise<void> {
  const summary = text.trim() || 'Completed.'
  const done = env.deps.graph.completeTask(task.id, { summary })
  for (const artifact of done.artifacts) {
    env.deps.roomStore.appendEvent(room.id, {
      type: 'artifact',
      at: env.now(),
      roomId: room.id,
      taskId: done.id,
      artifact
    })
  }
  resultMessage(env, room.id, done, summary, done.artifacts)
  appendTaskEvent(env, room.id, done)
  removeTask(env.state, room.id, done.to, done.id)
  if (resolveWaiters(env.state, done.id, done)) markResultRead(env, done)
  setStatus(env, room.id, done.to, 'idle')
  await wakeParticipant(env, room, done.from)
  await advanceTaskQueue(env, room, done.to)
}

async function failActiveTask(
  env: RoomTaskEnv,
  room: Room,
  task: Task,
  error: string
): Promise<void> {
  const failed = env.deps.graph.failTask(task.id, error)
  resultMessage(env, room.id, failed, `Task failed: ${error}`, [])
  appendTaskEvent(env, room.id, failed)
  removeTask(env.state, room.id, failed.to, failed.id)
  if (resolveWaiters(env.state, failed.id, failed)) markResultRead(env, failed)
  setStatus(env, room.id, failed.to, 'error', error)
  await wakeParticipant(env, room, failed.from)
  await advanceTaskQueue(env, room, failed.to)
}

function turnTaskMap(env: RoomTaskEnv): Map<string, string | null> {
  if (!env.state.turnTask) env.state.turnTask = new Map()
  return env.state.turnTask
}

function bindTurnTask(
  env: RoomTaskEnv,
  room: Room,
  handle: string,
  context: RuntimeEventContext
): string | null {
  const headId = env.state.active.get(keyOf(room.id, handle))?.[0] ?? null
  const input = context.turnInput
  if (!input) return headId
  const metadata = input.metadata
  const kind = typeof metadata?.kind === 'string' ? metadata.kind : undefined
  const taskId = typeof metadata?.taskId === 'string' ? metadata.taskId : undefined
  if (kind === 'task-assigned') return taskId && taskId === headId ? taskId : null
  if (!taskId || !headId) return null
  const related = env.deps.graph.getTask(taskId)
  return related?.parentTaskId === headId ? headId : null
}

function boundTurnTask(env: RoomTaskEnv, room: Room, handle: string): string | null {
  const key = keyOf(room.id, handle)
  const bound = turnTaskMap(env)
  const taskId = bound.has(key)
    ? (bound.get(key) ?? null)
    : (env.state.active.get(key)?.[0] ?? null)
  bound.delete(key)
  return taskId
}

/** Mark the active task working when a participant turn starts. */
export async function handleTurnStarted(
  env: RoomTaskEnv,
  context: RuntimeEventContext,
  room: Room
): Promise<void> {
  setStatus(env, room.id, context.handle, 'working')
  const key = keyOf(room.id, context.handle)
  const taskId = bindTurnTask(env, room, context.handle, context)
  turnTaskMap(env).set(key, taskId)
  if (!taskId) return
  const task = env.deps.graph.getTask(taskId)
  if (!task || task.status.state !== 'submitted') return
  const working = env.deps.graph.updateState(task.id, 'working')
  appendTaskEvent(env, room.id, working)
}

/** Settle the active task and participant status when a runtime turn ends. */
export async function finishTurn(
  env: RoomTaskEnv,
  context: RuntimeEventContext,
  room: Room,
  outcome: 'completed' | 'failed' | 'canceled' | 'interrupted'
): Promise<void> {
  const key = keyOf(room.id, context.handle)
  const text = env.state.turnText.get(key) ?? ''
  env.state.turnText.delete(key)
  const taskId = boundTurnTask(env, room, context.handle)
  const task = taskId ? env.deps.graph.getTask(taskId) : null
  const lastError = env.state.lastError.get(key)
  env.state.lastError.delete(key)
  if (!task || TERMINAL_TASK_STATES.has(task.status.state)) {
    if (task) removeTask(env.state, room.id, context.handle, task.id)
    setStatus(env, room.id, context.handle, 'idle')
    await advanceTaskQueue(env, room, context.handle)
    return
  }
  if (outcome === 'completed') {
    if (hasOpenChildren(env, task.id)) {
      const waiting = env.deps.graph.updateState(task.id, 'working', 'Waiting for delegated work')
      appendTaskEvent(env, room.id, waiting)
      setStatus(env, room.id, context.handle, 'waiting')
      return
    }
    await completeActiveTask(env, room, task, text)
    return
  }
  if (outcome === 'failed') {
    await failActiveTask(env, room, task, lastError ?? 'Runtime turn failed')
    return
  }
  await cancelTaskCascade(env, room, task.id)
}

/** Record a runtime pump failure and fail the task the participant was running. */
export async function handleRuntimeFailure(
  env: RoomTaskEnv,
  context: RuntimeEventContext,
  error: Error
): Promise<void> {
  const room = requireRoom(env, context.roomId)
  env.deps.roomStore.appendEvent(room.id, {
    type: 'error',
    at: env.now(),
    roomId: room.id,
    handle: context.handle,
    message: error.message
  })
  const taskId = boundTurnTask(env, room, context.handle)
  const task = taskId ? env.deps.graph.getTask(taskId) : null
  if (task && !TERMINAL_TASK_STATES.has(task.status.state)) {
    await failActiveTask(env, room, task, `Runtime error: ${error.message}`)
  } else {
    setStatus(env, room.id, context.handle, 'error', error.message)
  }
}

/** Persist one runtime event and advance turn state for its room participant. */
export async function handleRoomRuntimeEvent(
  env: RoomTaskEnv,
  context: RuntimeEventContext,
  event: RuntimeEvent
): Promise<void> {
  const room = requireRoom(env, context.roomId)
  env.deps.sessions.appendEvent(event)
  env.deps.roomStore.appendEvent(room.id, {
    type: 'runtime',
    at: event.at,
    roomId: room.id,
    sessionId: context.sessionId,
    event
  })
  const key = keyOf(room.id, context.handle)
  if (event.type === 'turn.started') {
    env.state.turnText.set(key, '')
    await handleTurnStarted(env, context, room)
    return
  }
  if (event.type === 'text.delta') {
    env.state.turnText.set(key, `${env.state.turnText.get(key) ?? ''}${event.delta}`)
    return
  }
  if (event.type === 'error') {
    env.state.lastError.set(key, event.message)
    return
  }
  if (event.type === 'turn.ended') await finishTurn(env, context, room, event.outcome)
}
