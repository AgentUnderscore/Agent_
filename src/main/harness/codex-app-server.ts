import { spawn, type ChildProcess } from 'node:child_process'
import { resolveCodexLaunch, type CodexLaunchSpec } from './codex-locate'
import { terminateProcessTree } from './process-tree'

const OUTPUT_LIMIT = 4000

/** Options for spawning a persistent `codex app-server` JSON-RPC process. */
export interface CodexAppServerOptions {
  locate?: () => CodexLaunchSpec
  spawn?: typeof spawn
  env?: NodeJS.ProcessEnv
  requestTimeoutMs?: number
  disposeTimeoutMs?: number
  clientInfo?: { name: string; title: string; version: string }
  terminate?: (child: ChildProcess) => void
}

/** One JSON-RPC notification emitted by Codex app-server. */
export interface CodexNotification {
  method: string
  params: unknown
}

/** Listener for Codex app-server notifications. */
export type CodexNotificationListener = (notification: CodexNotification) => void

/** Handler for a server-initiated JSON-RPC request such as approvals or tool calls. */
export type CodexServerRequestHandler = (
  method: string,
  params: unknown
) => unknown | Promise<unknown>

/** Listener called once when the app-server process exits. */
export type CodexExitListener = (error: Error | null) => void

/** Result returned by the Codex app-server `initialize` handshake. */
export interface CodexInitializeResult {
  userAgent?: string
  codexHome?: string
  platformFamily?: string
  platformOs?: string
}

/** JSON-RPC error that preserves an explicit code for protocol responses. */
export class JsonRpcRequestError extends Error {
  readonly code: number

  constructor(code: number, message: string) {
    super(message)
    this.name = 'JsonRpcRequestError'
    this.code = code
  }
}

interface PendingCall {
  method: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

interface ServerState {
  child: ChildProcess
  pending: Map<number, PendingCall>
  nextId: number
  buffer: string
  stderrTail: string
  notificationListeners: Set<CodexNotificationListener>
  requestHandler: CodexServerRequestHandler | null
  exitListeners: Set<CodexExitListener>
  exitWaiters: Array<() => void>
  exited: boolean
  exitError: Error | null
  requestTimeoutMs: number
  disposeTimeoutMs: number
  terminate: (child: ChildProcess) => void
  clientInfo: { name: string; title: string; version: string }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function writeMessage(state: ServerState, message: unknown): boolean {
  if (state.exited) return false
  try {
    state.child.stdin?.write(`${JSON.stringify(message)}\n`)
    return true
  } catch {
    return false
  }
}

function failPending(state: ServerState, error: Error): void {
  const pending = [...state.pending.values()]
  state.pending.clear()
  for (const entry of pending) {
    clearTimeout(entry.timer)
    entry.reject(error)
  }
}

function finishExit(state: ServerState, error: Error | null): void {
  if (state.exited) return
  state.exited = true
  state.exitError = error
  failPending(state, error ?? new Error('Codex app-server closed'))
  for (const listener of [...state.exitListeners]) {
    try {
      listener(error)
    } catch {
      // Exit listeners are diagnostics hooks; one failure must not block others.
    }
  }
  for (const resolve of state.exitWaiters.splice(0)) resolve()
}

function sendServerResponse(state: ServerState, id: number | string, result: unknown): void {
  writeMessage(state, { jsonrpc: '2.0', id, result: result === undefined ? null : result })
}

function sendServerError(
  state: ServerState,
  id: number | string,
  code: number,
  message: string
): void {
  writeMessage(state, { jsonrpc: '2.0', id, error: { code, message } })
}

function handleServerRequest(
  state: ServerState,
  id: number | string,
  method: string,
  params: unknown
): void {
  const handler = state.requestHandler
  if (!handler) {
    sendServerError(state, id, -32601, `Unsupported server request: ${method}`)
    return
  }
  Promise.resolve()
    .then(() => handler(method, params))
    .then(
      (result) => sendServerResponse(state, id, result),
      (error) => {
        if (error instanceof JsonRpcRequestError) {
          sendServerError(state, id, error.code, error.message)
        } else {
          sendServerError(state, id, -32603, messageOf(error))
        }
      }
    )
}

function handleLine(state: ServerState, line: string): void {
  const trimmed = line.trim()
  if (!trimmed) return
  let message: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
    message = parsed as Record<string, unknown>
  } catch {
    return
  }
  const id = message.id as number | string | undefined
  const method = typeof message.method === 'string' ? message.method : undefined
  if (id !== undefined && method === undefined) {
    const entry = state.pending.get(Number(id))
    if (!entry) return
    state.pending.delete(Number(id))
    clearTimeout(entry.timer)
    const error = message.error as { code?: unknown; message?: unknown } | undefined
    if (error) {
      const code = typeof error.code === 'number' ? error.code : -32000
      const text = typeof error.message === 'string' ? error.message : 'JSON-RPC error'
      entry.reject(new JsonRpcRequestError(code, `${entry.method}: ${text}`))
    } else {
      entry.resolve(message.result)
    }
    return
  }
  if (id !== undefined && method !== undefined) {
    handleServerRequest(state, id, method, message.params)
    return
  }
  if (method !== undefined) {
    const notification: CodexNotification = { method, params: message.params }
    for (const listener of [...state.notificationListeners]) {
      try {
        listener(notification)
      } catch {
        // Notification listeners own their errors; keep parsing the stream.
      }
    }
  }
}

function wireStreamErrors(state: ServerState): void {
  if (state.child.stdin && typeof state.child.stdin.on === 'function') {
    state.child.stdin.on('error', (error: Error) => finishExit(state, error))
  }
  if (state.child.stdout && typeof state.child.stdout.on === 'function') {
    state.child.stdout.on('error', () => {})
  }
  if (state.child.stderr && typeof state.child.stderr.on === 'function') {
    state.child.stderr.on('error', () => {})
  }
}

function wireChild(state: ServerState): void {
  wireStreamErrors(state)
  state.child.stdout?.on('data', (chunk: Buffer | string) => {
    state.buffer += String(chunk)
    let index = state.buffer.indexOf('\n')
    while (index >= 0) {
      const line = state.buffer.slice(0, index)
      state.buffer = state.buffer.slice(index + 1)
      handleLine(state, line)
      index = state.buffer.indexOf('\n')
    }
  })
  state.child.stderr?.on('data', (chunk: Buffer | string) => {
    state.stderrTail = (state.stderrTail + String(chunk)).slice(-OUTPUT_LIMIT)
  })
  state.child.once('error', (error) => finishExit(state, error))
  state.child.once('close', (code) => {
    if (state.exited) return
    const tail = state.stderrTail.replace(/\s+/g, ' ').trim()
    const detail = tail ? `: ${tail.slice(-500)}` : ''
    finishExit(state, new Error(`Codex app-server exited with code ${code ?? 'null'}${detail}`))
  })
}

function waitForExit(state: ServerState): Promise<void> {
  if (state.exited) return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      finishExit(state, new Error('Codex app-server did not exit in time'))
      done()
    }, state.disposeTimeoutMs)
    timer.unref?.()
    state.exitWaiters.push(done)
  })
}

