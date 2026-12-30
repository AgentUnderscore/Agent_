import { randomUUID } from 'node:crypto'
import type { RuntimeEvent, RuntimeTurnOutcome } from '../../shared/harness/events'
import type {
  OpenSessionRequest,
  Receipt,
  RuntimeAdapter,
  RuntimeCapabilities,
  RuntimeInput,
  RuntimeInputMode,
  RuntimeProbeResult,
  RuntimeResponse,
  RuntimeSession
} from '../../shared/harness/runtime'
import type { FakeEventDraft, FakeTurnScript, FakeTurnStep } from './fake-script'

/** Options for constructing the in-memory fake adapter. */
export interface FakeRuntimeAdapterOptions {
  id?: string
  capabilities?: Partial<RuntimeCapabilities>
  scripts?: FakeTurnScript[]
  clock?: () => number
  idFactory?: () => string
}

const DEFAULT_CAPABILITIES: RuntimeCapabilities = {
  steer: true,
  queue: true,
  approvals: true,
  questions: true,
  resume: true,
  modelSelection: true,
  reasoningEffort: true,
  fastMode: true,
  modes: ['default', 'plan'],
  configOptions: {},
  compact: true,
  fork: true,
  diff: true,
  streaming: 'token',
  sandbox: 'host'
}

const DEFAULT_SCRIPT: FakeTurnScript = {
  steps: [
    { kind: 'event', event: { type: 'text.delta', delta: 'Fake turn complete.' } },
    { kind: 'event', event: { type: 'usage', inputTokens: 1, outputTokens: 1 } }
  ]
}

interface FakeSessionState {
  id: string
  nativeRef: string
  events: RuntimeEvent[]
}

interface FakeTurnControl {
  turnId: string
  aborted: RuntimeTurnOutcome | null
  response: ((response: RuntimeResponse | null) => void) | null
  pendingId: string | null
  pendingKind: 'approval' | 'question' | null
}

type EventBase = { sessionId: string; turnId: string; at: number }
type Emit = (event: RuntimeEvent) => void

class EventQueue {
  private readonly buffer: RuntimeEvent[] = []
  private readonly waiters: Array<(value: RuntimeEvent | null) => void> = []
  private ended = false

  push(event: RuntimeEvent): void {
    if (this.ended) return
    const waiter = this.waiters.shift()
    if (waiter) waiter(event)
    else this.buffer.push(event)
  }

  end(): void {
    if (this.ended) return
    this.ended = true
    for (const waiter of this.waiters.splice(0)) waiter(null)
  }

  async *iterate(): AsyncIterableIterator<RuntimeEvent> {
    while (true) {
      const buffered = this.buffer.shift()
      if (buffered) {
        yield buffered
        continue
      }
      if (this.ended) return
      const next = await new Promise<RuntimeEvent | null>((resolve) => {
        this.waiters.push(resolve)
      })
      if (next === null) return
      yield next
    }
  }
}

function makeEvent(draft: FakeEventDraft, base: EventBase): RuntimeEvent {
  return { ...draft, ...base } as RuntimeEvent
}

function abortTurn(
  control: FakeTurnControl | null,
  mode: 'interrupt' | 'cancel',
  outcome: RuntimeTurnOutcome,
  sessionId: string,
  commandId: string,
  onAccepted?: () => void
): Receipt {
  if (!control) {
    return {
      commandId,
      status: 'rejected',
      mode,
      attemptId: sessionId,
      reason: 'No active turn'
    }
  }
  control.aborted = outcome
  const resolve = control.response
  control.response = null
  onAccepted?.()
  resolve?.(null)
  return { commandId, status: 'accepted', mode, attemptId: control.turnId }
}

function waitForResponse(
  control: FakeTurnControl,
  id: string,
  kind: 'approval' | 'question'
): Promise<RuntimeResponse | null> {
  return new Promise((resolve) => {
    control.response = resolve
    control.pendingId = id
    control.pendingKind = kind
  })
}

function requestResponse(
  step: Exclude<FakeTurnStep, { kind: 'event' }>,
  control: FakeTurnControl,
  emit: Emit,
  base: EventBase
): Promise<RuntimeResponse | null> {
  if (step.kind === 'approval') {
    emit({
      ...base,
      type: 'approval.requested',
      approvalId: step.approvalId,
      title: step.title,
      ...(step.detail ? { detail: step.detail } : {})
    })
    return waitForResponse(control, step.approvalId, 'approval')
  }
  emit({
    ...base,
    type: 'question.requested',
    questionId: step.questionId,
    prompt: step.prompt,
    ...(step.options ? { options: step.options } : {})
  })
  return waitForResponse(control, step.questionId, 'question')
}

