import { Role, type SendMessageRequest, type StreamResponse } from '@a2a-js/sdk'
import type { Task as SdkTask, TaskStatus as SdkTaskStatus } from '@a2a-js/sdk'
import { abortableDelay } from '../abortable-delay'
import {
  applyArtifactUpdate,
  isSdkTask,
  isTerminalA2aState,
  mapA2aState,
  sdkMessageText,
  type A2aTaskState
} from './remote-a2a-messages'
import type { A2aSessionState, A2aTurnState } from './remote-a2a-session-state'

function buildSendRequest(
  state: A2aSessionState,
  text: string,
  taskId: string | null
): SendMessageRequest {
  return {
    tenant: '',
    message: {
      messageId: state.idFactory(),
      contextId: state.contextId,
      taskId: taskId ?? '',
      role: Role.ROLE_USER,
      parts: [
        {
          content: { $case: 'text', value: text },
          metadata: undefined,
          filename: '',
          mediaType: 'text/plain'
        }
      ],
      metadata: undefined,
      extensions: [],
      referenceTaskIds: []
    },
    configuration: undefined,
    metadata: undefined
  }
}

function statusDiagnostic(
  state: A2aSessionState,
  turn: A2aTurnState,
  taskId: string | null,
  contextId: string,
  status: A2aTaskState,
  text: string
): void {
  state.queue.push({
    sessionId: state.id,
    turnId: turn.turnId,
    at: state.now(),
    type: 'diagnostics',
    level: status === 'failed' || status === 'rejected' ? 'error' : 'info',
    message: text ? `${status}: ${text}` : status,
    code: 'a2a.status',
    native: { a2a: { taskId: taskId ?? turn.taskId, contextId, state: status } }
  })
}

function applyStatus(
  state: A2aSessionState,
  turn: A2aTurnState,
  taskId: string | null,
  contextId: string,
  status: SdkTaskStatus | undefined,
  metadata: Record<string, unknown> | undefined
): void {
  if (taskId) turn.taskId = taskId
  if (!status) return
  const next = mapA2aState(status.state)
  const text = sdkMessageText(status.message)
  const changed = turn.lastState !== next
  turn.lastState = next
  turn.lastStatusText = text
  turn.interrupted = next === 'input-required' ? { text, ...(metadata ? { metadata } : {}) } : null
  if (changed) statusDiagnostic(state, turn, taskId, contextId, next, text)
}

function applyTaskSnapshot(state: A2aSessionState, turn: A2aTurnState, task: SdkTask): void {
  if (Array.isArray(task.artifacts) && task.artifacts.length > 0) {
    turn.artifacts.clear()
    task.artifacts.forEach((artifact, index) => {
      const id = artifact.artifactId || `artifact-${index + 1}`
      turn.artifacts.set(id, { ...artifact, artifactId: id })
    })
  }
  applyStatus(state, turn, task.id, task.contextId, task.status, task.metadata)
}

function applyStreamResponse(
  state: A2aSessionState,
  turn: A2aTurnState,
  response: StreamResponse
): void {
  const payload = response.payload
  if (!payload) return
  switch (payload.$case) {
    case 'task':
      applyTaskSnapshot(state, turn, payload.value)
      return
    case 'statusUpdate':
      applyStatus(
        state,
        turn,
        payload.value.taskId,
        payload.value.contextId,
        payload.value.status,
        payload.value.metadata
      )
      return
    case 'artifactUpdate':
      if (payload.value.taskId) turn.taskId = payload.value.taskId
      applyArtifactUpdate(turn.artifacts, payload.value)
      return
    case 'message':
      turn.directMessageText = sdkMessageText(payload.value)
      return
  }
}

function hasPendingMetadata(metadata: Record<string, unknown> | undefined): boolean {
  const pending = metadata?.a2aPending
  return Boolean(
    pending &&
    typeof pending === 'object' &&
    typeof (pending as { kind?: unknown }).kind === 'string' &&
    typeof (pending as { id?: unknown }).id === 'string'
  )
}

function shouldStopExchange(turn: A2aTurnState): boolean {
  const status = turn.lastState
  if (status === 'auth-required') return true
  if (status === 'input-required') {
    // A follow-up stream may replay the prior input-required snapshot with no
    // message or pending metadata before it answers and continues. Only stop
    // when the interrupted status carries a prompt to answer.
    return Boolean(turn.lastStatusText) || hasPendingMetadata(turn.interrupted?.metadata)
  }
  if (status && isTerminalA2aState(status)) return true
  return !status && Boolean(turn.directMessageText) && !turn.taskId
}

async function consumeStream(
  state: A2aSessionState,
  turn: A2aTurnState,
  stream: AsyncIterable<StreamResponse>
): Promise<void> {
  for await (const response of stream) {
    if (state.closed || turn.finished || turn.abort.signal.aborted) return
    applyStreamResponse(state, turn, response)
    if (shouldStopExchange(turn)) return
  }
}

async function resubscribe(state: A2aSessionState, turn: A2aTurnState): Promise<boolean> {
  const id = turn.taskId
  if (!id) return false
  try {
    await consumeStream(
      state,
      turn,
      state.client.resubscribeTask({ tenant: '', id }, { signal: turn.abort.signal })
    )
    return true
  } catch (error) {
    if (state.closed || turn.finished || turn.abort.signal.aborted) return true
    throw error
  }
}

/**
 * When to use: one A2A turn needs to send its message and stream (or block on)
 * the remote task, reconnecting with SubscribeToTask when the stream drops.
 */
export async function runExchange(
  state: A2aSessionState,
  turn: A2aTurnState,
  text: string,
  taskId: string | null
): Promise<void> {
  const request = buildSendRequest(state, text, taskId)
  if (state.client.card.capabilities?.streaming) {
    try {
      await consumeStream(
        state,
        turn,
        state.client.sendMessageStream(request, { signal: turn.abort.signal })
      )
    } catch (error) {
      if (state.closed || turn.finished || turn.abort.signal.aborted) return
      if (!(await resubscribe(state, turn))) throw error
    }
    return
  }
  const result = await state.client.sendMessage(request, { signal: turn.abort.signal })
  if (isSdkTask(result)) applyTaskSnapshot(state, turn, result)
  else {
    turn.directMessageText = sdkMessageText(result)
    turn.lastState = null
  }
}

/**
 * When to use: a blocking SendMessage or a short stream returned while the
 * remote task is still working; poll GetTask until it settles or is aborted.
 */
export async function pollTask(state: A2aSessionState, turn: A2aTurnState): Promise<void> {
  const id = turn.taskId
  if (!id) return
  while (
    !state.closed &&
    !turn.finished &&
    !turn.abort.signal.aborted &&
    !shouldStopExchange(turn)
  ) {
    await abortableDelay(state.pollIntervalMs, turn.abort.signal)
    if (state.closed || turn.finished || turn.abort.signal.aborted) return
    const task = await state.client.getTask({ tenant: '', id }, { signal: turn.abort.signal })
    applyTaskSnapshot(state, turn, task)
  }
}
