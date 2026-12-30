import type { AppEvent } from '../../shared/events'
import type { RuntimeEvent, RuntimeTurnOutcome } from '../../shared/harness/events'

interface TurnState {
  turnId: string | null
  turnSeq: number
}

type EventBase = { sessionId: string; at: number; turnId?: string }

function outcomeOf(status: 'succeeded' | 'failed' | 'interrupted'): RuntimeTurnOutcome {
  if (status === 'succeeded') return 'completed'
  if (status === 'failed') return 'failed'
  return 'interrupted'
}

function approvalDetail(event: Extract<AppEvent, { type: 'approval.requested' }>): string {
  const parts = [event.approval.resources.join(', '), event.approval.message ?? ''].filter(Boolean)
  return parts.join(' — ')
}

function mapRunStatus(
  status: 'running' | 'succeeded' | 'failed' | 'interrupted',
  sessionId: string,
  at: number,
  state: TurnState
): RuntimeEvent | null {
  if (status === 'running') {
    if (state.turnId) return null
    state.turnId = `opencode-turn-${++state.turnSeq}`
    return { sessionId, at, type: 'turn.started', turnId: state.turnId }
  }
  const turnId = state.turnId ?? `opencode-turn-${++state.turnSeq}`
  state.turnId = null
  return { sessionId, at, turnId, type: 'turn.ended', outcome: outcomeOf(status) }
}

function mapToolUpdate(
  event: Extract<AppEvent, { type: 'tool.update' }>,
  base: EventBase,
  tools: Map<string, string>
): RuntimeEvent {
  const part = event.part
  if (part.status === 'completed' || part.status === 'error') {
    const name = part.name ?? tools.get(part.id)
    tools.delete(part.id)
    return {
      ...base,
      type: 'tool.result',
      callId: part.id,
      ...(name ? { name } : {}),
      ...(part.output !== undefined ? { output: part.output } : {}),
      ...(part.status === 'error' ? { isError: true } : {})
    }
  }
  if (!tools.has(part.id)) {
    const name = part.name ?? 'tool'
    tools.set(part.id, name)
    return {
      ...base,
      type: 'tool.call',
      callId: part.id,
      name,
      ...(part.input !== undefined ? { input: part.input } : {})
    }
  }
  return {
    ...base,
    type: 'tool.update',
    callId: part.id,
    ...(part.name ? { name: part.name } : {}),
    detail: part.status
  }
}

/**
 * When to use: the OpenCode runtime adapter consumes `OpenCodePort` app events
 * and needs them normalized into the orchestrator's `RuntimeEvent` contract
 * with turn boundaries derived from run status events.
 */
export class OpenCodeEventMapper {
  private readonly tools = new Map<string, string>()
  private readonly state: TurnState = { turnId: null, turnSeq: 0 }

  constructor(
    private readonly sessionId: string,
    private readonly now: () => number = Date.now
  ) {}

  /** Map one app event for this session, or null when it is not a runtime event. */
  map(event: AppEvent): RuntimeEvent | null {
    const at = this.now()
    if (event.type === 'run.status') {
      return mapRunStatus(event.status, this.sessionId, at, this.state)
    }
    const base = (): EventBase => ({
      sessionId: this.sessionId,
      at,
      ...(this.state.turnId ? { turnId: this.state.turnId } : {})
    })
    switch (event.type) {
      case 'text.delta':
        return { ...base(), type: 'text.delta', delta: event.delta }
      case 'reasoning.delta':
        return { ...base(), type: 'reasoning.delta', delta: event.delta }
      case 'tool.update':
        return mapToolUpdate(event, base(), this.tools)
      case 'approval.requested':
        return {
          ...base(),
          type: 'approval.requested',
          approvalId: event.approval.id,
          title: event.approval.action,
          detail: approvalDetail(event)
        }
      case 'approval.resolved':
        return {
          ...base(),
          type: 'approval.answered',
          approvalId: event.requestID,
          decision: event.decision === 'allow' ? 'approved' : 'denied'
        }
      case 'usage.updated':
        return {
          ...base(),
          type: 'usage',
          inputTokens: event.tokens.input,
          outputTokens: event.tokens.output,
          cachedTokens: event.tokens.cacheRead,
          cost: event.cost
        }
      case 'error':
        return { ...base(), type: 'error', message: event.message }
      case 'notice':
        return { ...base(), type: 'diagnostics', level: 'info', message: event.message }
      case 'compaction.ended':
        return { ...base(), type: 'compaction', summary: event.text }
      default:
        return null
    }
  }
}
