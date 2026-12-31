import { spawn, type ChildProcess } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import type {
  ClientConnection,
  ReadTextFileRequest,
  ReadTextFileResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
  WriteTextFileRequest,
  WriteTextFileResponse
} from '@agentclientprotocol/sdk'
import { loadAcpSdk, type AcpSdk } from './acp-sdk'
import { spawnCliProcess } from './cli-launch'
import { terminateProcessTree } from './process-tree'

const OUTPUT_LIMIT = 4000

/** Client handlers an ACP connection routes back into one runtime session. */
export interface AcpTransportHandlers {
  update(notification: SessionNotification): void
  requestPermission(params: RequestPermissionRequest): Promise<RequestPermissionResponse>
  readTextFile(params: ReadTextFileRequest): Promise<ReadTextFileResponse>
  writeTextFile(params: WriteTextFileRequest): Promise<WriteTextFileResponse | void>
}

/** Options for spawning and connecting one ACP stdio agent process. */
export interface AcpTransportOptions {
  command: string
  args: string[]
  env?: Record<string, string>
  cwd: string
  handlers: AcpTransportHandlers
  spawn?: typeof spawn
  platform?: NodeJS.Platform
  sdk?: AcpSdk
  disposeTimeoutMs?: number
  terminate?: (child: ChildProcess) => void
  onExit?: (error: Error | null) => void
  clientInfo?: { name: string; title: string; version: string }
}

interface TransportState {
  child: ChildProcess
  connection: ClientConnection | null
  stderrTail: string
  exited: boolean
  closing: boolean
  waiters: Array<() => void>
  onExit?: (error: Error | null) => void
  terminate: (child: ChildProcess) => void
  disposeTimeoutMs: number
}

function finishExit(state: TransportState, error: Error | null): void {
  if (state.exited) return
  state.exited = true
  const reported = error ?? new Error('ACP agent exited')
  try {
    state.connection?.close(reported)
  } catch {
    // The connection may already be closed by the stream ending.
  }
  if (!state.closing) state.onExit?.(error)
  for (const resolve of state.waiters.splice(0)) resolve()
}

function exitError(state: TransportState, base: string): Error {
  const tail = state.stderrTail.replace(/\s+/g, ' ').trim()
  return new Error(tail ? `${base}: ${tail.slice(-500)}` : base)
}

function waitForExit(state: TransportState): Promise<void> {
  if (state.exited) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        state.child.kill()
      } catch {
        // The process may already be exiting.
      }
      resolve()
    }, state.disposeTimeoutMs)
    timer.unref?.()
    state.waiters.push(() => {
      clearTimeout(timer)
      resolve()
    })
  })
}

/**
 * When to use: a runtime session needs one ACP agent child process speaking
 * newline-delimited JSON-RPC through the official SDK. Owns the process tree,
 * wires client-side update/permission/fs handlers, reports unexpected exits
 * and closes pending SDK requests when the process ends or the user cancels.
 */
export class AcpClientTransport {
  private readonly state: TransportState

  private constructor(
    readonly sdk: AcpSdk,
    readonly connection: ClientConnection,
    state: TransportState
  ) {
    this.state = state
  }

  /** Spawn the profile command and connect the ACP client to its stdio streams. */
  static async connect(options: AcpTransportOptions): Promise<AcpClientTransport> {
    const sdk = options.sdk ?? (await loadAcpSdk())
    const platform = options.platform ?? process.platform
    const spawnFn = options.spawn ?? spawn
    const env = { ...process.env, ...(options.env ?? {}) }
    const child = spawnCliProcess(options.command, options.args, {
      cwd: options.cwd,
      env,
      platform,
      spawnFn
    })
    if (!child.stdin || !child.stdout) {
      try {
        terminateProcessTree(child, { platform })
      } catch {
        // Spawn already failed; there is nothing left to clean up.
      }
      throw new Error('ACP agent process did not expose stdio pipes')
    }
    const output = Writable.toWeb(child.stdin) as WritableStream<Uint8Array>
    const input = Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>
    const stream = sdk.ndJsonStream(output, input)
    const handlers = options.handlers
    const app = sdk
      .client({ name: 'agent-underscore' })
      .onRequest(sdk.methods.client.session.requestPermission, ({ params }) =>
        handlers.requestPermission(params)
      )
      .onRequest(sdk.methods.client.fs.readTextFile, ({ params }) => handlers.readTextFile(params))
      .onRequest(sdk.methods.client.fs.writeTextFile, ({ params }) =>
        handlers.writeTextFile(params)
      )
      .onNotification(sdk.methods.client.session.update, ({ params }) => {
        handlers.update(params)
      })
    const connection = app.connect(stream)
    const state: TransportState = {
      child,
      connection,
      stderrTail: '',
      exited: false,
      closing: false,
      waiters: [],
      ...(options.onExit ? { onExit: options.onExit } : {}),
      terminate: options.terminate ?? ((proc) => terminateProcessTree(proc, { platform })),
      disposeTimeoutMs: options.disposeTimeoutMs ?? 2000
    }
    child.stderr?.on('data', (chunk: Buffer | string) => {
      state.stderrTail = (state.stderrTail + String(chunk)).slice(-OUTPUT_LIMIT)
    })
    child.once('error', (error) => finishExit(state, error))
    child.once('close', (code) => {
      finishExit(state, exitError(state, `ACP agent exited with code ${code ?? 'null'}`))
    })
    void connection.closed.then(() => {
      if (!state.exited && !state.closing) {
        const error = exitError(state, 'ACP agent connection closed')
        try {
          state.terminate(state.child)
        } catch {
          // Best-effort cleanup; the exit still reports to the session.
        }
        finishExit(state, error)
      }
    })
    return new AcpClientTransport(sdk, connection, state)
  }

  /** Close the SDK connection, terminate the process tree and wait briefly. */
  async close(): Promise<void> {
    const state = this.state
    if (state.closing) {
      await waitForExit(state)
      return
    }
    state.closing = true
    try {
      this.connection.close()
    } catch {
      // The connection may already be closed after a process exit.
    }
    try {
      state.child.stdin?.end()
    } catch {
      // stdin may already be closed.
    }
    const exit = waitForExit(state)
    try {
      state.terminate(state.child)
    } catch (error) {
      finishExit(state, error instanceof Error ? error : new Error(String(error)))
    }
    await exit
  }
}
