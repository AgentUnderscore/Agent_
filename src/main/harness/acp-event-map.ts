import type { SessionNotification } from '@agentclientprotocol/sdk'
import type { RuntimeEvent } from '../../shared/harness/events'
import { toolContentText } from './acp-tool-content'
import { asRecord, asString, num, str, type Rec } from './records'

interface MapperState {
  sessionId: string
  now: () => number
  turnId: string | null
  toolNames: Map<string, string>
  terminalCalls: Set<string>
  emittedDiffs: Set<string>
}

function baseOf(state: MapperState): { sessionId: string; at: number; turnId?: string } {
  return {
    sessionId: state.sessionId,
    at: state.now(),
    ...(state.turnId ? { turnId: state.turnId } : {})
  }
}

function chunkText(update: Rec): string | undefined {
  const content = asRecord(update.content)
  if (!content) return undefined
  if (content.type !== 'text') return undefined
  const text = str(content.text)
  return text || undefined
}

function toolNameOf(update: Rec): string {
  return asString(update.name) ?? asString(update.title) ?? asString(update.kind) ?? 'tool'
}

function toolDetail(update: Rec): string | undefined {
  const title = asString(update.title)
  if (title) return title
  const content = toolContentText(update.content)
  if (content) return content
  if (update.rawInput !== undefined) {
    try {
      const serialized = JSON.stringify(update.rawInput)
      if (serialized && serialized !== '{}') return serialized.slice(0, 800)
    } catch {
      // Unserializable input still has the call title/name.
    }
  }
  return asString(update.status)
}

function toolOutput(update: Rec): unknown {
  if (update.rawOutput !== undefined) return update.rawOutput
  const content = toolContentText(update.content)
  if (content !== undefined) return content
  return asString(update.title)
}

function diffContentText(update: Rec): { path: string; text: string } | null {
  if (!Array.isArray(update.content)) return null
  const parts: string[] = []
  let firstPath = ''
  for (const raw of update.content) {
    const item = asRecord(raw)
    if (!item || item.type !== 'diff') continue
    const path = asString(item.path)
    if (!path) continue
    if (!firstPath) firstPath = path
    const oldText = typeof item.oldText === 'string' ? item.oldText : ''
    const newText = typeof item.newText === 'string' ? item.newText : ''
    parts.push(`--- ${path}\n+++ ${path}\n-${oldText}\n+${newText}`)
  }
  if (!firstPath || parts.length === 0) return null
  return { path: firstPath, text: parts.join('\n').slice(0, 8000) }
}

function mapToolCall(state: MapperState, update: Rec, events: RuntimeEvent[]): void {
  const callId = asString(update.toolCallId)
  if (!callId) return
  const title = asString(update.title)
  const knownName = state.toolNames.get(callId)
  const name = knownName ?? toolNameOf(update)
  if (!state.toolNames.has(callId)) {
    state.toolNames.set(callId, name)
    events.push({
      ...baseOf(state),
      type: 'tool.call',
      callId,
      name,
      ...(update.rawInput !== undefined ? { input: update.rawInput } : {})
    })
  }
  const diff = diffContentText(update)
  if (diff) {
    const key = `${callId}:${diff.path}`
    if (!state.emittedDiffs.has(key)) {
      state.emittedDiffs.add(key)
      events.push({ ...baseOf(state), type: 'diff.updated', diff: diff.text })
    }
  }
  const status = asString(update.status)
  if (status === 'completed' || status === 'failed') {
    if (state.terminalCalls.has(callId)) return
    state.terminalCalls.add(callId)
    const output = toolOutput(update)
    events.push({
      ...baseOf(state),
      type: 'tool.result',
      callId,
      name: title ?? name,
      ...(output !== undefined ? { output } : {}),
      ...(status === 'failed' ? { isError: true } : {})
    })
    return
  }
  if (knownName !== undefined) {
    const detail = toolDetail(update)
    if (detail) {
      events.push({
        ...baseOf(state),
        type: 'tool.update',
        callId,
        name: title ?? name,
        detail
      })
    }
  }
}

function mapPlan(update: Rec, state: MapperState): RuntimeEvent[] {
  const plan = Array.isArray(update.entries)
    ? update.entries
    : Array.isArray(update.plan)
      ? update.plan
      : []
  const steps = plan.map((raw, index) => {
    const step = asRecord(raw) ?? {}
    const rawStatus = asString(step.status)
    const status =
      rawStatus === 'completed' ? 'done' : rawStatus === 'in_progress' ? 'active' : 'pending'
    return {
      id: `plan-${index}`,
      title: asString(step.content) ?? asString(step.title) ?? asString(step.step) ?? '',
      status: status as 'pending' | 'active' | 'done'
    }
  })
  return [{ ...baseOf(state), type: 'plan.updated', steps }]
}

