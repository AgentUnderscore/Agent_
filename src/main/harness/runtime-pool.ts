import { randomUUID } from 'node:crypto'
import type { WorkspaceRef } from '../../shared/harness/domain'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  Receipt,
  RuntimeCapabilities,
  RuntimeInput,
  RuntimeInputMode,
  RuntimeResponse,
  RuntimeSession
} from '../../shared/harness/runtime'
import type { Room, RoomParticipant } from '../../shared/harness/room'
import { sessionTuningOptions } from './records'
import type { RuntimeAdapterRegistry } from './registry'
import type { RoomRegistry } from './room-registry'
import type { HarnessStore } from './store'

/** Identifies the room participant a runtime event belongs to. */
export interface RuntimeEventContext {
  roomId: string
  handle: string
  sessionId: string
  /** Input that opened the turn producing this event, when known. */
  turnInput?: RuntimeInput
}

/** Result of admitting input to a participant runtime, including the chosen mode. */
export interface RuntimeSendResult {
  receipt: Receipt
  mode: RuntimeInputMode
}

/** Dependencies for the pool that owns live runtime sessions for room participants. */
export interface RuntimePoolOptions {
  registry: RuntimeAdapterRegistry
  sessions: HarnessStore
  rooms: RoomRegistry
  onEvent: (context: RuntimeEventContext, event: RuntimeEvent) => void | Promise<void>
  onError?: (context: RuntimeEventContext, error: Error) => void | Promise<void>
  now?: () => number
  idFactory?: () => string
}

interface RuntimeEntry {
  key: string
  context: RuntimeEventContext
  runtime: RuntimeSession
  capabilities: RuntimeCapabilities
  busy: boolean
  pendingTurns: number
  pendingInputs: Array<{ input: RuntimeInput }>
  currentTurn: { input: RuntimeInput } | null
  closed: boolean
  pump: Promise<void> | null
}

const RESERVED_PARTICIPANT_METADATA = new Set([
  'nativeRef',
  'fork',
  'claudeSessionId',
  'sessionRef',
  'codexThreadId',
  'threadId',
  'opencodeSessionID',
  'roomId',
  'handle',
  'title'
])

function participantKey(roomId: string, handle: string): string {
  return `${roomId}:${handle}`
}

function participantMetadata(metadata: Record<string, unknown> | undefined): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(metadata ?? {})) {
    if (!RESERVED_PARTICIPANT_METADATA.has(key)) cleaned[key] = value
  }
  return cleaned
}

