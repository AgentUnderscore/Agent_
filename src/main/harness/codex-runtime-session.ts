import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  Receipt,
  RuntimeInput,
  RuntimeInputMode,
  RuntimeResponse,
  RuntimeSession
} from '../../shared/harness/runtime'
import {
  CodexAppServer,
  type CodexAppServerOptions,
  type CodexNotification
} from './codex-app-server'
import { CodexEventMapper } from './codex-event-map'
import { CodexRequestBroker } from './codex-request-broker'
import { buildDelegateDynamicTool, type DelegateSessionPort } from './delegate-tools'
import { RuntimeEventQueue } from './runtime-event-queue'

const FAST_SERVICE_TIER = 'priority'

type ApprovalPolicy = 'untrusted' | 'on-request' | 'never'
type SandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'

/** Options for opening one Codex thread session. */
export interface CodexSessionOptions {
  id: string
  workspacePath: string
  nativeRef?: string
  model?: string
  reasoningEffort?: string
  fastMode?: boolean
  delegate?: DelegateSessionPort
  now?: () => number
  idFactory?: () => string
  appServer?: CodexAppServerOptions
  approvalPolicy?: ApprovalPolicy
  sandbox?: SandboxMode
}

interface ThreadOpenResult {
  thread?: { id?: string }
}

interface TurnStartResult {
  turn?: { id?: string }
}

interface SessionState {
  id: string
  nativeRef: string
  server: CodexAppServer
  queue: RuntimeEventQueue
  mapper: CodexEventMapper
  broker: CodexRequestBroker
  options: CodexSessionOptions
  now: () => number
  idFactory: () => string
  unsubscribers: Array<() => void>
  activeTurnId: string | null
  busy: boolean
  closed: boolean
  queued: RuntimeInput[]
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function rejected(
  commandId: string,
  mode: Receipt['mode'],
  attemptId: string,
  reason: string
): Receipt {
  return { commandId, status: 'rejected', mode, attemptId, reason }
}

function localPathOf(uri: string): string | null {
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri)
    } catch {
      return null
    }
  }
  return /^([a-zA-Z]:[\\/]|\/)/.test(uri) ? uri : null
}

function filePartInput(
  part: Extract<NonNullable<RuntimeInput['parts']>[number], { kind: 'file' }>
): unknown {
  if (part.mimeType?.startsWith('image/')) {
    const local = localPathOf(part.uri)
    if (local) return { type: 'localImage', path: local }
    return { type: 'image', url: part.uri }
  }
  return {
    type: 'text',
    text: `Attached file: ${part.uri}${part.name ? ` (${part.name})` : ''}`,
    text_elements: []
  }
}

function toUserInput(input: RuntimeInput): unknown[] {
  const items: unknown[] = []
  if (input.text) items.push({ type: 'text', text: input.text, text_elements: [] })
  for (const part of input.parts ?? []) {
    if (part.kind === 'file') items.push(filePartInput(part))
    else if (part.kind === 'data') {
      items.push({ type: 'text', text: JSON.stringify(part.data), text_elements: [] })
    } else if (part.kind === 'text' && !input.text.trim() && part.text) {
      items.push({ type: 'text', text: part.text, text_elements: [] })
    }
  }
  if (items.length === 0) items.push({ type: 'text', text: input.text, text_elements: [] })
  return items
}

function baseThreadParams(options: CodexSessionOptions): Record<string, unknown> {
  return {
    cwd: options.workspacePath,
    approvalPolicy: options.approvalPolicy ?? 'on-request',
    sandbox: options.sandbox ?? 'workspace-write',
    ...(options.model ? { model: options.model } : {}),
    ...(options.fastMode ? { serviceTier: FAST_SERVICE_TIER } : {})
  }
}

function turnParams(state: SessionState, input: RuntimeInput): Record<string, unknown> {
  const { options } = state
  const messageId =
    typeof input.metadata?.messageId === 'string' ? input.metadata.messageId : undefined
  return {
    threadId: state.nativeRef,
    input: toUserInput(input),
    ...(options.model ? { model: options.model } : {}),
    ...(options.reasoningEffort ? { effort: options.reasoningEffort } : {}),
    ...(options.fastMode ? { serviceTier: FAST_SERVICE_TIER } : {}),
    ...(messageId ? { clientUserMessageId: messageId } : {})
  }
}

function isResumeUnavailable(error: unknown): boolean {
  return /not found|no rollout|does not exist|failed to load|unknown thread/i.test(messageOf(error))
}

