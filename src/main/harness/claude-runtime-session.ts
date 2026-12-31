import { randomUUID } from 'node:crypto'
import type { spawn } from 'node:child_process'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  Receipt,
  RuntimeInput,
  RuntimeInputMode,
  RuntimeResponse,
  RuntimeSession
} from '../../shared/harness/runtime'
import { ClaudeEventMapper } from './claude-event-map'
import { buildClaudeMcpServers } from './claude-host-tools'
import {
  awaitClaudeInitialization,
  ClaudeInputQueue,
  closeClaudeQuery,
  createClaudeProcessSpawner,
  createClaudeUserMessage
} from './claude-process'
import { ClaudeRequestBroker } from './claude-request-broker'
import type {
  ClaudePermissionDecision,
  ClaudeQuery,
  ClaudeQueryOptions,
  ClaudeSdk,
  ClaudeSdkMessage
} from './claude-sdk'
import type { HostToolRegistry } from './host-tools'
import { messageOf, safeCliArg } from './records'
import {
  acceptedReceipt,
  beginCommand,
  delay,
  rejected,
  respondToSession
} from './runtime-commands'
import { RuntimeEventQueue } from './runtime-event-queue'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EFFORT_LEVELS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])
const DEFAULT_DISPOSE_TIMEOUT_MS = 2500

/** Permission modes the Claude adapter exposes; bypass modes stay hidden. */
export const CLAUDE_MODES = ['default', 'acceptEdits', 'plan'] as const
/** One permission mode value accepted by the Claude permission-mode option. */
export type ClaudePermissionMode = (typeof CLAUDE_MODES)[number]

/** Options for opening one Claude runtime session. */
export interface ClaudeSessionOptions {
  id: string
  workspacePath: string
  executablePath: string
  sdk: ClaudeSdk
  nativeRef?: string
  forkFrom?: string
  nativeSessionId?: string
  model?: string
  reasoningEffort?: string
  fastMode?: boolean
  mode?: string
  hostTools?: HostToolRegistry
  now?: () => number
  idFactory?: () => string
  spawn?: typeof spawn
  disposeTimeoutMs?: number
}

interface SessionState {
  id: string
  nativeRef: string
  options: ClaudeSessionOptions
  query: ClaudeQuery
  input: ClaudeInputQueue
  queue: RuntimeEventQueue
  mapper: ClaudeEventMapper
  broker: ClaudeRequestBroker
  abortController: AbortController
  now: () => number
  idFactory: () => string
  turnId: string | null
  interruptMode: 'interrupt' | 'cancel' | null
  queued: RuntimeInput[]
  closed: boolean
  consumerDone: boolean
  consumer: Promise<void>
  disposeTimeoutMs: number
  closePromise: Promise<void> | null
}

function isUuid(value: string | undefined): value is string {
  return Boolean(value && UUID_RE.test(value))
}

function normalizeMode(mode: string | undefined): ClaudePermissionMode {
  return mode === 'acceptEdits' || mode === 'plan' ? mode : 'default'
}

function normalizeEffort(effort: string | undefined): string | undefined {
  return effort && EFFORT_LEVELS.has(effort) ? effort : undefined
}

function normalizeModel(model: string | undefined): string | undefined {
  const safe = safeCliArg(model)
  return safe && safe !== 'default' ? safe : undefined
}

function resultInfo(message: ClaudeSdkMessage): {
  isResult: boolean
  subtype?: string
  success: boolean
} {
  const msg = message as unknown as Record<string, unknown>
  if (msg.type !== 'result') return { isResult: false, success: false }
  const subtype = typeof msg.subtype === 'string' ? msg.subtype : undefined
  return { isResult: true, subtype, success: subtype === 'success' && msg.is_error !== true }
}

