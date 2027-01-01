import type { RuntimeTurnOutcome } from '../../shared/harness/events'
import type {
  Receipt,
  RuntimeInput,
  RuntimeInputMode,
  RuntimeResponse
} from '../../shared/harness/runtime'
import { messageOf } from './records'
import {
  artifactsText,
  pendingPromptFromStatus,
  type A2aPendingPrompt
} from './remote-a2a-messages'
import { pollTask, runExchange } from './remote-a2a-exchange'
import type { A2aSessionState, A2aTurnState } from './remote-a2a-session-state'
import { newA2aTurn } from './remote-a2a-session-state'
import { acceptedReceipt, rejected } from './runtime-commands'
import { withTimeout } from './with-timeout'

function emitPrompt(state: A2aSessionState, turn: A2aTurnState, prompt: A2aPendingPrompt): void {
  if (prompt.kind === 'approval') {
    state.queue.push({
      sessionId: state.id,
      turnId: turn.turnId,
      at: state.now(),
      type: 'approval.requested',
      approvalId: prompt.id,
      title: prompt.title ?? 'Approval required',
      ...(prompt.detail ? { detail: prompt.detail } : {})
    })
    return
  }
  state.queue.push({
    sessionId: state.id,
    turnId: turn.turnId,
    at: state.now(),
    type: 'question.requested',
    questionId: prompt.id,
    prompt: prompt.prompt ?? 'Input required.',
    ...(prompt.options ? { options: prompt.options } : {})
  })
}

function awaitPrompt(turn: A2aTurnState, prompt: A2aPendingPrompt): Promise<string | null> {
  return new Promise((resolve) => {
    turn.pending = { prompt, resolve }
  })
}

function emitFinalText(state: A2aSessionState, turn: A2aTurnState, text: string): void {
  if (!text) return
  state.queue.push({
    sessionId: state.id,
    turnId: turn.turnId,
    at: state.now(),
    type: 'text.delta',
    delta: text
  })
}

function emitError(
  state: A2aSessionState,
  turn: A2aTurnState,
  message: string,
  code: string
): void {
  state.queue.push({
    sessionId: state.id,
    turnId: turn.turnId,
    at: state.now(),
    type: 'error',
    message,
    code,
    fatal: true
  })
}

function drainQueue(state: A2aSessionState): void {
  if (state.closed || state.turn || state.queued.length === 0) return
  const input = state.queued.shift()!
  startA2aTurn(state, input)
}

/** Emit turn.ended once, clear the active turn and start queued input. */
export function finalizeA2aTurn(
  state: A2aSessionState,
  turn: A2aTurnState,
  outcome: RuntimeTurnOutcome
): void {
  if (turn.finished) return
  turn.finished = true
  turn.abort.abort()
  const pending = turn.pending
  turn.pending = null
  pending?.resolve(null)
  if (state.turn === turn) state.turn = null
  state.queue.push({
    sessionId: state.id,
    turnId: turn.turnId,
    at: state.now(),
    type: 'turn.ended',
    outcome
  })
  drainQueue(state)
}

function completionText(turn: A2aTurnState): string {
  return (
    artifactsText(turn.artifacts.values()) ||
    turn.lastStatusText ||
    turn.directMessageText ||
    'Completed.'
  )
}

async function settleTurn(state: A2aSessionState, turn: A2aTurnState): Promise<void> {
  const status = turn.lastState
  if (status === 'auth-required') {
    emitError(
      state,
      turn,
      turn.lastStatusText || 'Remote A2A agent requires authentication',
      'a2a.auth-required'
    )
    finalizeA2aTurn(state, turn, 'failed')
    return
  }
  if (status === 'completed') {
    emitFinalText(state, turn, completionText(turn))
    finalizeA2aTurn(state, turn, 'completed')
    return
  }
  if (status === 'failed' || status === 'rejected') {
    emitError(
      state,
      turn,
      turn.lastStatusText ||
        (status === 'rejected' ? 'Remote A2A task was rejected.' : 'Remote A2A task failed.'),
      `a2a.${status}`
    )
    finalizeA2aTurn(state, turn, 'failed')
    return
  }
  if (status === 'canceled') {
    finalizeA2aTurn(state, turn, 'canceled')
    return
  }
  if (turn.directMessageText && !turn.taskId) {
    emitFinalText(state, turn, turn.directMessageText)
    finalizeA2aTurn(state, turn, 'completed')
  }
}

