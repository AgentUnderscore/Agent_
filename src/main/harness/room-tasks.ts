import type { Message, Task } from '../../shared/harness/domain'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  DelegateRequest,
  DelegateResult,
  ParticipantStatus,
  PostRoomMessageInput,
  PostRoomMessageResult,
  Room,
  RoomParticipant
} from '../../shared/harness/room'
import type { RuntimeEventContext } from './runtime-pool'
import { assignTask, cancelTaskCascade } from './room-task-queue'
import {
  extractSummary,
  keyOf,
  requireParticipant,
  requireRoom,
  restoreParticipantQueue,
  TERMINAL_TASK_STATES,
  waitForOutcome,
  type RoomTaskDeps,
  type RoomTaskEnv
} from './room-task-support'
import { reconcileRoomTasks, restorePendingQueues } from './room-task-restore'
import { handleRoomRuntimeEvent, handleRuntimeFailure } from './room-task-turn'

export type { RoomTaskDeps } from './room-task-support'

function humanMessage(
  env: RoomTaskEnv,
  room: Room,
  text: string,
  parts: Message['parts'] | undefined,
  to: string
): Message {
  return {
    id: env.idFactory(),
    contextId: room.id,
    taskId: null,
    from: room.owner,
    to,
    parts: [{ kind: 'text', text }, ...(parts ?? [])],
    createdAt: env.now()
  }
}

/** Identifies which room participant a delegate call originated from. */
export interface DelegateOrigin {
  roomId: string
  from: string
}

function taskResult(task: Task): DelegateResult {
  const summary = extractSummary(task)
  return {
    taskId: task.id,
    status: task.status.state,
    ...(summary ? { summary } : {}),
    ...(task.artifacts.length ? { artifacts: task.artifacts } : {})
  }
}

/**
 * When to use: peer-room message routing, delegation task lifecycle, inbox
 * wakeups, transcript events, cancellation and wait support for the
 * orchestrator. Domain-agnostic: tasks carry instructions and artifacts only.
 */
export class RoomTaskService {
  private readonly env: RoomTaskEnv
  private readonly startup: Promise<void>

  constructor(deps: RoomTaskDeps) {
    this.env = {
      deps,
      now: deps.now,
      idFactory: deps.idFactory,
      state: {
        active: new Map(),
        waiters: new Map(),
        statuses: new Map(),
        turnText: new Map(),
        lastError: new Map(),
        turnTask: new Map()
      }
    }
    restorePendingQueues(this.env)
    this.startup = reconcileRoomTasks(this.env).catch(() => undefined)
  }

  /** Resolve once persisted room queues have been reconciled after startup. */
  ready(): Promise<void> {
    return this.startup
  }

  /** Create and dispatch a delegated task, optionally waiting for its result. */
  async delegate(origin: DelegateOrigin, request: DelegateRequest): Promise<DelegateResult> {
    const room = requireRoom(this.env, origin.roomId)
    const instruction = request.instruction.trim()
    if (!instruction) throw new Error('Delegate instruction must not be empty')
    const to = request.to.trim().replace(/^@/, '').toLowerCase()
    if (!to) throw new Error('Delegate target must not be empty')
    const target = requireParticipant(room, to)
    const fromIsOwner = origin.from === room.owner
    if (!fromIsOwner) requireParticipant(room, origin.from)
    const parentTaskId = fromIsOwner
      ? null
      : (this.env.state.active.get(keyOf(room.id, origin.from))?.[0] ?? null)
    const { task } = await assignTask(this.env, room, {
      from: origin.from,
      to: target,
      instruction,
      ...(request.inputs ? { inputs: request.inputs } : {}),
      parentTaskId
    })
    const current = this.env.deps.graph.getTask(task.id) ?? task
    if (TERMINAL_TASK_STATES.has(current.status.state) || !request.wait) {
      return taskResult(current)
    }
    const timeoutMs = Math.min(Math.max(Math.floor(request.timeoutMs ?? 120_000), 1), 600_000)
    const outcome = await waitForOutcome(this.env.state, task.id, timeoutMs)
    if (outcome.timedOut || !outcome.task) {
      const latest = this.env.deps.graph.getTask(task.id) ?? current
      return {
        taskId: latest.id,
        status: latest.status.state,
        ...(latest.artifacts.length ? { artifacts: latest.artifacts } : {}),
        timedOut: true
      }
    }
    return taskResult(outcome.task)
  }

