import type { Message, Task } from '../../shared/harness/domain'
import type { RuntimeInputMode } from '../../shared/harness/runtime'
import type { Room } from '../../shared/harness/room'
import type { InboxMessage } from './orchestrator-types'
import type { RuntimeSendResult } from './runtime-pool'
import {
  appendTaskEvent,
  keyOf,
  markResultRead,
  partsText,
  removeTask,
  resolveWaiters,
  resultMessage,
  setStatus,
  TERMINAL_TASK_STATES,
  type RoomTaskEnv
} from './room-task-support'

interface AssignTaskInput {
  from: string
  to: Room['participants'][number]
  instruction: string
  inputs?: Message['parts']
  parentTaskId: string | null
}

function markTaskAssignedRead(env: RoomTaskEnv, handle: string, taskId: string): void {
  for (const entry of env.deps.sessions.inbox.list(handle, { unreadOnly: true })) {
    if (entry.kind === 'task-assigned' && entry.taskId === taskId) {
      env.deps.sessions.inbox.markRead(handle, env.now(), entry.id)
    }
  }
}

function entryDisposition(
  env: RoomTaskEnv,
  room: Room,
  handle: string,
  entry: InboxMessage
): 'send' | 'skip' | 'read' {
  if (entry.message.contextId !== room.id) return 'skip'
  if (entry.kind !== 'task-assigned') return 'send'
  const task = entry.taskId ? env.deps.graph.getTask(entry.taskId) : null
  if (!task || TERMINAL_TASK_STATES.has(task.status.state)) return 'read'
  const headId = env.state.active.get(keyOf(room.id, handle))?.[0] ?? null
  return entry.taskId === headId ? 'send' : 'skip'
}

/** Fail a queued task, release its waiter and wake its delegator. */
export async function failHeadTask(
  env: RoomTaskEnv,
  room: Room,
  handle: string,
  task: Task,
  error: unknown
): Promise<void> {
  const messageText = error instanceof Error ? error.message : String(error)
  const failed = env.deps.graph.failTask(task.id, messageText)
  markTaskAssignedRead(env, handle, task.id)
  appendTaskEvent(env, room.id, failed)
  removeTask(env.state, room.id, handle, task.id)
  if (resolveWaiters(env.state, task.id, failed)) markResultRead(env, failed)
  setStatus(env, room.id, handle, 'error', messageText)
  await wakeParticipant(env, room, failed.from)
}

/**
 * Dispatch one participant's unread room inbox. Only the head task's
 * assignment prompt is deliverable; task assignments waiting behind it stay
 * unread until they advance. Each entry is marked read only after acceptance.
 */
export async function dispatchInbox(
  env: RoomTaskEnv,
  room: Room,
  handle: string,
  prefer?: RuntimeInputMode
): Promise<RuntimeSendResult[]> {
  const participant = room.participants.find((item) => item.handle === handle)
  if (!participant || participant.kind !== 'runtime' || !participant.adapterId) return []
  const entries = env.deps.sessions.inbox
    .list(handle, { unreadOnly: true })
    .filter((entry) => entry.message.contextId === room.id)
  const ready = entries.some((entry) => entryDisposition(env, room, handle, entry) === 'send')
  if (!ready) return []
  await env.deps.runtime.open(room, participant)
  const results: RuntimeSendResult[] = []
  for (const entry of entries) {
    const disposition = entryDisposition(env, room, handle, entry)
    if (disposition === 'read') {
      env.deps.sessions.inbox.markRead(handle, env.now(), entry.id)
      continue
    }
    if (disposition !== 'send') continue
    const text = partsText(entry.message.parts)
    if (!text) {
      env.deps.sessions.inbox.markRead(handle, env.now(), entry.id)
      continue
    }
    const result = await env.deps.runtime.send(
      room.id,
      handle,
      {
        text,
        parts: entry.message.parts,
        metadata: { inboxId: entry.id, taskId: entry.taskId, kind: entry.kind }
      },
      prefer ? { prefer } : {}
    )
    if (result.receipt.status === 'rejected') {
      throw new Error(result.receipt.reason ?? 'Runtime rejected input')
    }
    env.deps.sessions.inbox.markRead(handle, env.now(), entry.id)
    results.push(result)
  }
  return results
}

/** Wake one runtime participant by sending its deliverable room inbox entries. */
export async function wakeParticipant(env: RoomTaskEnv, room: Room, handle: string): Promise<void> {
  const participant = room.participants.find((item) => item.handle === handle)
  if (!participant || participant.kind !== 'runtime') return
  try {
    await dispatchInbox(env, room, handle)
  } catch (error) {
    env.deps.roomStore.appendEvent(room.id, {
      type: 'error',
      at: env.now(),
      roomId: room.id,
      handle,
      message: error instanceof Error ? error.message : String(error)
    })
  }
}