/**
 * When to use: tests and conformance checks that need a deterministic
 * in-memory harness session with scripted turns, steer/queue, approvals and
 * resume without spawning a real process.
 */
export class FakeRuntimeSession implements RuntimeSession {
  readonly id: string
  readonly nativeRef: string
  readonly history: RuntimeEvent[]
  private readonly queue = new EventQueue()
  private readonly capabilities: RuntimeCapabilities
  private readonly clock: () => number
  private readonly idFactory: () => string
  private active: FakeTurnControl | null = null
  private pending: Array<{ input: RuntimeInput; turnId: string }> = []
  private running: Promise<void> | null = null
  private closing = false

  constructor(
    private readonly adapter: FakeRuntimeAdapter,
    state: FakeSessionState,
    capabilities: RuntimeCapabilities,
    clock: () => number,
    idFactory: () => string
  ) {
    this.id = state.id
    this.nativeRef = state.nativeRef
    this.history = state.events
    this.capabilities = capabilities
    this.clock = clock
    this.idFactory = idFactory
  }

  /** Send input; busy input steers when supported, otherwise queues or rejects. */
  async send(input: RuntimeInput, mode: RuntimeInputMode): Promise<Receipt> {
    const turnId = this.idFactory()
    const commandId = this.idFactory()
    if (this.closing) {
      return { commandId, status: 'rejected', mode, attemptId: turnId, reason: 'Session is closed' }
    }
    if (this.active) {
      if (mode === 'steer' && this.capabilities.steer) {
        const event: RuntimeEvent = {
          type: 'diagnostics',
          sessionId: this.id,
          turnId: this.active.turnId,
          at: this.clock(),
          level: 'info',
          message: input.text,
          code: 'input.steered'
        }
        this.history.push(event)
        this.queue.push(event)
        return { commandId, status: 'accepted', mode: 'steer', attemptId: this.active.turnId }
      }
      if (this.capabilities.queue) {
        this.pending.push({ input, turnId })
        return { commandId, status: 'queued', mode: 'queue', attemptId: turnId }
      }
      return {
        commandId,
        status: 'rejected',
        mode,
        attemptId: turnId,
        reason: 'Runtime is busy and does not support queued input'
      }
    }
    this.running = this.drain(input, turnId)
    return { commandId, status: 'accepted', mode, attemptId: turnId }
  }

  /** Abort the active turn with the interrupted outcome, keeping queued input. */
  async interrupt(): Promise<Receipt> {
    return abortTurn(this.active, 'interrupt', 'interrupted', this.id, this.idFactory())
  }

  /** Cancel the active turn and drop queued input. */
  async cancel(): Promise<Receipt> {
    return abortTurn(this.active, 'cancel', 'canceled', this.id, this.idFactory(), () => {
      this.pending = []
    })
  }

  /** Answer the pending approval or question; stale answers are rejected. */
  async respond(response: RuntimeResponse): Promise<Receipt> {
    const commandId = this.idFactory()
    const control = this.active
    if (!control || !control.response) {
      return {
        commandId,
        status: 'rejected',
        mode: 'respond',
        attemptId: control?.turnId ?? this.id,
        reason: 'No pending request'
      }
    }
    const id = response.kind === 'approval' ? response.approvalId : response.questionId
    if (control.pendingId !== id || control.pendingKind !== response.kind) {
      return {
        commandId,
        status: 'rejected',
        mode: 'respond',
        attemptId: control.turnId,
        reason: 'Response does not match the pending request'
      }
    }
    const resolve = control.response
    control.response = null
    control.pendingId = null
    control.pendingKind = null
    resolve(response)
    return { commandId, status: 'accepted', mode: 'respond', attemptId: control.turnId }
  }

  /** Stream normalized events for this session, buffered until consumed. */
  events(): AsyncIterable<RuntimeEvent> {
    return this.queue.iterate()
  }

  /** Cancel any active turn and end the event stream. */
  async close(): Promise<void> {
    if (this.closing) return
    this.closing = true
    this.pending = []
    const control = this.active
    if (control) {
      control.aborted = 'canceled'
      const resolve = control.response
      control.response = null
      resolve?.(null)
    }
    await this.running
    this.queue.end()
  }

  /** Reattach to this fake session's stored state through the adapter. */
  async resume(ref: string): Promise<RuntimeSession> {
    return this.adapter.resumeSession(ref)
  }