/**
 * When to use: a Codex runtime session needs one persistent `codex app-server`
 * child process speaking JSON-RPC over stdio. Handles framing, pending requests,
 * server-initiated callbacks, graceful dispose and process-tree cleanup.
 */
export class CodexAppServer {
  private readonly state: ServerState
  private disposed = false

  constructor(options: CodexAppServerOptions = {}) {
    const spawnFn = options.spawn ?? spawn
    const spec = (options.locate ?? resolveCodexLaunch)()
    const child = spawnFn(spec.command, [...spec.args, 'app-server'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: spec.shell,
      env: options.env ?? process.env,
      detached: process.platform !== 'win32'
    })
    this.state = {
      child,
      pending: new Map(),
      nextId: 1,
      buffer: '',
      stderrTail: '',
      notificationListeners: new Set(),
      requestHandler: null,
      exitListeners: new Set(),
      exitWaiters: [],
      exited: false,
      exitError: null,
      requestTimeoutMs: options.requestTimeoutMs ?? 120_000,
      disposeTimeoutMs: options.disposeTimeoutMs ?? 1500,
      terminate: options.terminate ?? ((proc) => terminateProcessTree(proc)),
      clientInfo: options.clientInfo ?? {
        name: 'agent-underscore',
        title: 'Agent_',
        version: '0.1.0'
      }
    }
    wireChild(this.state)
  }

  /** Send a JSON-RPC request and resolve with its result or reject on error/timeout. */
  request<T = unknown>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    if (this.state.exited) {
      return Promise.reject(this.state.exitError ?? new Error('Codex app-server is not running'))
    }
    const id = this.state.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.state.pending.delete(id)
        reject(new Error(`Codex app-server ${method} timed out.`))
      }, timeoutMs ?? this.state.requestTimeoutMs)
      this.state.pending.set(id, {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer
      })
      const sent = writeMessage(this.state, {
        jsonrpc: '2.0',
        id,
        method,
        ...(params === undefined ? {} : { params })
      })
      if (!sent) {
        this.state.pending.delete(id)
        clearTimeout(timer)
        reject(new Error(`Could not send ${method} to Codex app-server`))
      }
    })
  }

  /** Send a one-way JSON-RPC notification. */
  notify(method: string, params?: unknown): void {
    writeMessage(this.state, {
      jsonrpc: '2.0',
      method,
      ...(params === undefined ? {} : { params })
    })
  }

  /** Subscribe to server notifications; returns an unsubscribe callback. */
  onNotification(listener: CodexNotificationListener): () => void {
    this.state.notificationListeners.add(listener)
    return () => {
      this.state.notificationListeners.delete(listener)
    }
  }

  /** Set the handler for server-initiated requests; null rejects them all. */
  onServerRequest(handler: CodexServerRequestHandler | null): void {
    this.state.requestHandler = handler
  }

  /** Subscribe to process exit; returns an unsubscribe callback. */
  onExit(listener: CodexExitListener): () => void {
    this.state.exitListeners.add(listener)
    if (this.state.exited) listener(this.state.exitError)
    return () => {
      this.state.exitListeners.delete(listener)
    }
  }

  /** Perform the initialize handshake with the experimental API capability. */
  initialize(): Promise<CodexInitializeResult> {
    return this.request<CodexInitializeResult>(
      'initialize',
      {
        clientInfo: this.state.clientInfo,
        capabilities: { experimentalApi: true, requestAttestation: false }
      },
      Math.min(this.state.requestTimeoutMs, 15_000)
    )
  }

  /** Close stdin, terminate the process tree and wait briefly for exit. */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (this.state.exited) return
    try {
      this.state.child.stdin?.end()
    } catch {
      // stdin may already be closed.
    }
    const exit = waitForExit(this.state)
    try {
      this.state.terminate(this.state.child)
    } catch (error) {
      finishExit(this.state, error instanceof Error ? error : new Error(String(error)))
    }
    await exit
  }
}