async function openThread(server: CodexAppServer, options: CodexSessionOptions): Promise<string> {
  const existing = options.nativeRef?.trim()
  if (existing) {
    try {
      const resumed = await server.request<ThreadOpenResult>('thread/resume', {
        threadId: existing,
        ...baseThreadParams(options)
      })
      if (resumed.thread?.id) return resumed.thread.id
      return existing
    } catch (error) {
      if (!isResumeUnavailable(error)) throw error
    }
  }
  const dynamicTools = options.delegate ? [buildDelegateDynamicTool()] : []
  const started = await server.request<ThreadOpenResult>('thread/start', {
    ...baseThreadParams(options),
    ephemeral: false,
    ...(dynamicTools.length > 0 ? { dynamicTools } : {})
  })
  const id = started.thread?.id
  if (!id) throw new Error('Codex app-server did not return a thread id')
  return id
}

async function startTurn(state: SessionState, input: RuntimeInput): Promise<TurnStartResult> {
  return state.server.request<TurnStartResult>('turn/start', turnParams(state, input))
}

async function drainQueued(state: SessionState): Promise<void> {
  while (!state.closed && !state.busy && !state.activeTurnId && state.queued.length > 0) {
    const input = state.queued.shift()!
    state.busy = true
    try {
      const result = await startTurn(state, input)
      state.activeTurnId = result.turn?.id ?? state.idFactory()
      return
    } catch (error) {
      state.busy = false
      const turnId = `queued-${state.idFactory()}`
      const at = state.now()
      state.queue.push({ sessionId: state.id, turnId, at, type: 'turn.started', input: input.text })
      state.queue.push({
        sessionId: state.id,
        turnId,
        at,
        type: 'error',
        message: messageOf(error),
        code: 'queue.start.failed'
      })
      state.queue.push({ sessionId: state.id, turnId, at, type: 'turn.ended', outcome: 'failed' })
    }
  }
}

function handleNotification(state: SessionState, notification: CodexNotification): void {
  const events = state.mapper.map(notification)
  for (const event of events) {
    if (event.type === 'turn.started') {
      state.activeTurnId = event.turnId
      state.busy = true
    }
    state.queue.push(event)
    if (event.type === 'turn.ended') {
      if (state.activeTurnId === event.turnId) state.activeTurnId = null
      state.busy = false
      void drainQueued(state)
    }
  }
}

function handleServerExit(state: SessionState, error: Error | null): void {
  if (state.closed) return
  const at = state.now()
  const message = error?.message ?? 'Codex app-server exited'
  const turnId = state.activeTurnId
  if (turnId) {
    const event: RuntimeEvent = {
      sessionId: state.id,
      turnId,
      at,
      type: 'error',
      message,
      code: 'process.exit'
    }
    state.queue.push(event)
    const ended: RuntimeEvent = {
      sessionId: state.id,
      turnId,
      at,
      type: 'turn.ended',
      outcome: 'failed'
    }
    state.queue.push(ended)
  } else {
    state.queue.push({ sessionId: state.id, at, type: 'error', message, code: 'process.exit' })
  }
  state.activeTurnId = null
  state.busy = false
  state.queued = []
  state.broker.cancelPending()
  state.queue.end()
}

async function sendInput(
  state: SessionState,
  input: RuntimeInput,
  mode: RuntimeInputMode
): Promise<Receipt> {
  const commandId = state.idFactory()
  if (state.closed) return rejected(commandId, mode, state.nativeRef, 'Session is closed')
  if (state.busy) {
    if (mode === 'steer' && state.activeTurnId) {
      try {
        await state.server.request('turn/steer', {
          threadId: state.nativeRef,
          expectedTurnId: state.activeTurnId,
          input: toUserInput(input)
        })
        return {
          commandId,
          status: 'accepted',
          mode: 'steer',
          attemptId: state.activeTurnId
        }
      } catch (error) {
        return rejected(commandId, 'steer', state.activeTurnId, messageOf(error))
      }
    }
    if (mode === 'steer') {
      return rejected(commandId, 'steer', state.activeTurnId ?? state.nativeRef, 'Turn is starting')
    }
    state.queued.push(input)
    return {
      commandId,
      status: 'queued',
      mode: 'queue',
      attemptId: state.activeTurnId ?? state.nativeRef
    }
  }
  state.busy = true
  try {
    const result = await startTurn(state, input)
    const turnId = result.turn?.id
    if (turnId) state.activeTurnId = turnId
    if (!turnId) state.busy = false
    return {
      commandId,
      status: 'accepted',
      mode,
      attemptId: turnId ?? commandId
    }
  } catch (error) {
    state.busy = false
    return rejected(commandId, mode, state.activeTurnId ?? state.nativeRef, messageOf(error))
  }
}