function runtimeEnded(runtime: RuntimeSession): boolean {
  const probe = runtime as RuntimeSession & { isClosed?: () => boolean }
  return typeof probe.isClosed === 'function' ? probe.isClosed() : false
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

async function pumpEntry(entry: RuntimeEntry, options: RuntimePoolOptions): Promise<void> {
  try {
    for await (const event of entry.runtime.events()) {
      if (entry.closed) break
      if (event.type === 'turn.started') {
        entry.busy = true
        entry.currentTurn = entry.pendingInputs.shift() ?? null
      } else if (event.type === 'turn.ended') {
        entry.busy = false
        entry.pendingTurns = Math.max(0, entry.pendingTurns - 1)
      }
      const context = entry.currentTurn
        ? { ...entry.context, turnInput: entry.currentTurn.input }
        : entry.context
      await options.onEvent(context, event)
      if (event.type === 'turn.ended') entry.currentTurn = null
    }
  } catch (error) {
    if (!entry.closed) await options.onError?.(entry.context, asError(error))
  }
}

/**
 * When to use: the peer-room orchestrator needs to open per-participant
 * runtime sessions, route busy input by capability, and keep native session
 * bindings indexed for delegate-tool calls from OpenCode sessions.
 */
export class RuntimePool {
  private readonly entries = new Map<string, RuntimeEntry>()
  private readonly sessionIndex = new Map<string, RuntimeEventContext>()
  private readonly opening = new Map<string, Promise<RuntimeEventContext>>()
  private closed = false
  private readonly now: () => number
  private readonly idFactory: () => string

  constructor(private readonly options: RuntimePoolOptions) {
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
  }

  /** Open or reuse one participant's runtime session and start its event pump. */
  async open(room: Room, participant: RoomParticipant): Promise<RuntimeEventContext> {
    if (this.closed) throw new Error('Runtime pool is closed')
    const key = participantKey(room.id, participant.handle)
    const existing = this.entries.get(key)
    if (existing && !existing.closed && !runtimeEnded(existing.runtime)) return existing.context
    if (existing) {
      existing.closed = true
      this.entries.delete(key)
      this.sessionIndex.delete(existing.runtime.id)
      if (existing.runtime.nativeRef) this.sessionIndex.delete(existing.runtime.nativeRef)
    }
    const inFlight = this.opening.get(key)
    if (inFlight) return inFlight
    const task = this.openFresh(room, participant, key).finally(() => this.opening.delete(key))
    this.opening.set(key, task)
    return task
  }

  private async openFresh(
    room: Room,
    participant: RoomParticipant,
    key: string
  ): Promise<RuntimeEventContext> {
    const latest = this.options.rooms.get(room.id) ?? room
    const current = latest.participants.find((item) => item.handle === participant.handle)
    if (!current) throw new Error(`Participant not found: ${participant.handle}`)
    if (current.kind !== 'runtime' || !current.adapterId) {
      throw new Error(`Participant ${current.handle} is not runtime-backed`)
    }
    const adapter = this.options.registry.require(current.adapterId)
    const workspace = await this.options.rooms.bindParticipant(room.id, current.handle)
    const sessionId = current.sessionId ?? this.idFactory()
    this.options.rooms.attachSession(room.id, current.handle, sessionId)
    const previous = this.options.sessions.getSession(sessionId)
    const metadata: Record<string, unknown> = {
      ...participantMetadata(current.metadata),
      roomId: room.id,
      handle: current.handle,
      title: `${room.name} · ${current.name}`,
      ...(previous?.nativeRef ? { nativeRef: previous.nativeRef } : {})
    }
    const reasoningEffort =
      typeof current.metadata?.reasoningEffort === 'string'
        ? current.metadata.reasoningEffort
        : undefined
    const fastMode =
      typeof current.metadata?.fastMode === 'boolean' ? current.metadata.fastMode : undefined
    const mode = typeof current.metadata?.mode === 'string' ? current.metadata.mode : undefined
    const [capabilitiesResult, runtimeResult] = await Promise.allSettled([
      adapter.capabilities(),
      adapter.openSession({
        sessionId,
        ...(workspace ? { workspace } : {}),
        ...sessionTuningOptions({ model: current.model, reasoningEffort, fastMode }),
        ...(mode ? { mode } : {}),
        metadata
      })
    ])
    if (runtimeResult.status === 'fulfilled' && capabilitiesResult.status === 'rejected') {
      await runtimeResult.value.close().catch(() => undefined)
    }
    if (capabilitiesResult.status === 'rejected') throw capabilitiesResult.reason
    if (runtimeResult.status === 'rejected') throw runtimeResult.reason
    const capabilities = capabilitiesResult.value
    const runtime = runtimeResult.value
    if (this.closed) {
      await runtime.close().catch(() => undefined)
      throw new Error('Runtime pool is closed')
    }
    const nativeRef = runtime.nativeRef ?? runtime.id
    const now = this.now()
    const context: RuntimeEventContext = { roomId: room.id, handle: current.handle, sessionId }
    this.options.sessions.saveSession({
      id: sessionId,
      adapterId: adapter.id,
      nativeRef,
      workspace: (workspace ?? null) as WorkspaceRef | null,
      state: 'active',
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      metadata: { roomId: room.id, handle: current.handle, nativeSessionId: runtime.id }
    })
    const entry: RuntimeEntry = {
      key,
      context,
      runtime,
      capabilities,
      busy: false,
      pendingTurns: 0,
      pendingInputs: [],
      currentTurn: null,
      closed: false,
      pump: null
    }
    this.entries.set(key, entry)
    this.sessionIndex.set(runtime.id, context)
    this.sessionIndex.set(nativeRef, context)
    entry.pump = pumpEntry(entry, this.options)
    return context
  }

  /**
   * When to use: a follow-up or out-of-band answer targets a participant whose
   * runtime closed with the previous app run. Reopens it from the stored
   * session record only when the adapter advertises resume and reattaches the
   * same native session; returns false when the runtime was already live.
   */
  async resume(roomId: string, handle: string): Promise<boolean> {
    if (this.closed) throw new Error('Runtime pool is closed')
    const key = participantKey(roomId, handle)
    const existing = this.entries.get(key)
    if (existing && !existing.closed && !runtimeEnded(existing.runtime)) return false
    const room = this.options.rooms.get(roomId)
    if (!room) throw new Error(`Runtime cannot resume: room not found (${roomId})`)
    const participant = room.participants.find((item) => item.handle === handle)
    if (!participant || participant.kind !== 'runtime' || !participant.adapterId) {
      throw new Error(`Runtime cannot resume: participant ${handle} is not runtime-backed`)
    }
    const adapter = this.options.registry.require(participant.adapterId)
    const sessionId = participant.sessionId
    const stored = sessionId ? this.options.sessions.getSession(sessionId) : null
    if (!stored?.nativeRef) {
      throw new Error(`Runtime cannot resume: no stored session for ${handle}`)
    }
    const capabilities = await adapter.capabilities()
    if (!capabilities.resume) {
      throw new Error(
        `Runtime cannot resume: adapter "${adapter.id}" does not support session resume`
      )
    }
    const context = await this.open(room, participant)
    const openedKey = participantKey(context.roomId, context.handle)
    const opened = this.entries.get(openedKey)
    const nativeRef = opened?.runtime.nativeRef ?? opened?.runtime.id
    if (!opened || nativeRef !== stored.nativeRef) {
      if (opened) {
        opened.closed = true
        this.entries.delete(openedKey)
        this.sessionIndex.delete(opened.runtime.id)
        if (opened.runtime.nativeRef) this.sessionIndex.delete(opened.runtime.nativeRef)
        await opened.runtime.close().catch(() => undefined)
      }
      // openFresh persists the throwaway native ref before the mismatch check;
      // restore the stored binding so the participant's original session survives.
      this.options.sessions.saveSession(stored)
      throw new Error(
        `Runtime cannot resume: adapter "${adapter.id}" did not reattach the stored session`
      )
    }
    return true
  }

  /** Resolve the room participant that owns a native runtime session id. */
  resolve(nativeSessionId: string | undefined): RuntimeEventContext | null {
    if (!nativeSessionId) return null
    return this.sessionIndex.get(nativeSessionId) ?? null
  }

  /** Send input to an already-open participant runtime, respecting capabilities. */
  async send(
    roomId: string,
    handle: string,
    input: RuntimeInput,
    options: { prefer?: RuntimeInputMode } = {}
  ): Promise<RuntimeSendResult> {
    const entry = this.entries.get(participantKey(roomId, handle))
    if (!entry || entry.closed) {
      throw new Error(`Runtime session is not open for ${handle} in room ${roomId}`)
    }
    let mode: RuntimeInputMode
    if (options.prefer) mode = options.prefer
    else if (entry.busy) mode = entry.capabilities.steer ? 'steer' : 'queue'
    else mode = 'queue'
    const track = (): { input: RuntimeInput } => {
      const token = { input }
      entry.pendingInputs.push(token)
      entry.pendingTurns += 1
      return token
    }
    const untrack = (token: { input: RuntimeInput }): void => {
      const index = entry.pendingInputs.indexOf(token)
      if (index >= 0) entry.pendingInputs.splice(index, 1)
      entry.pendingTurns = Math.max(0, entry.pendingTurns - 1)
    }
    let token: { input: RuntimeInput } | null = mode === 'steer' ? null : track()
    let receipt: Receipt
    try {
      receipt = await entry.runtime.send(input, mode)
      if (receipt.status === 'rejected' && mode === 'steer' && entry.capabilities.queue) {
        mode = 'queue'
        token = track()
        receipt = await entry.runtime.send(input, mode)
      }
    } catch (error) {
      if (token) untrack(token)
      throw error
    }
    if (receipt.status === 'rejected' && token) untrack(token)
    return { receipt, mode }
  }

  /** Cancel the active turn and queued input for one participant runtime. */
  async cancel(roomId: string, handle: string): Promise<Receipt | null> {
    const entry = this.entries.get(participantKey(roomId, handle))
    if (!entry || entry.closed) return null
    const hadPending = entry.pendingTurns > 0
    const receipt = await entry.runtime.cancel()
    if (receipt.status === 'accepted') {
      entry.pendingTurns = hadPending ? 1 : 0
      if (!hadPending || entry.currentTurn) entry.pendingInputs = []
      else if (entry.pendingInputs.length > 1) entry.pendingInputs = entry.pendingInputs.slice(0, 1)
    } else if (receipt.status === 'rejected') {
      entry.pendingTurns = 0
    }
    return receipt
  }

  /** Whether the participant runtime is busy and/or still expects a turn boundary. */
  participantState(roomId: string, handle: string): { busy: boolean; pendingTurn: boolean } {
    const entry = this.entries.get(participantKey(roomId, handle))
    const open = Boolean(entry && !entry.closed)
    return {
      busy: open && entry!.busy,
      pendingTurn: open && entry!.pendingTurns > 0
    }
  }

  /** Answer a pending approval or question on a participant runtime. */
  async respond(
    roomId: string,
    handle: string,
    response: RuntimeResponse
  ): Promise<Receipt | null> {
    const entry = this.entries.get(participantKey(roomId, handle))
    if (!entry || entry.closed) return null
    return entry.runtime.respond(response)
  }

  /** Close every live runtime session and wait for its event pump to drain. */
  async close(): Promise<void> {
    this.closed = true
    await Promise.allSettled([...this.opening.values()])
    const entries = [...this.entries.values()]
    this.entries.clear()
    this.sessionIndex.clear()
    await Promise.allSettled(
      entries.map(async (entry) => {
        entry.closed = true
        await entry.runtime.close()
      })
    )
    await Promise.allSettled(entries.map((entry) => entry.pump))
  }
}
