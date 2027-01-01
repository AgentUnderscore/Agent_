import type { Artifact, MessagePart, Task, TaskState } from '../../shared/harness/domain'
import type { ParticipantStatus, Room, RoomParticipant } from '../../shared/harness/room'
import type { DelegationGraph } from './delegation'
import type { RuntimeAdapterRegistry } from './registry'
import type { RoomRegistry } from './room-registry'
import type { RoomStore } from './room-store'
import type { RuntimePool } from './runtime-pool'
import type { HarnessStore } from './store'

/** Dependencies for the task, inbox, and transcript side of a peer room. */
export interface RoomTaskDeps {
  rooms: RoomRegistry
  roomStore: RoomStore
  sessions: HarnessStore
  graph: DelegationGraph
  registry: RuntimeAdapterRegistry
  runtime: RuntimePool
  now: () => number
  idFactory: () => string
}

/** Mutable task state shared by the task service, support helpers and turn handling. */
export interface TaskStateMaps {
  active: Map<string, string[]>
  waiters: Map<string, Array<(task: Task) => void>>
  statuses: Map<string, ParticipantStatus>
  turnText: Map<string, string>
  lastError: Map<string, string>
  /** Maps room:handle to the task bound to its current turn, or null for a wakeup turn. */
  turnTask?: Map<string, string | null>
}

/** Environment passed through task support and turn helpers. */
export interface RoomTaskEnv {
  deps: RoomTaskDeps
  state: TaskStateMaps
  now: () => number
  idFactory: () => string
}

/** Terminal task states that no longer accept transitions. */
export const TERMINAL_TASK_STATES: ReadonlySet<TaskState> = new Set([
  'completed',
  'failed',
  'canceled',
  'rejected'
])

/** Room-scoped key for one participant's task state. */
export function keyOf(roomId: string, handle: string): string {
  return `${roomId}:${handle}`
}

/** Load a room or throw a clear not-found error. */
export function requireRoom(env: RoomTaskEnv, roomId: string): Room {
  const room = env.deps.rooms.get(roomId)
  if (!room) throw new Error(`Room not found: ${roomId}`)
  return room
}

/** Find a participant in a room or throw a clear not-found error. */
export function requireParticipant(room: Room, handle: string): RoomParticipant {
  const participant = room.participants.find((item) => item.handle === handle)
  if (!participant) throw new Error(`Participant not found: ${handle}`)
  return participant
}

/** Flatten message parts into prompt text for inbox delivery. */
export function partsText(parts: MessagePart[]): string {
  return parts
    .map((part) => {
      if (part.kind === 'text') return part.text
      if (part.kind === 'file') return `[file: ${part.uri}]`
      return JSON.stringify(part.data)
    })
    .join('\n')
    .trim()
}

/** Append a task state event to the room transcript. */
export function appendTaskEvent(
  env: RoomTaskEnv,
  roomId: string,
  task: Task,
  message?: string
): void {
  env.deps.roomStore.appendEvent(roomId, {
    type: 'task',
    at: env.now(),
    roomId,
    taskId: task.id,
    state: task.status.state,
    from: task.from,
    to: task.to,
    parentTaskId: task.parentTaskId,
    ...((message ?? task.status.message) ? { message: message ?? task.status.message } : {})
  })
}

/** Update and record a participant's orchestration status when it changes. */
export function setStatus(
  env: RoomTaskEnv,
  roomId: string,
  handle: string,
  status: ParticipantStatus,
  detail?: string
): void {
  const key = keyOf(roomId, handle)
  if (env.state.statuses.get(key) === status) return
  env.state.statuses.set(key, status)
  env.deps.roomStore.appendEvent(roomId, {
    type: 'participant',
    at: env.now(),
    roomId,
    handle,
    status,
    ...(detail ? { detail } : {})
  })
}

/**
 * Resolve every live waiter on a task once it reaches a terminal state;
 * returns true when at least one waiter received the outcome.
 */
export function resolveWaiters(state: TaskStateMaps, taskId: string, task: Task): boolean {
  const waiters = state.waiters.get(taskId)
  if (!waiters || waiters.length === 0) {
    state.waiters.delete(taskId)
    return false
  }
  state.waiters.delete(taskId)
  for (const resolve of waiters) resolve(task)
  return true
}