function handleMessage(state: SessionState, message: ClaudeSdkMessage): void {
  if (state.closed) return
  const raw = message as unknown as Record<string, unknown>
  if (typeof raw.session_id === 'string' && raw.session_id) state.nativeRef = raw.session_id
  const info = resultInfo(message)
  if (!info.isResult) {
    for (const event of state.mapper.map(message)) state.queue.push(event)
    return
  }
  const mode = state.interruptMode
  for (const event of state.mapper.map(message, { interrupted: mode !== null })) {
    state.queue.push(event)
  }
  const turnId = state.turnId
  if (turnId) {
    const outcome =
      mode === 'cancel'
        ? 'canceled'
        : mode === 'interrupt'
          ? 'interrupted'
          : info.success
            ? 'completed'
            : 'failed'
    state.queue.push({
      sessionId: state.id,
      turnId,
      at: state.now(),
      type: 'turn.ended',
      outcome
    })
    state.turnId = null
    state.interruptMode = null
    state.mapper.endTurn()
    drainQueued(state)
  }
}

function handleStreamEnd(state: SessionState, error?: unknown): void {
  if (state.closed) return
  state.closed = true
  const at = state.now()
  const message = error
    ? messageOf(error)
    : 'Claude Code session ended unexpectedly.'
  const code = error ? 'claude.stream' : 'process.exit'
  state.queue.push({ sessionId: state.id, at, type: 'error', message, code })
  if (state.turnId) {
    state.queue.push({
      sessionId: state.id,
      turnId: state.turnId,
      at,
      type: 'turn.ended',
      outcome: 'failed'
    })
  }
  state.turnId = null
  state.queued = []
  state.broker.cancelPending()
  state.queue.end()
}

function startConsumer(state: SessionState): void {
  state.consumer = (async () => {
    try {
      for await (const message of state.query) handleMessage(state, message)
    } catch (error) {
      handleStreamEnd(state, error)
    } finally {
      state.consumerDone = true
      handleStreamEnd(state)
    }
  })()
}

function startTurn(state: SessionState, input: RuntimeInput, turnId: string): boolean {
  if (state.closed) return false
  const message = createClaudeUserMessage(input, state.nativeRef)
  if (!state.input.push(message)) return false
  state.turnId = turnId
  state.interruptMode = null
  state.mapper.beginTurn(turnId)
  state.queue.push({
    sessionId: state.id,
    turnId,
    at: state.now(),
    type: 'turn.started',
    input: input.text
  })
  return true
}

function drainQueued(state: SessionState): void {
  if (state.closed || state.turnId || state.queued.length === 0) return
  const input = state.queued.shift()!
  if (!startTurn(state, input, state.idFactory())) state.queued = []
}

function sendInput(
  state: SessionState,
  input: RuntimeInput,
  mode: RuntimeInputMode
): Receipt {
  const { commandId, rejection } = beginCommand(state, mode)
  if (rejection) return rejection
  if (state.turnId) {
    if (mode === 'steer') {
      const message = createClaudeUserMessage(input, state.nativeRef)
      if (!state.input.push(message)) {
        return rejected(commandId, 'steer', state.turnId, 'Session input is closed')
      }
      return acceptedReceipt(commandId, 'steer', state.turnId)
    }
    state.queued.push(input)
    return { commandId, status: 'queued', mode: 'queue', attemptId: state.turnId }
  }
  const turnId = state.idFactory()
  if (!startTurn(state, input, turnId)) {
    return rejected(commandId, mode, state.nativeRef, 'Session input is closed')
  }
  return acceptedReceipt(commandId, mode, turnId)
}

async function interruptTurn(
  state: SessionState,
  mode: 'interrupt' | 'cancel'
): Promise<Receipt> {
  const { commandId, rejection } = beginCommand(state, mode)
  if (rejection) return rejection
  const turnId = state.turnId
  if (!turnId) {
    if (mode === 'cancel') state.queued = []
    return rejected(commandId, mode, state.nativeRef, 'No active turn')
  }
  const previous = state.interruptMode
  state.interruptMode = mode
  try {
    await state.query.interrupt()
    if (state.turnId === turnId) {
      state.broker.cancelPending()
      if (mode === 'cancel') state.queued = []
    }
    return acceptedReceipt(commandId, mode, turnId)
  } catch (error) {
    if (state.turnId === turnId && state.interruptMode === mode) state.interruptMode = previous
    return rejected(commandId, mode, turnId, messageOf(error))
  }
}

