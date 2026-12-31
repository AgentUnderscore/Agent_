import type { RuntimeEvent } from '../../../../shared/harness/events'
import type { RoomSnapshot, StoredRoomEvent } from '../../../../shared/harness/room'

/** Fields shared by every unresolved room prompt. */
export interface PendingPromptBase {
  /** Collision-safe tuple key for one room/session/kind/prompt identity. */
  key: string
  sessionId: string
  handle: string
  adapterId: string
  turnId?: string
  seq: number
}

/** One unresolved approval prompt awaiting a decision. */
export interface PendingApprovalPrompt extends PendingPromptBase {
  kind: 'approval'
  approvalId: string
  title: string
  detail?: string
}

/** One unresolved question prompt awaiting an answer. */
export interface PendingQuestionPrompt extends PendingPromptBase {
  kind: 'question'
  questionId: string
  prompt: string
  options?: string[]
}

/** A pending prompt shown in the room interaction section. */
export type PendingPrompt = PendingApprovalPrompt | PendingQuestionPrompt

/** Build the collision-safe tuple key for one room prompt. */
export function promptKey(
  roomId: string,
  sessionId: string,
  kind: PendingPrompt['kind'],
  id: string
): string {
  return JSON.stringify([roomId, sessionId, kind, id])
}

interface ParticipantBinding {
  handle: string
  adapterId: string
}

function participantBindings(snapshot: RoomSnapshot): Map<string, ParticipantBinding> {
  const bindings = new Map<string, ParticipantBinding>()
  for (const participant of snapshot.participants) {
    if (!participant.sessionId || bindings.has(participant.sessionId)) continue
    bindings.set(participant.sessionId, {
      handle: participant.handle,
      adapterId: participant.adapterId ?? ''
    })
  }
  return bindings
}

function isSameTurn(resolvedTurn: string | null, requestTurn: string | undefined): boolean {
  if (resolvedTurn === null) return requestTurn === undefined
  if (requestTurn === undefined) return true
  return resolvedTurn === requestTurn
}

interface DerivationState {
  roomId: string
  bindings: Map<string, ParticipantBinding>
  pending: Map<string, PendingPrompt>
  /** Resolved identities per turn context, to block same-turn resurrection. */
  resolved: Map<string, Set<string | null>>
}

function isResolved(state: DerivationState, key: string, requestTurn: string | undefined): boolean {
  const tombstones = state.resolved.get(key)
  if (!tombstones) return false
  for (const resolvedTurn of tombstones) {
    if (isSameTurn(resolvedTurn, requestTurn)) return true
  }
  return false
}

function dropPrompt(state: DerivationState, key: string, turnId: string | null): void {
  state.pending.delete(key)
  const tombstones = state.resolved.get(key) ?? new Set<string | null>()
  tombstones.add(turnId)
  state.resolved.set(key, tombstones)
}

function requestPrompt(
  state: DerivationState,
  stored: StoredRoomEvent,
  base: {
    sessionId: string
    kind: PendingPrompt['kind']
    id: string
    turnId?: string
  },
  build: (promptBase: PendingPromptBase) => PendingApprovalPrompt | PendingQuestionPrompt
): void {
  const binding = state.bindings.get(base.sessionId)
  if (!binding) return
  const key = promptKey(state.roomId, base.sessionId, base.kind, base.id)
  if (state.pending.has(key)) return
  if (isResolved(state, key, base.turnId)) return
  const promptBase: PendingPromptBase = {
    key,
    sessionId: base.sessionId,
    handle: binding.handle,
    adapterId: binding.adapterId,
    ...(base.turnId !== undefined ? { turnId: base.turnId } : {}),
    seq: stored.seq
  }
  state.pending.set(key, build(promptBase))
}

function handleRuntimeEvent(
  state: DerivationState,
  stored: StoredRoomEvent,
  sessionId: string,
  event: RuntimeEvent
): void {
  switch (event.type) {
    case 'approval.requested':
      requestPrompt(
        state,
        stored,
        { sessionId, kind: 'approval', id: event.approvalId, turnId: event.turnId },
        (base) => ({
          ...base,
          kind: 'approval',
          approvalId: event.approvalId,
          title: event.title,
          ...(event.detail !== undefined ? { detail: event.detail } : {})
        })
      )
      return
    case 'question.requested':
      requestPrompt(
        state,
        stored,
        { sessionId, kind: 'question', id: event.questionId, turnId: event.turnId },
        (base) => ({
          ...base,
          kind: 'question',
          questionId: event.questionId,
          prompt: event.prompt,
          ...(event.options !== undefined ? { options: event.options } : {})
        })
      )
      return
    case 'approval.answered':
    case 'question.answered': {
      const kind = event.type === 'approval.answered' ? 'approval' : 'question'
      const id = event.type === 'approval.answered' ? event.approvalId : event.questionId
      const key = promptKey(state.roomId, sessionId, kind, id)
      const pending = state.pending.get(key)
      dropPrompt(state, key, pending?.turnId ?? event.turnId ?? null)
      return
    }
    case 'turn.ended': {
      const endTurn = event.turnId || undefined
      for (const [key, prompt] of state.pending) {
        if (prompt.sessionId !== sessionId) continue
        const matchesTurn =
          endTurn === undefined || prompt.turnId === undefined || prompt.turnId === endTurn
        if (!matchesTurn) continue
        dropPrompt(state, key, prompt.turnId ?? endTurn ?? null)
      }
      return
    }
    default:
      return
  }
}

/** Derive unresolved room prompts from one snapshot; events arrive in seq order. */
export function pendingRoomPrompts(snapshot: RoomSnapshot): PendingPrompt[] {
  const state: DerivationState = {
    roomId: snapshot.room.id,
    bindings: participantBindings(snapshot),
    pending: new Map(),
    resolved: new Map()
  }
  for (const stored of snapshot.events) {
    if (stored.type !== 'runtime') continue
    handleRuntimeEvent(state, stored, stored.sessionId, stored.event)
  }
  return [...state.pending.values()]
}