  /** Post a human message and create root tasks for any mentioned participants. */
  async message(input: PostRoomMessageInput): Promise<PostRoomMessageResult> {
    const room = requireRoom(this.env, input.roomId)
    const text = input.text.trim()
    if (!text) throw new Error('Message text must not be empty')
    const from = room.owner
    const explicit = input.to?.trim().replace(/^@/, '').toLowerCase()
    const requested = [
      ...new Set(
        (input.targets ?? []).map((handle) => handle.trim().replace(/^@/, '').toLowerCase())
      )
    ].filter(Boolean)
    let targets: RoomParticipant[] = []
    if (explicit) {
      if (explicit !== room.owner) targets = [requireParticipant(room, explicit)]
    } else if (requested.length > 0) {
      targets = requested.map((handle) => requireParticipant(room, handle))
    } else {
      const mentions = new Set(
        [...text.matchAll(/@([a-z0-9][a-z0-9-]*)/gi)].map((match) => match[1]!.toLowerCase())
      )
      targets = room.participants.filter((participant) => mentions.has(participant.handle))
    }
    if (targets.length === 0) {
      const message = humanMessage(this.env, room, text, input.parts, input.to?.trim() || room.id)
      this.env.deps.roomStore.appendMessage(room.id, message)
      return { messages: [message], taskIds: [] }
    }
    const messages: Message[] = []
    const taskIds: string[] = []
    const failures: Array<{ handle: string; error: string }> = []
    for (const target of targets) {
      if (target.kind !== 'runtime' || !target.adapterId) {
        const message = humanMessage(this.env, room, text, input.parts, target.handle)
        this.env.deps.roomStore.appendMessage(room.id, message)
        messages.push(message)
        continue
      }
      try {
        const assigned = await assignTask(this.env, room, {
          from,
          to: target,
          instruction: text,
          ...(input.parts ? { inputs: input.parts } : {}),
          parentTaskId: null
        })
        messages.push(assigned.message)
        taskIds.push(assigned.task.id)
      } catch (error) {
        failures.push({
          handle: target.handle,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }
    return { messages, taskIds, ...(failures.length > 0 ? { failures } : {}) }
  }

  /**
   * When to use: a participant runtime reopened after restart needs its
   * persisted non-terminal room tasks back in the in-memory active queue so
   * the resumed turn completes the right room task.
   */
  restoreActive(roomId: string, handle: string): void {
    restoreParticipantQueue(this.env, roomId, handle)
  }

  /** Persist one runtime event and advance participant/task state on turn boundaries. */
  handleEvent(context: RuntimeEventContext, event: RuntimeEvent): Promise<void> {
    return handleRoomRuntimeEvent(this.env, context, event)
  }

  /** Record a runtime pump failure and fail any task the participant was running. */
  handleError(context: RuntimeEventContext, error: Error): Promise<void> {
    return handleRuntimeFailure(this.env, context, error)
  }

  /** Cancel a task and every non-terminal descendant, stopping active turns. */
  async cancelTask(roomId: string, taskId: string): Promise<Task[]> {
    const room = requireRoom(this.env, roomId)
    const task = this.env.deps.graph.getTask(taskId)
    if (!task) throw new Error(`Task not found: ${taskId}`)
    if (task.contextId !== room.id) {
      throw new Error(`Task ${taskId} does not belong to room ${roomId}`)
    }
    return cancelTaskCascade(this.env, room, taskId)
  }

  /** Current orchestration status for one participant handle. */
  participantStatus(roomId: string, handle: string): ParticipantStatus {
    return this.env.state.statuses.get(keyOf(roomId, handle)) ?? 'idle'
  }
}
