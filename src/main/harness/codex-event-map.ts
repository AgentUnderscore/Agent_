import type { RuntimeEvent, RuntimeTurnOutcome } from '../../shared/harness/events'
import type { CodexNotification } from './codex-app-server'

type Rec = Record<string, unknown>

interface MapperState {
  sessionId: string
  now: () => number
  turnId: string | null
  textItems: Set<string>
}

interface EventBase {
  sessionId: string
  at: number
  turnId?: string
}

function asRecord(value: unknown): Rec | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function baseOf(state: MapperState, turnId?: string | null): EventBase {
  const resolved = turnId ?? state.turnId ?? undefined
  return {
    sessionId: state.sessionId,
    at: state.now(),
    ...(resolved ? { turnId: resolved } : {})
  }
}

function turnIdOf(params: Rec, fallback: string | null): string | undefined {
  const turn = asRecord(params.turn)
  return text(turn?.id) ?? text(params.turnId) ?? fallback ?? undefined
}

function outcomeOf(status: unknown): RuntimeTurnOutcome {
  if (status === 'completed') return 'completed'
  if (status === 'interrupted') return 'interrupted'
  return 'failed'
}

function mapTurnStarted(state: MapperState, params: Rec): RuntimeEvent[] {
  const turnId = turnIdOf(params, null)
  if (!turnId) return []
  state.turnId = turnId
  return [{ ...baseOf(state, turnId), type: 'turn.started', turnId }]
}

function mapTurnCompleted(state: MapperState, params: Rec): RuntimeEvent[] {
  const turn = asRecord(params.turn) ?? {}
  const turnId = turnIdOf(params, state.turnId) ?? 'codex-turn'
  const status = turn.status
  if (status === 'inProgress') return []
  const events: RuntimeEvent[] = []
  if (status !== 'completed' && status !== 'interrupted') {
    const error = asRecord(turn.error)
    events.push({
      ...baseOf(state, turnId),
      type: 'error',
      message: text(error?.message) ?? 'Codex turn failed',
      code: 'turn.failed'
    })
  }
  events.push({ ...baseOf(state, turnId), type: 'turn.ended', turnId, outcome: outcomeOf(status) })
  if (state.turnId === turnId) state.turnId = null
  state.textItems.clear()
  return events
}

function toolStart(item: Rec, base: EventBase): RuntimeEvent | null {
  const callId = text(item.id)
  if (!callId) return null
  switch (item.type) {
    case 'commandExecution':
      return {
        ...base,
        type: 'tool.call',
        callId,
        name: 'command',
        input: { command: item.command, cwd: item.cwd }
      }
    case 'fileChange':
      return {
        ...base,
        type: 'tool.call',
        callId,
        name: 'fileChange',
        input: { changes: item.changes }
      }
    case 'mcpToolCall':
      return {
        ...base,
        type: 'tool.call',
        callId,
        name: text(item.tool) ?? 'mcp',
        input: { server: item.server, arguments: item.arguments }
      }
    case 'dynamicToolCall':
      return {
        ...base,
        type: 'tool.call',
        callId,
        name: text(item.tool) ?? 'tool',
        input: item.arguments
      }
    case 'collabAgentToolCall':
      return {
        ...base,
        type: 'tool.call',
        callId,
        name: text(item.tool) ?? 'collab',
        input: { prompt: item.prompt, receiverThreadIds: item.receiverThreadIds }
      }
    case 'webSearch':
      return {
        ...base,
        type: 'tool.call',
        callId,
        name: 'webSearch',
        input: { query: item.query ?? item.action }
      }
    default:
      return null
  }
}

function failedStatus(status: unknown): boolean {
  return status === 'failed' || status === 'declined'
}

function toolResult(item: Rec, base: EventBase): RuntimeEvent | null {
  const callId = text(item.id)
  if (!callId) return null
  const finish = (name: string, output: unknown, isError: boolean): RuntimeEvent => ({
    ...base,
    type: 'tool.result',
    callId,
    name,
    output,
    ...(isError ? { isError: true } : {})
  })
  switch (item.type) {
    case 'commandExecution':
      return finish(
        'command',
        { output: item.aggregatedOutput ?? '', exitCode: item.exitCode ?? null },
        failedStatus(item.status)
      )
    case 'fileChange':
      return finish(
        'fileChange',
        { changes: item.changes, status: item.status },
        failedStatus(item.status)
      )
    case 'mcpToolCall':
      return finish(
        text(item.tool) ?? 'mcp',
        item.result ?? item.error ?? null,
        item.status === 'failed' || Boolean(item.error)
      )
    case 'dynamicToolCall':
      return finish(
        text(item.tool) ?? 'tool',
        item.contentItems ?? null,
        item.success === false || item.status === 'failed'
      )
    case 'collabAgentToolCall':
      return finish(
        text(item.tool) ?? 'collab',
        { status: item.status, agents: item.agentsStates },
        item.status === 'failed'
      )
    case 'webSearch':
      return finish('webSearch', item, false)
    default:
      return null
  }
}

function mapItemStarted(state: MapperState, params: Rec): RuntimeEvent[] {
  const item = asRecord(params.item)
  if (!item) return []
  const event = toolStart(item, baseOf(state, turnIdOf(params, state.turnId)))
  return event ? [event] : []
}

