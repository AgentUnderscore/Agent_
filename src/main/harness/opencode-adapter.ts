import { randomUUID } from 'node:crypto'
import type { AppEvent } from '../../shared/events'
import type { RuntimeEvent } from '../../shared/harness/events'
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
import type { ModelRef } from '../../shared/types'
import type { OpenCodePort } from '../opencode/port'
import { capabilitySnapshot } from './capabilities'
import { OpenCodeEventMapper } from './opencode-event-map'
import { messageOf, sessionIdOf } from './records'

/** Dependencies for wrapping the existing OpenCode port as a peer runtime adapter. */
export interface OpenCodeRuntimeAdapterOptions {
  port: OpenCodePort
  id?: string
  /** Display name for remote profiles; absent falls back to a built-in label. */
  name?: string
  now?: () => number
  idFactory?: () => string
}

const CAPABILITY_OVERRIDES: Partial<RuntimeCapabilities> = {
  steer: true,
  queue: true,
  approvals: true,
  resume: true,
  modelSelection: true,
  modes: ['default', 'plan'],
  compact: true,
  fork: true,
  diff: true,
  streaming: 'token'
}

function modelRef(request: OpenSessionRequest): ModelRef | undefined {
  const raw = request.metadata?.model
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    if (typeof record.providerID === 'string' && typeof record.id === 'string') {
      return {
        providerID: record.providerID,
        id: record.id,
        ...(typeof record.variant === 'string' ? { variant: record.variant } : {})
      }
    }
  }
  if (typeof request.model === 'string') {
    const slash = request.model.indexOf('/')
    if (slash > 0 && slash < request.model.length - 1) {
      return {
        providerID: request.model.slice(0, slash),
        id: request.model.slice(slash + 1)
      }
    }
  }
  return undefined
}

function rejected(
  commandId: string,
  mode: Receipt['mode'],
  attemptId: string,
  reason: string
): Receipt {
  return { commandId, status: 'rejected', mode, attemptId, reason }
}

function appEventSessionId(event: AppEvent): string | undefined {
  return 'sessionID' in event && typeof event.sessionID === 'string' ? event.sessionID : undefined
}

class OpenCodeRuntimeSession implements RuntimeSession {
  private readonly mapper: OpenCodeEventMapper
  private abort: AbortController | null = null
  private closed = false
  private busy = false
  private activeTurnId: string | null = null

  constructor(
    readonly id: string,
    readonly nativeRef: string,
    private readonly port: OpenCodePort,
    now: () => number,
    private readonly idFactory: () => string
  ) {
    this.mapper = new OpenCodeEventMapper(id, now)
  }

  /** Deliver a prompt to the OpenCode session using queue or steer delivery. */
  async send(input: RuntimeInput, mode: RuntimeInputMode): Promise<Receipt> {
    const commandId = this.idFactory()
    if (this.closed) return rejected(commandId, mode, this.nativeRef, 'Session is closed')
    const files = (input.parts ?? [])
      .filter((part): part is Extract<typeof part, { kind: 'file' }> => part.kind === 'file')
      .map((part) => ({ uri: part.uri, ...(part.name ? { name: part.name } : {}) }))
    const messageId =
      typeof input.metadata?.messageId === 'string' ? input.metadata.messageId : commandId
    try {
      await this.port.prompt(this.nativeRef, input.text, {
        id: messageId,
        delivery: mode === 'steer' ? 'steer' : 'queue',
        ...(files.length ? { files } : {})
      })
      const queued = this.busy && mode === 'queue'
      return {
        commandId,
        status: queued ? 'queued' : 'accepted',
        mode,
        attemptId: this.activeTurnId ?? commandId
      }
    } catch (error) {
      return rejected(commandId, mode, this.activeTurnId ?? this.nativeRef, messageOf(error))
    }
  }

  private async command(mode: Receipt['mode'], action: () => Promise<void>): Promise<Receipt> {
    const commandId = this.idFactory()
    if (this.closed) return rejected(commandId, mode, this.nativeRef, 'Session is closed')
    try {
      await action()
      return {
        commandId,
        status: 'accepted',
        mode,
        attemptId: this.activeTurnId ?? this.nativeRef
      }
    } catch (error) {
      return rejected(commandId, mode, this.activeTurnId ?? this.nativeRef, messageOf(error))
    }
  }

  /** Interrupt the active OpenCode turn without dropping queued input. */
  async interrupt(): Promise<Receipt> {
    return this.command('interrupt', () => this.port.interrupt(this.nativeRef))
  }