async function interruptTurn(state: SessionState, mode: 'interrupt' | 'cancel'): Promise<Receipt> {
  const commandId = state.idFactory()
  if (state.closed) return rejected(commandId, mode, state.nativeRef, 'Session is closed')
  const turnId = state.activeTurnId
  if (!turnId) return rejected(commandId, mode, state.nativeRef, 'No active turn')
  try {
    await state.server.request('turn/interrupt', { threadId: state.nativeRef, turnId })
    state.broker.cancelPending()
    if (mode === 'cancel') state.queued = []
    return { commandId, status: 'accepted', mode, attemptId: turnId }
  } catch (error) {
    return rejected(commandId, mode, turnId, messageOf(error))
  }
}

async function respondToRequest(state: SessionState, response: RuntimeResponse): Promise<Receipt> {
  const commandId = state.idFactory()
  if (state.closed) {
    return rejected(commandId, 'respond', state.nativeRef, 'Session is closed')
  }
  const result = state.broker.respond(response)
  const attemptId = result.turnId ?? state.activeTurnId ?? state.nativeRef
  if (!result.accepted) {
    return rejected(commandId, 'respond', attemptId, result.reason ?? 'Response was rejected')
  }
  return { commandId, status: 'accepted', mode: 'respond', attemptId }
}

async function closeSession(state: SessionState): Promise<void> {
  if (state.closed) return
  state.closed = true
  state.busy = false
  state.activeTurnId = null
  state.queued = []
  for (const unsubscribe of state.unsubscribers.splice(0)) unsubscribe()
  state.broker.cancelPending()
  state.queue.end()
  await state.server.dispose()
}

/**
 * When to use: a peer-room participant runs on Codex. Owns one app-server
 * process and thread, streams normalized events, supports steer, queued input,
 * approvals, questions, dynamic `delegate` tool calls, interrupt/cancel and
 * true thread resume by persisted thread id.
 */
export class CodexRuntimeSession implements RuntimeSession {
  readonly id: string
  readonly nativeRef: string
  private readonly state: SessionState

  private constructor(options: CodexSessionOptions, server: CodexAppServer, nativeRef: string) {
    this.id = options.id
    this.nativeRef = nativeRef
    const queue = new RuntimeEventQueue()
    const now = options.now ?? Date.now
    const idFactory = options.idFactory ?? randomUUID
    const broker = new CodexRequestBroker({
      sessionId: options.id,
      threadId: () => nativeRef,
      now,
      idFactory,
      emit: (event) => queue.push(event),
      ...(options.delegate ? { delegate: options.delegate } : {})
    })
    const state: SessionState = {
      id: options.id,
      nativeRef,
      server,
      queue,
      mapper: new CodexEventMapper(options.id, now),
      broker,
      options,
      now,
      idFactory,
      unsubscribers: [],
      activeTurnId: null,
      busy: false,
      closed: false,
      queued: []
    }
    this.state = state
    state.unsubscribers.push(
      server.onNotification((notification) => handleNotification(state, notification)),
      server.onExit((error) => handleServerExit(state, error))
    )
    server.onServerRequest((method, params) => state.broker.handle(method, params))
  }

  /** Spawn app-server, initialize, then create or resume the thread. */
  static async open(options: CodexSessionOptions): Promise<CodexRuntimeSession> {
    const server = new CodexAppServer(options.appServer ?? {})
    try {
      await server.initialize()
      const nativeRef = await openThread(server, options)
      return new CodexRuntimeSession(options, server, nativeRef)
    } catch (error) {
      await server.dispose().catch(() => undefined)
      throw error
    }
  }

  /** Start a turn, steer the active turn, or queue input locally while busy. */
  send(input: RuntimeInput, mode: RuntimeInputMode): Promise<Receipt> {
    return sendInput(this.state, input, mode)
  }

  /** Interrupt the active Codex turn while keeping queued input. */
  interrupt(): Promise<Receipt> {
    return interruptTurn(this.state, 'interrupt')
  }

  /** Interrupt the active Codex turn and drop queued input. */
  cancel(): Promise<Receipt> {
    return interruptTurn(this.state, 'cancel')
  }

  /** Answer a pending approval or clarifying question. */
  respond(response: RuntimeResponse): Promise<Receipt> {
    return respondToRequest(this.state, response)
  }

  /** Stream normalized runtime events until the session closes or exits. */
  events(): AsyncIterable<RuntimeEvent> {
    return this.state.queue.iterate()
  }

  /** End the stream, cancel pending requests and kill the app-server tree. */
  close(): Promise<void> {
    return closeSession(this.state)
  }
}
