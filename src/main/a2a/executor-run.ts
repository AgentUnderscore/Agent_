import type { ExecutionEventBus, RequestContext } from '@a2a-js/sdk/server'
import type { RuntimeResponse } from '../../shared/harness/runtime'
import type { Task as RoomTask, TaskState as RoomTaskState } from '../../shared/harness/domain'
import type { RoomSnapshot } from '../../shared/harness/room'
import { abortableDelay } from '../abortable-delay'
import { convertIncomingMessage } from './messages'
import { isApprovalResponse } from './executor-support'
import {
  finishWithState,
  publishCompleted,
  publishInputRequired,
  publishTaskEvent,
  publishWorking
} from './executor-publish'
import { findRoomPendingRequest, pendingKey, type OwnedPendingRequest } from './pending'
import {
  pulseControl,
  waitUntil,
  type ExposureExecutorDeps,
  type TaskControl
} from './executor-types'
import { ensureExposureRoom } from './room-binding'
import type { A2aTaskMapping } from './types'

/** Callback that ensures one watcher loop runs for a task control. */
export type WatchStarter = (control: TaskControl) => void

function isRoomTerminalFailure(state: RoomTaskState): boolean {
  return state === 'failed' || state === 'canceled' || state === 'rejected'
}

async function publishRoomTerminal(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  roomTask: RoomTask
): Promise<void> {
  const state = roomTask.status.state
  if (state === 'completed') {
    await publishCompleted(eventBus, control, roomTask)
    return
  }
  const message =
    state === 'failed'
      ? roomTask.status.message || 'Task failed'
      : state === 'canceled'
        ? 'Task canceled'
        : 'Task rejected'
  await finishWithState(
    eventBus,
    control,
    state === 'failed' ? 'failed' : state === 'canceled' ? 'canceled' : 'rejected',
    message
  )
}

function pendingForSnapshot(
  snapshot: RoomSnapshot,
  mapping: A2aTaskMapping,
  handled: ReadonlySet<string>
): OwnedPendingRequest | null {
  return findRoomPendingRequest(snapshot, mapping.roomTaskId, handled)
}

async function syncRoomSnapshot(
  deps: ExposureExecutorDeps,
  control: TaskControl,
  mapping: A2aTaskMapping
): Promise<void> {
  const eventBus = control.eventBus
  if (!eventBus) return
  const snapshot = deps.orchestrator.snapshot(mapping.roomId)
  if (!snapshot) {
    await finishWithState(eventBus, control, 'failed', `Room not found: ${mapping.roomId}`)
    return
  }
  const roomTask = snapshot.tasks.find((task) => task.id === mapping.roomTaskId)
  if (!roomTask) {
    await finishWithState(eventBus, control, 'failed', `Room task not found: ${mapping.roomTaskId}`)
    return
  }
  const state = roomTask.status.state
  if (state === 'completed' || isRoomTerminalFailure(state)) {
    await publishRoomTerminal(eventBus, control, roomTask)
    return
  }
  if (state !== 'working') {
    control.pendingKey = null
    await publishWorking(eventBus, control)
    return
  }
  const pending = pendingForSnapshot(snapshot, mapping, control.handledPending)
  if (pending) {
    const key = pendingKey(pending, pending.handle)
    if (control.lastPublishedState !== 'input-required' || control.pendingKey !== key) {
      await publishInputRequired(eventBus, control, pending)
    }
    return
  }
  control.pendingKey = null
  await publishWorking(eventBus, control)
}

/**
 * When to use: one suspended or active A2A task needs its room snapshot polled
 * until terminal/canceled so out-of-band answers and completion reach the SDK.
 */
export async function watchRoomTask(
  deps: ExposureExecutorDeps,
  control: TaskControl
): Promise<void> {
  const pollMs = deps.pollMs ?? 100
  while (!control.abort.signal.aborted && !control.terminal && !control.canceled) {
    const mapping = control.mapping
    if (!mapping) break
    await syncRoomSnapshot(deps, control, mapping)
    pulseControl(control)
    if (control.terminal || control.canceled) break
    await abortableDelay(pollMs, control.abort.signal)
  }
  if (!control.terminal && !control.canceled && !control.preserved && control.eventBus) {
    await finishWithState(control.eventBus, control, 'canceled', 'Task canceled.')
  }
  pulseControl(control)
}

async function waitForTaskSettled(control: TaskControl): Promise<void> {
  await waitUntil(
    control,
    () => control.terminal || control.canceled || control.lastPublishedState === 'input-required'
  )
}

/**
 * When to use: a new A2A task was mapped to a room task and must publish
 * submitted/working, start the single watcher, and return at input-required or
 * a terminal state while the watcher keeps observing out-of-band changes.
 */