  /** Interrupt the active turn and clear queued inbox messages. */
  async cancel(): Promise<Receipt> {
    return this.command('cancel', async () => {
      await this.port.interrupt(this.nativeRef)
      await this.port.clearInbox(this.nativeRef)
    })
  }

  /** Answer a pending OpenCode permission request; questions are not supported. */
  async respond(response: RuntimeResponse): Promise<Receipt> {
    if (response.kind !== 'approval') {
      const commandId = this.idFactory()
      return rejected(
        commandId,
        'respond',
        this.activeTurnId ?? this.nativeRef,
        'Questions are not supported'
      )
    }
    return this.command('respond', () =>
      this.port.replyPermission(
        this.nativeRef,
        response.approvalId,
        response.decision === 'approved' ? 'once' : 'reject'
      )
    )
  }

  /** Stream normalized events for this OpenCode session until closed. */
  async *events(): AsyncIterable<RuntimeEvent> {
    if (this.closed) return
    const controller = new AbortController()
    this.abort = controller
    try {
      for await (const raw of this.port.events(controller.signal)) {
        if (this.closed) break
        const sessionId = appEventSessionId(raw)
        if (sessionId !== undefined && sessionId !== this.nativeRef) continue
        if (raw.type === 'run.status') {
          this.busy = raw.status === 'running'
        }
        const mapped = this.mapper.map(raw)
        if (mapped?.type === 'turn.started') this.activeTurnId = mapped.turnId
        if (mapped?.type === 'turn.ended') this.activeTurnId = null
        if (mapped) yield mapped
      }
    } finally {
      if (this.abort === controller) this.abort = null
    }
  }

  /** Stop the event subscription; the underlying OpenCode session stays stored. */
  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.busy = false
    this.abort?.abort()
  }
}

/**
 * When to use: Slice 1 needs the existing OpenCode service to act as a peer
 * runtime inside a room without changing legacy chats. Wraps `OpenCodePort`
 * and maps its events/prompts to the generic runtime contract.
 */
export class OpenCodeRuntimeAdapter implements RuntimeAdapter {
  readonly id: string
  readonly name?: string
  private readonly port: OpenCodePort
  private readonly now: () => number
  private readonly idFactory: () => string

  constructor(options: OpenCodeRuntimeAdapterOptions) {
    this.id = options.id ?? 'opencode'
    if (options.name) this.name = options.name
    this.port = options.port
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
  }

  /** Report availability from the existing OpenCode server status. */
  async probe(): Promise<RuntimeProbeResult> {
    try {
      const status = await this.port.status()
      return {
        available: status.status === 'connected',
        ...(status.version ? { version: status.version } : {}),
        ...(status.error
          ? { reason: status.error }
          : status.status !== 'connected'
            ? { reason: `OpenCode is ${status.status}` }
            : {})
      }
    } catch (error) {
      return {
        available: false,
        reason: error instanceof Error ? error.message : String(error)
      }
    }
  }

  /** Capabilities this adapter advertises; questions stay off for now. */
  async capabilities(): Promise<RuntimeCapabilities> {
    return capabilitySnapshot(CAPABILITY_OVERRIDES)
  }

  /** Create or reattach an OpenCode session for a peer room participant. */
  async openSession(request: OpenSessionRequest = {}): Promise<RuntimeSession> {
    const sessionId = sessionIdOf(request, this.idFactory)
    const metadata = request.metadata ?? {}
    const existing =
      typeof metadata.nativeRef === 'string'
        ? metadata.nativeRef
        : typeof metadata.opencodeSessionID === 'string'
          ? metadata.opencodeSessionID
          : undefined
    let nativeRef = existing
    if (!nativeRef) {
      const directory = request.workspace?.path?.trim()
      if (!directory) throw new Error('OpenCode session requires a workspace directory')
      const model = modelRef(request)
      const created = await this.port.createSession({
        botID: typeof metadata.botID === 'string' ? metadata.botID : 'harness-orchestrator',
        directory,
        ...(typeof metadata.title === 'string' ? { title: metadata.title } : {}),
        ...(typeof metadata.agent === 'string' ? { agent: metadata.agent } : {}),
        ...(model ? { model } : {})
      })
      nativeRef = created.id
    }
    return new OpenCodeRuntimeSession(sessionId, nativeRef, this.port, this.now, this.idFactory)
  }
}
