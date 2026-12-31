import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  Receipt,
  RuntimeInput,
  RuntimeInputMode,
  RuntimeResponse
} from '../../shared/harness/runtime'
import type { RuntimeEventQueue } from './runtime-event-queue'
import { respondToSession, type PromptBroker } from './runtime-commands'

/** Minimal runtime session state needed by shared command methods. */
export interface SessionCommandState {
  id: string
  nativeRef: string
  idFactory: () => string
  queue: RuntimeEventQueue
  broker: PromptBroker
  turnId: string | null
  interruptMode: 'interrupt' | 'cancel' | null
  queued: RuntimeInput[]
  closed: boolean
}

/** Harness-specific input and cancellation hooks shared by session facades. */
export interface SessionCommandHooks<S extends SessionCommandState> {
  sendInput(state: S, input: RuntimeInput, mode: RuntimeInputMode): Receipt | Promise<Receipt>
  interrupt(state: S, mode: 'interrupt' | 'cancel'): Promise<Receipt>
}

/**
 * When to use: ACP and Claude runtime sessions expose the same command surface
 * (close state, send, interrupt, cancel, respond, events) over different
 * backends. Subclasses provide only the harness-specific input and cancel hooks.
 */
export abstract class RuntimeSessionCommands<S extends SessionCommandState> {
  protected constructor(
    protected readonly state: S,
    private readonly hooks: SessionCommandHooks<S>
  ) {}

  /** Whether the session has been closed or its agent exited. */
  isClosed = (): boolean => this.state.closed

  /** Start a turn, steer or queue input using the harness-specific input hook. */
  send(input: RuntimeInput, mode: RuntimeInputMode): Promise<Receipt> {
    return Promise.resolve(this.hooks.sendInput(this.state, input, mode))
  }

  /** Interrupt the active turn while keeping queued input. */
  interrupt(): Promise<Receipt> {
    return this.hooks.interrupt(this.state, 'interrupt')
  }

  /** Interrupt the active turn and drop queued input. */
  cancel(): Promise<Receipt> {
    return this.hooks.interrupt(this.state, 'cancel')
  }

  /** Answer a pending approval or clarifying question. */
  respond(response: RuntimeResponse): Promise<Receipt> {
    return respondToSession(this.state, this.state.turnId, response)
  }

  /** Stream normalized runtime events until the session closes or exits. */
  events(): AsyncIterable<RuntimeEvent> {
    return this.state.queue.iterate()
  }
}