export async function runNewTask(
  deps: ExposureExecutorDeps,
  control: TaskControl,
  requestContext: RequestContext,
  eventBus: ExecutionEventBus,
  startWatcher: WatchStarter
): Promise<void> {
  if (control.abort.signal.aborted) return
  const converted = convertIncomingMessage(requestContext.userMessage)
  const binding = await ensureExposureRoom(
    deps.orchestrator,
    deps.exposure,
    requestContext.contextId
  )
  if (control.abort.signal.aborted) return
  const posted = await deps.orchestrator.postMessage({
    roomId: binding.room.id,
    text: converted.text,
    to: binding.handle,
    ...(converted.parts.length > 0 ? { parts: converted.parts } : {})
  })
  const roomTaskId = posted.taskIds[0]
  if (control.abort.signal.aborted) {
    if (roomTaskId) {
      await deps.orchestrator.cancelTask(binding.room.id, roomTaskId).catch(() => [])
    }
    return
  }
  if (!roomTaskId) {
    const detail = posted.failures?.map((item) => `${item.handle}: ${item.error}`).join('; ')
    throw new Error(detail || 'Room did not create a delegated task')
  }
  control.mapping = {
    exposureId: deps.exposure.id,
    roomId: binding.room.id,
    roomTaskId,
    handle: binding.handle
  }
  if (control.canceled || control.terminal) return
  await publishTaskEvent(eventBus, control, 'submitted', [requestContext.userMessage])
  await publishWorking(eventBus, control)
  startWatcher(control)
  await waitForTaskSettled(control)
}

function responseFor(pending: OwnedPendingRequest, input: string): RuntimeResponse {
  if (pending.kind === 'approval') {
    return {
      kind: 'approval',
      approvalId: pending.id,
      decision: isApprovalResponse(input) ? 'approved' : 'denied'
    }
  }
  return { kind: 'question', questionId: pending.id, answer: input }
}

async function answerPending(
  deps: ExposureExecutorDeps,
  control: TaskControl,
  eventBus: ExecutionEventBus,
  pending: OwnedPendingRequest,
  input: string
): Promise<void> {
  const mapping = control.mapping
  if (!mapping) throw new Error('Task is not bound to a room')
  let receipt: Awaited<ReturnType<ExposureExecutorDeps['orchestrator']['respond']>>
  try {
    receipt = await deps.orchestrator.respond(
      mapping.roomId,
      pending.handle,
      responseFor(pending, input),
      { resume: true }
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(
      message.startsWith('Runtime cannot resume') ? message : `Runtime cannot resume: ${message}`,
      { cause: error }
    )
  }
  control.handledPending.add(pendingKey(pending, pending.handle))
  if (control.abort.signal.aborted || control.terminal) return
  if (!receipt || receipt.status !== 'accepted') {
    const reason = receipt?.reason
    throw new Error(
      reason ? `Response rejected: ${reason}` : 'No live runtime session accepted the response'
    )
  }
  control.pendingKey = null
  await publishWorking(eventBus, control, true)
}

/**
 * When to use: a follow-up message arrived for an existing A2A task; it either
 * answers the pending request owned by any room participant, or resyncs with
 * the room snapshot and resumes/completes without throwing no-pending errors.
 */
export async function runFollowUp(
  deps: ExposureExecutorDeps,
  control: TaskControl,
  requestContext: RequestContext,
  eventBus: ExecutionEventBus,
  startWatcher: WatchStarter
): Promise<void> {
  if (control.abort.signal.aborted || control.terminal) return
  const mapping = control.mapping
  if (!mapping) throw new Error('Task is not bound to a room')
  const history = requestContext.task?.history ?? []
  await publishTaskEvent(eventBus, control, 'input-required', history)
  const snapshot = deps.orchestrator.snapshot(mapping.roomId)
  if (!snapshot) throw new Error(`Room not found: ${mapping.roomId}`)
  const roomTask = snapshot.tasks.find((task) => task.id === mapping.roomTaskId)
  if (!roomTask) throw new Error(`Room task not found: ${mapping.roomTaskId}`)
  const state = roomTask.status.state
  if (state === 'completed' || isRoomTerminalFailure(state)) {
    await publishRoomTerminal(eventBus, control, roomTask)
    return
  }
  if (state === 'working') {
    const pending = pendingForSnapshot(snapshot, mapping, control.handledPending)
    if (pending) {
      const input = convertIncomingMessage(requestContext.userMessage).text.trim()
      await answerPending(deps, control, eventBus, pending, input)
      if (control.abort.signal.aborted || control.terminal) return
      startWatcher(control)
      await waitForTaskSettled(control)
      return
    }
  }
  control.pendingKey = null
  await publishWorking(eventBus, control, true)
  startWatcher(control)
  await waitForTaskSettled(control)
}