/** Dispatch the next queued task prompt for a participant after its head settles. */
export async function advanceTaskQueue(
  env: RoomTaskEnv,
  room: Room,
  handle: string
): Promise<void> {
  const key = keyOf(room.id, handle)
  while (true) {
    const headId = env.state.active.get(key)?.[0]
    if (!headId) return
    const head = env.deps.graph.getTask(headId)
    if (!head || TERMINAL_TASK_STATES.has(head.status.state)) {
      removeTask(env.state, room.id, handle, headId)
      continue
    }
    try {
      await dispatchInbox(env, room, handle, 'queue')
      return
    } catch (error) {
      await failHeadTask(env, room, handle, head, error)
    }
  }
}

/** Create, persist and dispatch one task assignment to a runtime participant. */
export async function assignTask(
  env: RoomTaskEnv,
  room: Room,
  input: AssignTaskInput
): Promise<{ task: Task; message: Message }> {
  if (input.to.kind !== 'runtime' || !input.to.adapterId) {
    throw new Error(`Participant ${input.to.handle} is not runtime-backed`)
  }
  const task = env.deps.graph.createTask({
    contextId: room.id,
    parentTaskId: input.parentTaskId,
    from: input.from,
    to: input.to.handle,
    instruction: input.instruction,
    ...(input.inputs ? { inputs: input.inputs } : {})
  })
  const message: Message = {
    id: env.idFactory(),
    contextId: room.id,
    taskId: task.id,
    from: input.from,
    to: input.to.handle,
    parts: [{ kind: 'text', text: input.instruction }, ...(input.inputs ?? [])],
    createdAt: env.now()
  }
  env.deps.roomStore.appendMessage(room.id, message)
  appendTaskEvent(env, room.id, task)
  const key = keyOf(room.id, input.to.handle)
  const queue = env.state.active.get(key) ?? []
  queue.push(task.id)
  env.state.active.set(key, queue)
  env.deps.sessions.inbox.deliver({
    id: env.idFactory(),
    recipient: input.to.handle,
    sender: input.from,
    taskId: task.id,
    kind: 'task-assigned',
    message,
    createdAt: env.now(),
    readAt: null
  })
  if (queue[0] !== task.id) return { task, message }
  try {
    await dispatchInbox(env, room, input.to.handle, 'queue')
  } catch (error) {
    await failHeadTask(env, room, input.to.handle, task, error)
    await advanceTaskQueue(env, room, input.to.handle)
    throw error
  }
  return { task, message }
}

/**
 * Cancel a task tree, stopping active front turns, advancing remaining queued
 * tasks, and waking any still-open delegating participant.
 */
export async function cancelTaskCascade(
  env: RoomTaskEnv,
  room: Room,
  taskId: string
): Promise<Task[]> {
  const canceled = env.deps.graph.cancelTask(taskId)
  if (canceled.length === 0) return canceled
  const deferredFronts: string[] = []
  const affectedHandles = new Set<string>()
  for (const task of canceled) {
    affectedHandles.add(task.to)
    markTaskAssignedRead(env, task.to, task.id)
    const queue = env.state.active.get(keyOf(room.id, task.to)) ?? []
    const wasFront = queue[0] === task.id
    const participant = room.participants.find((item) => item.handle === task.to)
    const hasRuntime = Boolean(
      participant && participant.kind === 'runtime' && participant.adapterId
    )
    const pendingTurn =
      wasFront && hasRuntime && env.deps.runtime.participantState(room.id, task.to).pendingTurn
    if (pendingTurn) deferredFronts.push(task.to)
    else removeTask(env.state, room.id, task.to, task.id)
    appendTaskEvent(env, room.id, task)
    resultMessage(env, room.id, task, `Task canceled: ${task.id}`, [])
    if (resolveWaiters(env.state, task.id, task)) markResultRead(env, task)
    if (wasFront && !pendingTurn) setStatus(env, room.id, task.to, 'idle')
  }
  const stillPending = new Set<string>()
  for (const handle of new Set(deferredFronts)) {
    const receipt = await env.deps.runtime.cancel(room.id, handle).catch(() => null)
    if (receipt?.status === 'accepted') {
      stillPending.add(handle)
      continue
    }
    const key = keyOf(room.id, handle)
    const queue = env.state.active.get(key) ?? []
    const head = queue[0] ? env.deps.graph.getTask(queue[0]) : null
    if (head && TERMINAL_TASK_STATES.has(head.status.state)) {
      removeTask(env.state, room.id, handle, head.id)
      setStatus(env, room.id, handle, 'idle')
    }
  }
  for (const handle of affectedHandles) {
    if (stillPending.has(handle)) continue
    await advanceTaskQueue(env, room, handle)
  }
  for (const task of canceled) {
    if (!task.parentTaskId) continue
    const parent = env.deps.graph.getTask(task.parentTaskId)
    if (!parent || TERMINAL_TASK_STATES.has(parent.status.state)) continue
    await wakeParticipant(env, room, task.from)
  }
  return canceled
}