  private async drain(firstInput: RuntimeInput, firstTurnId: string): Promise<void> {
    let input = firstInput
    let turnId = firstTurnId
    while (true) {
      const control: FakeTurnControl = {
        turnId,
        aborted: null,
        response: null,
        pendingId: null,
        pendingKind: null
      }
      this.active = control
      await this.runTurn(control, input, this.adapter.takeScript())
      this.active = null
      if (this.closing || control.aborted === 'canceled' || this.pending.length === 0) break
      const next = this.pending.shift()!
      input = next.input
      turnId = next.turnId
    }
    this.running = null
  }

  private async runTurn(
    control: FakeTurnControl,
    input: RuntimeInput,
    script: FakeTurnScript
  ): Promise<void> {
    const emit: Emit = (event) => {
      this.history.push(event)
      this.queue.push(event)
    }
    const base = (): EventBase => ({
      sessionId: this.id,
      turnId: control.turnId,
      at: this.clock()
    })
    emit({ ...base(), type: 'turn.started', input: input.text })
    let outcome: RuntimeTurnOutcome = 'completed'
    try {
      for (const step of script.steps) {
        if (control.aborted) break
        if (step.kind === 'event') {
          emit(makeEvent(step.event, base()))
          continue
        }
        const response = await requestResponse(step, control, emit, base())
        control.response = null
        control.pendingId = null
        control.pendingKind = null
        if (control.aborted) break
        if (step.kind === 'approval') {
          const decision = response?.kind === 'approval' ? response.decision : 'denied'
          const reason = response?.kind === 'approval' ? response.reason : undefined
          emit({
            ...base(),
            type: 'approval.answered',
            approvalId: step.approvalId,
            decision,
            ...(reason ? { reason } : {})
          })
        } else {
          const answer = response?.kind === 'question' ? response.answer : ''
          emit({ ...base(), type: 'question.answered', questionId: step.questionId, answer })
        }
      }
      if (control.aborted) outcome = control.aborted
    } catch (error) {
      outcome = 'failed'
      emit({
        ...base(),
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
        fatal: true
      })
    }
    emit({ ...base(), type: 'turn.ended', outcome })
  }
}

/**
 * When to use: tests and the Slice 0 foundation need an in-memory harness that
 * implements the runtime contract, scripted event streams and resumable
 * session state without external binaries or network calls.
 */
export class FakeRuntimeAdapter implements RuntimeAdapter {
  readonly id: string
  private readonly capabilitiesSnapshot: RuntimeCapabilities
  private readonly clock: () => number
  private readonly idFactory: () => string
  private readonly states = new Map<string, FakeSessionState>()
  private readonly scripts: FakeTurnScript[]

  constructor(options: FakeRuntimeAdapterOptions = {}) {
    this.id = options.id ?? 'fake'
    this.capabilitiesSnapshot = { ...DEFAULT_CAPABILITIES, ...options.capabilities }
    this.clock = options.clock ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
    this.scripts = [...(options.scripts ?? [])]
  }

  /** Report the fake adapter as available. */
  async probe(): Promise<RuntimeProbeResult> {
    return { available: true, version: 'fake-1.0.0' }
  }

  /** Return the JSON-serializable capabilities this fake supports. */
  async capabilities(): Promise<RuntimeCapabilities> {
    return {
      ...this.capabilitiesSnapshot,
      modes: [...this.capabilitiesSnapshot.modes],
      configOptions: { ...this.capabilitiesSnapshot.configOptions }
    }
  }

  /** Open a new session or reattach to one with the same session id. */
  async openSession(request: OpenSessionRequest = {}): Promise<FakeRuntimeSession> {
    const id = request.sessionId?.trim() || this.idFactory()
    let state = this.states.get(id)
    if (!state) {
      state = { id, nativeRef: id, events: [] }
      this.states.set(id, state)
    }
    return this.sessionFor(state)
  }

  /** Resume a stored fake session by its native ref or session id. */
  async resumeSession(ref: string): Promise<FakeRuntimeSession> {
    const state = this.findState(ref)
    if (!state) throw new Error(`Fake session not found: ${ref}`)
    return this.sessionFor(state)
  }

  /** Queue one scripted turn for the next send on any session. */
  enqueueScript(script: FakeTurnScript): void {
    this.scripts.push(script)
  }

  /** Take the next scripted turn, or the default script when none is queued. */
  takeScript(): FakeTurnScript {
    return this.scripts.shift() ?? DEFAULT_SCRIPT
  }

  private findState(ref: string): FakeSessionState | undefined {
    const direct = this.states.get(ref)
    if (direct) return direct
    for (const state of this.states.values()) {
      if (state.nativeRef === ref) return state
    }
    return undefined
  }

  private sessionFor(state: FakeSessionState): FakeRuntimeSession {
    return new FakeRuntimeSession(
      this,
      state,
      this.capabilitiesSnapshot,
      this.clock,
      this.idFactory
    )
  }
}