function mapUsage(update: Rec, state: MapperState): RuntimeEvent[] {
  const used = num(update.used)
  const size = num(update.size)
  const costRecord = asRecord(update.cost)
  const cost = num(costRecord?.amount) ?? num(update.cost)
  if (used === undefined && size === undefined && cost === undefined) return []
  return [
    {
      ...baseOf(state),
      type: 'usage',
      ...(used !== undefined ? { contextUsed: used } : {}),
      ...(size !== undefined ? { contextSize: size } : {}),
      ...(cost !== undefined ? { cost } : {})
    }
  ]
}

function summaryText(summary: unknown): string | undefined {
  if (!Array.isArray(summary)) return undefined
  const text = summary
    .map((raw) => {
      const block = asRecord(raw)
      return block?.type === 'text' && typeof block.text === 'string' ? block.text : ''
    })
    .filter(Boolean)
    .join('')
  return text.trim() || undefined
}

function mapCompaction(update: Rec, state: MapperState): RuntimeEvent[] {
  const status = asString(update.status)
  if (status === 'in_progress') return []
  if (status === 'failed') {
    return [
      {
        ...baseOf(state),
        type: 'diagnostics',
        level: 'warn',
        message: asString(update.error) ?? 'ACP compaction failed',
        code: 'acp.compaction'
      }
    ]
  }
  const summary = summaryText(update.summary)
  return [{ ...baseOf(state), type: 'compaction', ...(summary ? { summary } : {}) }]
}

function mapNotice(update: Rec, state: MapperState): RuntimeEvent[] {
  const title = asString(update.title) ?? 'ACP notice'
  const description = asString(update.description)
  const severity = asString(update.severity)
  const level = severity === 'error' ? 'error' : severity === 'warning' ? 'warn' : 'info'
  return [
    {
      ...baseOf(state),
      type: 'diagnostics',
      level,
      message: description ? `${title}: ${description}` : title,
      code: 'acp.notice'
    }
  ]
}

function mapUpdate(state: MapperState, update: Rec): RuntimeEvent[] {
  const kind = asString(update.sessionUpdate)
  const events: RuntimeEvent[] = []
  switch (kind) {
    case 'agent_message_chunk': {
      const delta = chunkText(update)
      if (delta) events.push({ ...baseOf(state), type: 'text.delta', delta })
      return events
    }
    case 'agent_thought_chunk': {
      const delta = chunkText(update)
      if (delta) events.push({ ...baseOf(state), type: 'reasoning.delta', delta })
      return events
    }
    case 'user_message_chunk':
      return events
    case 'tool_call':
      mapToolCall(state, update, events)
      return events
    case 'tool_call_update':
      mapToolCall(state, update, events)
      return events
    case 'plan':
      return mapPlan(update, state)
    case 'usage_update':
      return mapUsage(update, state)
    case 'notice':
      return mapNotice(update, state)
    case 'compaction_update':
      return mapCompaction(update, state)
    default:
      return events
  }
}

/**
 * When to use: an ACP runtime session receives `session/update` notifications
 * and needs their message chunks, thoughts, tool lifecycles, plans, usage and
 * notices normalized into the orchestrator's runtime event contract. The
 * session owns turn boundaries and prompt completion; the mapper only tags
 * current-turn updates.
 */
export class AcpEventMapper {
  private readonly state: MapperState

  constructor(sessionId: string, now: () => number = Date.now) {
    this.state = {
      sessionId,
      now,
      turnId: null,
      toolNames: new Map(),
      terminalCalls: new Set(),
      emittedDiffs: new Set()
    }
  }

  /** Tag subsequent updates with a new turn and reset per-turn tool tracking. */
  beginTurn(turnId: string): void {
    this.state.turnId = turnId
    this.state.toolNames.clear()
    this.state.terminalCalls.clear()
    this.state.emittedDiffs.clear()
  }

  /** Clear the active turn after a prompt settles. */
  endTurn(): void {
    this.state.turnId = null
  }

  /** Map one ACP session notification into zero or more runtime events. */
  map(notification: SessionNotification | unknown): RuntimeEvent[] {
    const record = asRecord(notification)
    if (!record) return []
    const update = asRecord(record.update)
    if (!update) return []
    return mapUpdate(this.state, update)
  }
}
