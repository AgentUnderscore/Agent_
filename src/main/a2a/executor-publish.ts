import { TaskState as SdkTaskState } from '@a2a-js/sdk'
import { AgentEvent } from '@a2a-js/sdk/server'
import type { AgentExecutionEvent, ExecutionEventBus } from '@a2a-js/sdk/server'
import type { Message as SdkMessage } from '@a2a-js/sdk'
import type { Task as RoomTask, TaskState as RoomTaskState } from '../../shared/harness/domain'
import {
  artifactSummary,
  statusMessage,
  toSdkArtifact,
  toSdkTaskState
} from './messages'
import { pendingKey, type OwnedPendingRequest } from './pending'
import type { TaskControl } from './executor-types'
import type { A2aTaskMapping } from './types'

async function emitEvent(control: TaskControl, event: AgentExecutionEvent): Promise<void> {
  control.eventBus?.publish(event)
  if (!control.mirrorActive || !control.mirror) return
  try {
    await control.mirror.processEvent(event)
  } catch (error) {
    console.error('[a2a] failed to mirror task event into the task store', error)
  }
}

/** Publish the full SDK task snapshot event and mark that a task event exists. */
export async function publishTaskEvent(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  state: RoomTaskState,
  history: SdkMessage[] = []
): Promise<void> {
  control.eventBus = eventBus
  await emitEvent(
    control,
    AgentEvent.task({
      id: control.taskId,
      contextId: control.contextId,
      status: {
        state: toSdkTaskState(state),
        message: undefined,
        timestamp: new Date().toISOString()
      },
      artifacts: [],
      history,
      metadata: {
        ...(control.mapping ? { a2a: control.mapping } : {}),
        a2aPending: null
      }
    })
  )
  control.taskEventPublished = true
}

function publishStatus(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  options: { state: RoomTaskState; message?: string; metadata?: Record<string, unknown> }
): Promise<void> {
  const message =
    options.message !== undefined
      ? statusMessage({
          taskId: control.taskId,
          contextId: control.contextId,
          text: options.message
        })
      : undefined
  control.lastPublishedState = options.state
  control.eventBus = eventBus
  return emitEvent(
    control,
    AgentEvent.statusUpdate({
      taskId: control.taskId,
      contextId: control.contextId,
      status: {
        state: toSdkTaskState(options.state),
        message,
        timestamp: new Date().toISOString()
      },
      metadata: {
        ...(control.mapping ? { a2a: control.mapping } : {}),
        a2aPending: null,
        ...(options.metadata ?? {})
      }
    })
  )
}

/** Publish a canceled terminal status and clear any pending metadata. */
export function publishCanceled(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  mapping: A2aTaskMapping | null = control.mapping
): Promise<void> {
  control.lastPublishedState = 'canceled'
  control.eventBus = eventBus
  return emitEvent(
    control,
    AgentEvent.statusUpdate({
      taskId: control.taskId,
      contextId: control.contextId,
      status: {
        state: SdkTaskState.TASK_STATE_CANCELED,
        message: statusMessage({
          taskId: control.taskId,
          contextId: control.contextId,
          text: 'Task canceled.'
        }),
        timestamp: new Date().toISOString()
      },
      metadata: {
        ...(mapping ? { a2a: mapping } : {}),
        a2aPending: null
      }
    })
  )
}

/**
 * When to use: a room task started or resumed and the SDK task should report
 * working without duplicating an already published working status.
 */
export async function publishWorking(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  force = false
): Promise<void> {
  if (control.terminal) return
  if (!force && control.lastPublishedState === 'working') return
  await publishStatus(eventBus, control, { state: 'working' })
}

/** Publish a non-completed terminal state and mark the task terminal. */
export async function finishWithState(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  state: 'failed' | 'canceled' | 'rejected',
  message: string
): Promise<void> {
  await publishStatus(eventBus, control, { state, message })
  control.terminal = true
}

/** Publish every room artifact followed by the completed status. */
export async function publishCompleted(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  roomTask: RoomTask
): Promise<void> {
  for (const artifact of roomTask.artifacts) {
    await emitEvent(
      control,
      AgentEvent.artifactUpdate({
        taskId: control.taskId,
        contextId: control.contextId,
        artifact: toSdkArtifact(artifact),
        append: false,
        lastChunk: true,
        metadata: control.mapping ? { a2a: control.mapping } : {}
      })
    )
  }
  const summary = artifactSummary(roomTask.artifacts) || 'Completed.'
  await publishStatus(eventBus, control, { state: 'completed', message: summary })
  control.terminal = true
}

/**
 * When to use: an owned approval or question is pending and the A2A task must
 * switch to input-required with enough metadata to answer it later.
 */
export async function publishInputRequired(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  pending: OwnedPendingRequest
): Promise<void> {
  const text =
    pending.kind === 'approval'
      ? [pending.title, pending.detail].filter(Boolean).join('\n')
      : [
          pending.prompt,
          ...(pending.options?.length ? [`Options: ${pending.options.join(', ')}`] : [])
        ].join('\n')
  const pendingMeta =
    pending.kind === 'approval'
      ? {
          kind: 'approval',
          id: pending.id,
          title: pending.title,
          handle: pending.handle,
          ...(pending.detail ? { detail: pending.detail } : {})
        }
      : {
          kind: 'question',
          id: pending.id,
          prompt: pending.prompt,
          handle: pending.handle,
          ...(pending.options ? { options: pending.options } : {})
        }
  control.pendingKey = pendingKey(pending, pending.handle)
  await publishStatus(eventBus, control, {
    state: 'input-required',
    message: text || 'Input required.',
    metadata: { a2aPending: pendingMeta }
  })
}

/** Publish an execution failure unless the task already terminated or canceled. */
export async function publishExecutionFailure(
  eventBus: ExecutionEventBus,
  control: TaskControl,
  error: unknown
): Promise<void> {
  if (control.terminal || control.canceled) return
  if (!control.taskEventPublished) {
    await publishTaskEvent(eventBus, control, 'submitted')
  }
  const message = error instanceof Error ? error.message : String(error)
  await publishStatus(eventBus, control, {
    state: 'failed',
    message: message || 'Task failed'
  })
  control.terminal = true
}