function mapItemCompleted(state: MapperState, params: Rec): RuntimeEvent[] {
  const item = asRecord(params.item)
  if (!item) return []
  const base = baseOf(state, turnIdOf(params, state.turnId))
  if (item.type === 'agentMessage') {
    const id = text(item.id)
    const message = text(item.text) ?? ''
    const streamed = id ? state.textItems.has(id) : false
    if (id) state.textItems.delete(id)
    return !streamed && message ? [{ ...base, type: 'text.delta', delta: message }] : []
  }
  const result = toolResult(item, base)
  return result ? [result] : []
}

function mapDelta(state: MapperState, params: Rec): RuntimeEvent[] {
  const delta = text(params.delta)
  if (!delta) return []
  return [{ ...baseOf(state, turnIdOf(params, state.turnId)), type: 'text.delta', delta }]
}

function mapReasoningDelta(state: MapperState, params: Rec): RuntimeEvent[] {
  const delta = text(params.delta)
  if (!delta) return []
  return [{ ...baseOf(state, turnIdOf(params, state.turnId)), type: 'reasoning.delta', delta }]
}

function mapPlan(state: MapperState, params: Rec): RuntimeEvent[] {
  const plan = Array.isArray(params.plan) ? params.plan : []
  const steps = plan.map((raw, index) => {
    const step = asRecord(raw) ?? {}
    const status =
      step.status === 'completed' ? 'done' : step.status === 'inProgress' ? 'active' : 'pending'
    return { id: `plan-${index}`, title: text(step.step) ?? '', status } as const
  })
  return [
    {
      ...baseOf(state, turnIdOf(params, state.turnId)),
      type: 'plan.updated',
      steps
    }
  ]
}

function mapUsage(state: MapperState, params: Rec): RuntimeEvent[] {
  const usage = asRecord(params.tokenUsage) ?? {}
  const last = asRecord(usage.last) ?? asRecord(usage.total) ?? {}
  const num = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined
  return [
    {
      ...baseOf(state, turnIdOf(params, state.turnId)),
      type: 'usage',
      ...(num(last.inputTokens) !== undefined ? { inputTokens: num(last.inputTokens) } : {}),
      ...(num(last.outputTokens) !== undefined ? { outputTokens: num(last.outputTokens) } : {}),
      ...(num(last.cachedInputTokens) !== undefined
        ? { cachedTokens: num(last.cachedInputTokens) }
        : {})
    }
  ]
}

function mapError(state: MapperState, params: Rec): RuntimeEvent[] {
  const error = asRecord(params.error) ?? {}
  return [
    {
      ...baseOf(state, turnIdOf(params, state.turnId)),
      type: 'error',
      message: text(error.message) ?? 'Codex reported an error',
      code: 'codex.error'
    }
  ]
}

function mapNotification(state: MapperState, method: string, params: Rec): RuntimeEvent[] {
  switch (method) {
    case 'turn/started':
      return mapTurnStarted(state, params)
    case 'turn/completed':
      return mapTurnCompleted(state, params)
    case 'item/agentMessage/delta': {
      if (!text(params.delta)) return []
      const itemId = text(params.itemId)
      if (itemId) state.textItems.add(itemId)
      return mapDelta(state, params)
    }
    case 'item/reasoning/summaryTextDelta':
    case 'item/reasoning/textDelta':
      return mapReasoningDelta(state, params)
    case 'item/commandExecution/outputDelta': {
      const delta = text(params.delta) ?? ''
      if (!delta) return []
      return [
        {
          ...baseOf(state, turnIdOf(params, state.turnId)),
          type: 'tool.update',
          callId: text(params.itemId) ?? 'command',
          name: 'command',
          detail: delta.slice(-4000)
        }
      ]
    }
    case 'item/fileChange/patchUpdated': {
      const changes = Array.isArray(params.changes) ? params.changes.length : 0
      return [
        {
          ...baseOf(state, turnIdOf(params, state.turnId)),
          type: 'tool.update',
          callId: text(params.itemId) ?? 'fileChange',
          name: 'fileChange',
          detail: `${changes} file change(s)`
        }
      ]
    }
    case 'item/started':
      return mapItemStarted(state, params)
    case 'item/completed':
      return mapItemCompleted(state, params)
    case 'turn/plan/updated':
      return mapPlan(state, params)
    case 'turn/diff/updated': {
      const diff = text(params.diff) ?? ''
      return [
        {
          ...baseOf(state, turnIdOf(params, state.turnId)),
          type: 'diff.updated',
          diff
        }
      ]
    }
    case 'thread/tokenUsage/updated':
      return mapUsage(state, params)
    case 'thread/compacted':
      return [{ ...baseOf(state, state.turnId), type: 'compaction' }]
    case 'error':
      return mapError(state, params)
    case 'thread/status/changed': {
      const status = asRecord(params.status)
      if (status?.type !== 'systemError') return []
      return [
        {
          ...baseOf(state, state.turnId),
          type: 'diagnostics',
          level: 'error',
          message: 'Codex thread entered a system error state.',
          code: 'thread.systemError'
        }
      ]
    }
    default:
      return []
  }
}

/**
 * When to use: the Codex runtime adapter receives app-server notifications and
 * needs them normalized into the orchestrator's `RuntimeEvent` contract, with
 * fallback text emission when a server sends only completed messages.
 */
export class CodexEventMapper {
  private readonly state: MapperState

  constructor(sessionId: string, now: () => number = Date.now) {
    this.state = { sessionId, now, turnId: null, textItems: new Set() }
  }

  /** Map one app-server notification into zero or more normalized runtime events. */
  map(notification: CodexNotification): RuntimeEvent[] {
    const params = asRecord(notification.params) ?? {}
    return mapNotification(this.state, notification.method, params)
  }
}