async function runTurn(
  state: A2aSessionState,
  turn: A2aTurnState,
  input: RuntimeInput
): Promise<void> {
  try {
    let text = input.text
    let taskId: string | null = null
    let send = true
    while (!state.closed && !turn.finished) {
      if (send) {
        turn.directMessageText = ''
        await runExchange(state, turn, text, taskId)
      }
      if (state.closed || turn.finished || turn.abort.signal.aborted) return
      if (turn.lastState === 'input-required') {
        turn.promptRound += 1
        const interrupted = turn.interrupted
        const prompt = pendingPromptFromStatus(
          interrupted?.metadata,
          interrupted?.text ?? '',
          `${turn.taskId ?? 'task'}:input:${turn.promptRound}`
        )
        emitPrompt(state, turn, prompt)
        const answer = await awaitPrompt(turn, prompt)
        if (state.closed || turn.finished) return
        if (turn.interruptMode !== null && turn.interruptGate) {
          await turn.interruptGate
          if (state.closed || turn.finished) return
        }
        if (answer === null) {
          finalizeA2aTurn(
            state,
            turn,
            turn.interruptMode === 'interrupt' ? 'interrupted' : 'canceled'
          )
          return
        }
        text = answer
        taskId = turn.taskId
        turn.interrupted = null
        turn.lastState = null
        turn.lastStatusText = ''
        send = true
        continue
      }
      if (
        turn.lastState === 'completed' ||
        turn.lastState === 'failed' ||
        turn.lastState === 'rejected' ||
        turn.lastState === 'canceled' ||
        turn.lastState === 'auth-required' ||
        (turn.directMessageText && !turn.taskId)
      ) {
        await settleTurn(state, turn)
        return
      }
      if (!turn.taskId) {
        if (!turn.directMessageText) {
          emitError(state, turn, 'Remote A2A agent returned no task or message.', 'a2a.empty')
          finalizeA2aTurn(state, turn, 'failed')
        }
        return
      }
      await pollTask(state, turn)
      if (state.closed || turn.finished || turn.abort.signal.aborted) return
      send = false
    }
  } catch (error) {
    if (state.closed || turn.finished) return
    if (turn.abort.signal.aborted && turn.interruptMode) {
      finalizeA2aTurn(state, turn, turn.interruptMode === 'cancel' ? 'canceled' : 'interrupted')
      return
    }
    emitError(state, turn, messageOf(error), 'a2a.request')
    finalizeA2aTurn(state, turn, 'failed')
  }
}

/** Start one turn synchronously (turn.started first) and run it asynchronously. */
export function startA2aTurn(
  state: A2aSessionState,
  input: RuntimeInput,
  turnId: string = state.idFactory()
): string {
  const turn = newA2aTurn(turnId)
  state.turn = turn
  state.queue.push({
    sessionId: state.id,
    turnId,
    at: state.now(),
    type: 'turn.started',
    input: input.text
  })
  void runTurn(state, turn, input)
  return turnId
}

/** Accept new input, queueing it behind an active remote task (no steer in A2A). */
export function sendA2aTurn(
  state: A2aSessionState,
  input: RuntimeInput,
  mode: RuntimeInputMode
): Receipt {
  const commandId = state.idFactory()
  if (state.closed) return rejected(commandId, mode, state.contextId, 'Session is closed')
  if (state.turn) {
    if (mode === 'steer') {
      return rejected(
        commandId,
        'steer',
        state.turn.turnId,
        'Remote A2A agents do not support steering input during a turn'
      )
    }
    state.queued.push(input)
    return {
      commandId,
      status: 'queued',
      mode: 'queue',
      attemptId: state.turn.turnId
    }
  }
  const turnId = startA2aTurn(state, input)
  return acceptedReceipt(commandId, mode, turnId)
}

