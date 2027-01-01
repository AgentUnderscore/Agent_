import { randomUUID } from 'node:crypto'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  Receipt,
  RuntimeInput,
  RuntimeInputMode,
  RuntimeResponse,
  RuntimeSession
} from '../../shared/harness/runtime'
import type { RemoteA2aClient } from './remote-a2a-client'
import { RuntimeEventQueue } from './runtime-event-queue'
import type { A2aSessionState } from './remote-a2a-session-state'
import { interruptA2aTurn, respondA2aTurn, sendA2aTurn } from './remote-a2a-turn'

/** Options for one remote A2A participant runtime session. */
export interface RemoteA2aSessionOptions {
  id: string
  /** Stored A2A context id to reattach; a fresh one is generated when absent. */
  contextId?: string
  client: RemoteA2aClient
  now?: () => number
  idFactory?: () => string
  pollIntervalMs?: number
  cancelTimeoutMs?: number
}

/**
 * When to use: one peer-room participant talks to a remote A2A agent over the
 * v1 JSON-RPC client. Maps a session to one A2A context, one turn at a time to
 * a task, streams coarse status/final artifacts, surfaces input-required as a
 * question or approval prompt and cancels remote tasks through CancelTask.
 */
export class RemoteA2aSession implements RuntimeSession {
  readonly id: string
  readonly nativeRef: string
  private readonly state: A2aSessionState
  private readonly closeState: () => Promise<void>

  constructor(options: RemoteA2aSessionOptions) {
    const idFactory = options.idFactory ?? randomUUID
    this.id = options.id
    this.nativeRef = options.contextId?.trim() || idFactory()
    this.state = {
      id: this.id,
      contextId: this.nativeRef,
      client: options.client,
      now: options.now ?? Date.now,
      idFactory,
      queue: new RuntimeEventQueue(),
      turn: null,
      queued: [],
      closed: false,
      closePromise: null,
      pollIntervalMs: options.pollIntervalMs ?? 250,
      cancelTimeoutMs: options.cancelTimeoutMs ?? 10_000
    }
    this.closeState = () => {
      if (this.state.closePromise) return this.state.closePromise
      this.state.closed = true
      this.state.queued = []
      const turn = this.state.turn
      this.state.turn = null
      if (turn && !turn.finished) {
        turn.finished = true
        turn.abort.abort()
        const pending = turn.pending
        turn.pending = null
        pending?.resolve(null)
      }
      this.state.queue.end()
      this.state.closePromise = Promise.resolve()
      return this.state.closePromise
    }
  }

  /** Deliver input as a new turn or queue it behind the active remote task. */
  async send(input: RuntimeInput, mode: RuntimeInputMode): Promise<Receipt> {
    return sendA2aTurn(this.state, input, mode)
  }

  /** Interrupt the active remote task through A2A CancelTask. */
  interrupt(): Promise<Receipt> {
    return interruptA2aTurn(this.state, 'interrupt')
  }

  /** Cancel the active remote task and drop queued input. */
  cancel(): Promise<Receipt> {
    return interruptA2aTurn(this.state, 'cancel')
  }

  /** Answer a pending input-required question or approval prompt. */
  async respond(response: RuntimeResponse): Promise<Receipt> {
    return respondA2aTurn(this.state, response)
  }

  /** Stream normalized events until the session closes. */
  events(): AsyncIterable<RuntimeEvent> {
    return this.state.queue.iterate()
  }

  /** Stop the local turn and event stream; the remote task is left as-is. */
  close(): Promise<void> {
    return this.closeState()
  }

  /** Whether the session has been closed. */
  isClosed = (): boolean => this.state.closed
}