function closeSession(state: SessionState): Promise<void> {
  if (state.closePromise) return state.closePromise
  state.closed = true
  state.queued = []
  state.turnId = null
  state.interruptMode = null
  state.broker.cancelPending()
  state.input.close()
  state.queue.end()
  try {
    state.query.close()
  } catch {
    // The query may already have ended; cleanup below still runs.
  }
  state.closePromise = (async () => {
    await Promise.race([state.consumer, delay(state.disposeTimeoutMs)])
    if (!state.consumerDone) {
      state.abortController.abort()
      await Promise.race([state.consumer, delay(1000)])
    }
  })()
  return state.closePromise
}

type ClaudeQueryParams = Parameters<ClaudeSdk['query']>[0]

function buildQueryOptions(
  options: ClaudeSessionOptions,
  broker: ClaudeRequestBroker,
  abortController: AbortController,
  input: ClaudeInputQueue,
  resumeId: string | undefined,
  fork: boolean,
  sessionIdOption: string | undefined
): ClaudeQueryParams {
  const mcpServers = options.hostTools
    ? buildClaudeMcpServers(options.sdk, options.hostTools, options.id)
    : {}
  const effort = normalizeEffort(options.reasoningEffort)
  const model = normalizeModel(options.model)
  const resume = safeCliArg(resumeId)
  const sessionId = isUuid(sessionIdOption) ? sessionIdOption : undefined
  return {
    prompt: input,
    options: {
      pathToClaudeCodeExecutable: options.executablePath,
      cwd: options.workspacePath,
      settingSources: [],
      permissionMode: normalizeMode(options.mode),
      includePartialMessages: true,
      forwardSubagentText: true,
      mcpServersDelivery: 'initialize',
      settingsDelivery: 'initialize',
      abortController,
      spawnClaudeCodeProcess: createClaudeProcessSpawner(options.spawn),
      canUseTool: (toolName, toolInput, context) =>
        broker.canUseTool(toolName, toolInput, context),
      ...(resume ? { resume } : {}),
      ...(fork ? { forkSession: true } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(model ? { model } : {}),
      ...(effort ? { effort: effort as ClaudeQueryOptions['effort'] } : {}),
      ...(options.fastMode ? { settings: { fastMode: true } } : {}),
      ...(Object.keys(mcpServers).length > 0
        ? { mcpServers: mcpServers as ClaudeQueryOptions['mcpServers'] }
        : {})
    }
  }
}

/**
 * When to use: a peer-room participant runs on Claude Code. Owns one SDK query
 * (one CLI process) with streaming input, token/reasoning/tool events,
 * approvals, AskUserQuestion prompts, host MCP tools, steer/queue,
 * interrupt/cancel, resume by native session id and fork.
 */
export class ClaudeRuntimeSession implements RuntimeSession {
  readonly id: string
  private readonly state: SessionState

  get nativeRef(): string {
    return this.state.nativeRef
  }

  private constructor(state: SessionState) {
    this.id = state.id
    this.state = state
  }

  /** Start the CLI query and consumer loop without waiting for a first prompt. */
  static async open(options: ClaudeSessionOptions): Promise<ClaudeRuntimeSession> {
    const now = options.now ?? Date.now
    const idFactory = options.idFactory ?? randomUUID
    const forkFrom = safeCliArg(options.forkFrom)
    const fork = Boolean(forkFrom)
    const requestedNative = safeCliArg(options.nativeRef)
    const freshCandidate = isUuid(options.nativeSessionId)
      ? options.nativeSessionId
      : isUuid(options.id)
        ? options.id
        : undefined
    const sessionIdOption = fork
      ? (freshCandidate ?? idFactory())
      : requestedNative
        ? undefined
        : (freshCandidate ?? idFactory())
    const nativeRef =
      requestedNative ?? (fork ? sessionIdOption! : (sessionIdOption ?? idFactory()))
    const queue = new RuntimeEventQueue()
    const mapper = new ClaudeEventMapper(options.id, now)
    const input = new ClaudeInputQueue()
    const abortController = new AbortController()
    const state: SessionState = {
      id: options.id,
      nativeRef,
      options,
      query: undefined as unknown as ClaudeQuery,
      input,
      queue,
      mapper,
      broker: undefined as unknown as ClaudeRequestBroker,
      abortController,
      now,
      idFactory,
      turnId: null,
      interruptMode: null,
      queued: [],
      closed: false,
      consumerDone: false,
      consumer: Promise.resolve(),
      disposeTimeoutMs: options.disposeTimeoutMs ?? DEFAULT_DISPOSE_TIMEOUT_MS,
      closePromise: null
    }
    const broker = new ClaudeRequestBroker({
      sessionId: options.id,
      now,
      idFactory,
      emit: (event) => queue.push(event),
      turnId: () => state.turnId ?? undefined
    })
    const params = buildQueryOptions(
      options,
      broker,
      abortController,
      input,
      fork ? forkFrom : requestedNative,
      fork,
      sessionIdOption
    )
    state.broker = broker
    state.query = options.sdk.query(params)
    if (fork || requestedNative) {
      try {
        await awaitClaudeInitialization(state.query)
      } catch (error) {
        state.closed = true
        input.close()
        queue.end()
        closeClaudeQuery(state.query)
        throw new Error(`Claude session could not be resumed: ${messageOf(error)}`, {
          cause: error
        })
      }
    }
    startConsumer(state)
    return new ClaudeRuntimeSession(state)
  }

  /** Whether the underlying query has ended or been closed. */
  isClosed = (): boolean => this.state.closed

  /** Start a turn, fold a steer message into it, or queue input locally. */
  send(input: RuntimeInput, mode: RuntimeInputMode): Promise<Receipt> {
    return Promise.resolve(sendInput(this.state, input, mode))
  }

  /** Interrupt the active turn while keeping queued input. */
  interrupt(): Promise<Receipt> {
    return interruptTurn(this.state, 'interrupt')
  }

  /** Interrupt the active turn and drop queued input. */
  cancel(): Promise<Receipt> {
    return interruptTurn(this.state, 'cancel')
  }

  /** Answer a pending approval or clarifying question. */
  respond(response: RuntimeResponse): Promise<Receipt> {
    return respondToSession(this.state, this.state.turnId, response)
  }

  /** Stream normalized runtime events until the session closes or exits. */
  events(): AsyncIterable<RuntimeEvent> {
    return this.state.queue.iterate()
  }

  /** Continue this session's native history in a fresh forked session. */
  fork(): Promise<RuntimeSession> {
    const state = this.state
    if (state.closed) return Promise.reject(new Error('Session is closed'))
    const forkId = state.idFactory()
    const forkNative = state.idFactory()
    const rest: ClaudeSessionOptions = { ...state.options }
    delete rest.nativeRef
    delete rest.forkFrom
    delete rest.nativeSessionId
    delete (rest as Partial<ClaudeSessionOptions>).id
    return ClaudeRuntimeSession.open({
      ...rest,
      id: forkId,
      forkFrom: state.nativeRef,
      nativeSessionId: forkNative,
      now: state.now,
      idFactory: state.idFactory
    })
  }

  /** End the stream, cancel pending requests and terminate the CLI process tree. */
  close(): Promise<void> {
    return closeSession(this.state)
  }
}

/** Resolve the SDK permission decision type exported for tests. */
export type { ClaudePermissionDecision }
