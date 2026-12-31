import type { PromptResponse } from '@agentclientprotocol/sdk'
import type { RuntimeTurnOutcome } from '../../shared/harness/events'
import type { Receipt, RuntimeInput, RuntimeInputMode } from '../../shared/harness/runtime'
import { usageFromPromptResponse } from './acp-config'
import type { AcpSessionState } from './acp-session-state'
import { promptBlocks, promptOutcome } from './acp-session-prompt'
import { withTimeout } from './with-timeout'
import { messageOf } from './records'
import {
  acceptedReceipt,
  beginCommand,
  beginTurnRecord,
  endTurnRecord,
  interruptSession,
  rejected
} from './runtime-commands'

/** End the event stream, fail an active turn and cancel requests when the agent exits. */
export function handleTransportExit(state: AcpSessionState, error: Error | null): void {
  if (state.closed) return
  const at = state.now()
  const message = error ? messageOf(error) : 'ACP agent exited'
  const turnId = state.turnId
  state.closed = true
  state.queue.push({
    sessionId: state.id,
    at,
    ...(turnId ? { turnId } : {}),
    type: 'error',
    message,
    code: 'process.exit'
  })
  if (turnId) {
    state.queue.push({
      sessionId: state.id,
      turnId,
      at,
      type: 'turn.ended',
      outcome: 'failed'
    })
  }
  state.turnId = null
  state.interruptMode = null
  state.queued = []
  state.broker.cancelPending()
  state.queue.end()
  void state.hostBridge?.close().catch(() => undefined)
}

function drainQueued(state: AcpSessionState): void {
  if (state.closed || state.turnId || state.queued.length === 0) return
  const input = state.queued.shift()!
  startTurn(state, input, state.idFactory())
}

function finishTurn(state: AcpSessionState, turnId: string, outcome: RuntimeTurnOutcome): void {
  state.broker.cancelPending()
  endTurnRecord(state, turnId, outcome)
  drainQueued(state)
}

async function runPrompt(
  state: AcpSessionState,
  input: RuntimeInput,
  turnId: string
): Promise<void> {
  try {
    const response = await state.transport.connection.agent.request<PromptResponse>(
      state.sdk.methods.agent.session.prompt as string,
      { sessionId: state.nativeRef, prompt: promptBlocks(input) }
    )
    if (state.closed || state.turnId !== turnId) return
    const usage = usageFromPromptResponse(response)
    if (usage) {
      state.queue.push({
        sessionId: state.id,
        turnId,
        at: state.now(),
        type: 'usage',
        ...usage
      })
    }
    const stopReason = String(response.stopReason)
    if (stopReason === 'refusal') {
      state.queue.push({
        sessionId: state.id,
        turnId,
        at: state.now(),
        type: 'error',
        message: 'ACP agent refused the request',
        code: 'acp.refusal'
      })
      finishTurn(state, turnId, 'failed')
      return
    }
    finishTurn(state, turnId, promptOutcome(state.interruptMode, stopReason))
  } catch (error) {
    if (state.closed || state.turnId !== turnId) return
    const mode = state.interruptMode
    if (!mode) {
      state.queue.push({
        sessionId: state.id,
        turnId,
        at: state.now(),
        type: 'error',
        message: messageOf(error),
        code: 'acp.prompt'
      })
    }
    finishTurn(
      state,
      turnId,
      mode === 'cancel' ? 'canceled' : mode === 'interrupt' ? 'interrupted' : 'failed'
    )
  }
}

function startTurn(state: AcpSessionState, input: RuntimeInput, turnId: string): void {
  beginTurnRecord(state, turnId, input)
  void runPrompt(state, input, turnId)
}

/** Accept input as a new turn or queue it while an ACP turn is active. */
export function sendInput(
  state: AcpSessionState,
  input: RuntimeInput,
  mode: RuntimeInputMode
): Promise<Receipt> {
  const { commandId, rejection } = beginCommand(state, mode)
  if (rejection) return Promise.resolve(rejection)
  if (state.turnId) {
    if (mode === 'steer') {
      return Promise.resolve(
        rejected(
          commandId,
          'steer',
          state.turnId,
          'ACP does not support steering input during a turn'
        )
      )
    }
    state.queued.push(input)
    return Promise.resolve({
      commandId,
      status: 'queued',
      mode: 'queue',
      attemptId: state.turnId
    })
  }
  const turnId = state.idFactory()
  startTurn(state, input, turnId)
  return Promise.resolve(acceptedReceipt(commandId, mode, turnId))
}

/** Send ACP session/cancel and settle pending permission requests. */
export function interruptTurn(
  state: AcpSessionState,
  mode: 'interrupt' | 'cancel'
): Promise<Receipt> {
  return interruptSession(state, mode, () =>
    state.transport.connection.agent.notify(state.sdk.methods.agent.session.cancel, {
      sessionId: state.nativeRef
    })
  )
}

/** Close the ACP session, process tree and host MCP bridge once. */
export function closeSession(state: AcpSessionState): Promise<void> {
  if (state.closePromise) return state.closePromise
  state.closed = true
  state.queued = []
  state.turnId = null
  state.interruptMode = null
  state.broker.cancelPending()
  state.queue.end()
  state.closePromise = (async () => {
    const transport = state.transport
    if (transport && state.closeSupported && state.nativeRef) {
      try {
        await withTimeout(
          transport.connection.agent.request(state.sdk.methods.agent.session.close as string, {
            sessionId: state.nativeRef
          }),
          1000,
          'ACP session/close timed out'
        )
      } catch {
        // The agent may have exited or already closed the session.
      }
    }
    await transport?.close().catch(() => undefined)
    await state.hostBridge?.close().catch(() => undefined)
  })()
  return state.closePromise
}