/** Cancel the active remote A2A task and settle the local turn. */
export async function interruptA2aTurn(
  state: A2aSessionState,
  mode: 'interrupt' | 'cancel'
): Promise<Receipt> {
  const commandId = state.idFactory()
  if (state.closed) return rejected(commandId, mode, state.contextId, 'Session is closed')
  const turn = state.turn
  if (!turn) {
    if (mode === 'cancel') state.queued = []
    return rejected(commandId, mode, state.contextId, 'No active turn')
  }
  if (turn.interruptMode !== null) {
    return rejected(commandId, mode, turn.turnId, 'Turn cancellation is already in progress')
  }
  const previous = turn.interruptMode
  turn.interruptMode = mode
  let releaseInterrupt = (): void => undefined
  turn.interruptGate = new Promise<void>((resolve) => {
    releaseInterrupt = resolve
  })
  turn.releaseInterrupt = releaseInterrupt
  const finishInterrupt = (): void => {
    turn.interruptMode = previous
    turn.interruptGate = null
    turn.releaseInterrupt = null
    releaseInterrupt()
  }
  try {
    if (turn.taskId) {
      await withTimeout(
        state.client.cancelTask(
          { tenant: '', id: turn.taskId, metadata: undefined },
          { signal: turn.abort.signal }
        ),
        state.cancelTimeoutMs,
        'Remote A2A CancelTask timed out'
      )
    }
  } catch (error) {
    if (state.turn === turn && !turn.finished && turn.interruptMode === mode) {
      turn.interruptMode = previous
    }
    finishInterrupt()
    return rejected(commandId, mode, turn.turnId, messageOf(error))
  }
  if (state.turn === turn && !turn.finished) {
    turn.abort.abort()
    if (mode === 'cancel') state.queued = []
    const pending = turn.pending
    turn.pending = null
    pending?.resolve(null)
    finalizeA2aTurn(state, turn, mode === 'cancel' ? 'canceled' : 'interrupted')
  }
  finishInterrupt()
  return acceptedReceipt(commandId, mode, turn.turnId)
}

/** Answer the pending input-required prompt and send its text on the next exchange. */
export function respondA2aTurn(state: A2aSessionState, response: RuntimeResponse): Receipt {
  const commandId = state.idFactory()
  if (state.closed) return rejected(commandId, 'respond', state.contextId, 'Session is closed')
  const turn = state.turn
  if (turn?.interruptMode !== null && turn?.interruptMode !== undefined) {
    return rejected(commandId, 'respond', turn.turnId, 'Turn cancellation is in progress')
  }
  const pending = turn?.pending
  if (!turn || !pending) {
    return rejected(commandId, 'respond', turn?.turnId ?? state.contextId, 'No pending request')
  }
  const prompt = pending.prompt
  const matches =
    response.kind === prompt.kind &&
    (response.kind === 'approval'
      ? response.approvalId === prompt.id
      : response.questionId === prompt.id)
  if (!matches) {
    return rejected(
      commandId,
      'respond',
      turn.turnId,
      'Response does not match the pending request'
    )
  }
  turn.pending = null
  if (response.kind === 'approval') {
    state.queue.push({
      sessionId: state.id,
      turnId: turn.turnId,
      at: state.now(),
      type: 'approval.answered',
      approvalId: response.approvalId,
      decision: response.decision,
      ...(response.reason ? { reason: response.reason } : {})
    })
    pending.resolve(response.decision === 'approved' ? 'approve' : 'deny')
  } else {
    state.queue.push({
      sessionId: state.id,
      turnId: turn.turnId,
      at: state.now(),
      type: 'question.answered',
      questionId: response.questionId,
      answer: response.answer
    })
    pending.resolve(response.answer)
  }
  return acceptedReceipt(commandId, 'respond', turn.turnId)
}