function resultInboxKind(task: Task): 'task-result' | 'task-failed' | 'task-canceled' | null {
  if (task.status.state === 'completed') return 'task-result'
  if (task.status.state === 'failed') return 'task-failed'
  if (task.status.state === 'canceled') return 'task-canceled'
  return null
}

/** Mark a task's result inbox entry read when a live delegate waiter received it. */
export function markResultRead(env: RoomTaskEnv, task: Task): void {
  const kind = resultInboxKind(task)
  if (!kind) return
  for (const entry of env.deps.sessions.inbox.list(task.from, { unreadOnly: true })) {
    if (entry.taskId === task.id && entry.kind === kind) {
      env.deps.sessions.inbox.markRead(task.from, env.now(), entry.id)
    }
  }
}

/** Whether a task still has non-terminal child tasks. */
export function hasOpenChildren(env: RoomTaskEnv, taskId: string): boolean {
  return env.deps.sessions
    .listTasks({ parentTaskId: taskId })
    .some((child) => !TERMINAL_TASK_STATES.has(child.status.state))
}

/** Read the summary text from a task's result artifact. */
export function extractSummary(task: Task): string | undefined {
  const result = task.artifacts.find((artifact) => artifact.name === 'result') ?? task.artifacts[0]
  if (!result) return undefined
  return partsText(result.parts) || undefined
}

/** Wait for a task's terminal state or a timeout when the task stays open. */
export function waitForOutcome(
  state: TaskStateMaps,
  taskId: string,
  timeoutMs: number
): Promise<{ task: Task | null; timedOut: boolean }> {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      const waiters = state.waiters.get(taskId) ?? []
      const remaining = waiters.filter((waiter) => waiter !== finish)
      if (remaining.length > 0) state.waiters.set(taskId, remaining)
      else state.waiters.delete(taskId)
      resolve({ task: null, timedOut: true })
    }, timeoutMs)
    const finish = (task: Task): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ task, timedOut: false })
    }
    const waiters = state.waiters.get(taskId) ?? []
    waiters.push(finish)
    state.waiters.set(taskId, waiters)
  })
}

/** Restore one participant's persisted non-terminal tasks into its active queue. */
export function restoreParticipantQueue(env: RoomTaskEnv, roomId: string, handle: string): void {
  const key = keyOf(roomId, handle)
  if ((env.state.active.get(key)?.length ?? 0) > 0) return
  const tasks = env.deps.graph
    .listTasks(roomId)
    .filter((task) => task.to === handle && !TERMINAL_TASK_STATES.has(task.status.state))
    .sort((left, right) => left.createdAt - right.createdAt)
  if (tasks.length > 0)
    env.state.active.set(
      key,
      tasks.map((task) => task.id)
    )
}

/** Return the live head task for one participant, dropping terminal or missing heads. */
export function activeHeadTask(env: RoomTaskEnv, roomId: string, handle: string): Task | null {
  const key = keyOf(roomId, handle)
  while (true) {
    const headId = env.state.active.get(key)?.[0]
    if (!headId) return null
    const head = env.deps.graph.getTask(headId)
    if (!head || TERMINAL_TASK_STATES.has(head.status.state)) {
      removeTask(env.state, roomId, handle, headId)
      continue
    }
    return head
  }
}

/** Remove one task id from a participant's active/queued task list. */
export function removeTask(
  state: TaskStateMaps,
  roomId: string,
  handle: string,
  taskId: string
): void {
  const key = keyOf(roomId, handle)
  const queue = state.active.get(key)
  if (!queue) return
  const next = queue.filter((id) => id !== taskId)
  if (next.length > 0) state.active.set(key, next)
  else state.active.delete(key)
}

/** Append a result message from a task's target back to its delegator. */
export function resultMessage(
  env: RoomTaskEnv,
  roomId: string,
  task: Task,
  text: string,
  artifacts: Artifact[]
): void {
  env.deps.roomStore.appendMessage(roomId, {
    id: env.idFactory(),
    contextId: roomId,
    taskId: task.id,
    from: task.to,
    to: task.from,
    parts: [{ kind: 'text', text }],
    createdAt: env.now(),
    ...(artifacts.length > 0
      ? { metadata: { artifacts: artifacts.map((artifact) => artifact.artifactId) } }
      : {})
  })
}
