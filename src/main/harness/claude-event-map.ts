import type { RuntimeEvent } from '../../shared/harness/events'
import type { ClaudeSdkMessage } from './claude-sdk'
import { asRecord, num, str, type Rec } from './records'

interface StreamFlags {
  text: boolean
  thinking: boolean
}

interface MapperState {
  sessionId: string
  now: () => number
  turnId: string | null
  streams: Map<string, StreamFlags>
  emittedTextInTurn: boolean
  toolNames: Map<string, string>
  emittedToolCalls: Set<string>
  subagents: Set<string>
}

function baseOf(state: MapperState, parentCallId?: string): {
  sessionId: string
  at: number
  turnId?: string
  parentCallId?: string
} {
  return {
    sessionId: state.sessionId,
    at: state.now(),
    ...(state.turnId ? { turnId: state.turnId } : {}),
    ...(parentCallId ? { parentCallId } : {})
  }
}

function streamKey(parentCallId?: string): string {
  return parentCallId ?? 'main'
}

function flagsFor(state: MapperState, key: string): StreamFlags {
  let flags = state.streams.get(key)
  if (!flags) {
    flags = { text: false, thinking: false }
    state.streams.set(key, flags)
  }
  return flags
}

function announceSubagent(
  state: MapperState,
  events: RuntimeEvent[],
  callId: string,
  name?: string
): void {
  if (state.subagents.has(callId)) return
  state.subagents.add(callId)
  const known = name ?? state.toolNames.get(callId)
  events.push({
    ...baseOf(state),
    type: 'subagent.started',
    callId,
    ...(known ? { name: known } : {})
  })
}

function ensureParentSubagent(
  state: MapperState,
  events: RuntimeEvent[],
  parentCallId?: string
): void {
  if (!parentCallId) return
  announceSubagent(state, events, parentCallId)
}

function mapStreamEvent(state: MapperState, msg: Rec, parentCallId?: string): RuntimeEvent[] {
  const event = asRecord(msg.event) ?? {}
  const key = streamKey(parentCallId)
  switch (str(event.type)) {
    case 'message_start':
      state.streams.set(key, { text: false, thinking: false })
      return []
    case 'content_block_delta': {
      const delta = asRecord(event.delta) ?? {}
      if (delta.type === 'text_delta') {
        const text = str(delta.text)
        if (!text) return []
        flagsFor(state, key).text = true
        state.emittedTextInTurn = true
        return [{ ...baseOf(state, parentCallId), type: 'text.delta', delta: text }]
      }
      if (delta.type === 'thinking_delta') {
        const thinking = str(delta.thinking)
        if (!thinking) return []
        flagsFor(state, key).thinking = true
        return [{ ...baseOf(state, parentCallId), type: 'reasoning.delta', delta: thinking }]
      }
      return []
    }
    default:
      return []
  }
}

function contentBlocks(msg: Rec): Rec[] {
  const message = asRecord(msg.message) ?? {}
  if (!Array.isArray(message.content)) return []
  return message.content
    .map((raw) => asRecord(raw))
    .filter((block): block is Rec => Boolean(block))
}

function mapAssistant(state: MapperState, msg: Rec, parentCallId?: string): RuntimeEvent[] {
  const events: RuntimeEvent[] = []
  ensureParentSubagent(state, events, parentCallId)
  const key = streamKey(parentCallId)
  const flags = state.streams.get(key) ?? { text: false, thinking: false }
  state.streams.delete(key)
  for (const block of contentBlocks(msg)) {
    if (block.type === 'text') {
      const text = str(block.text)
      if (text && !flags.text) {
        state.emittedTextInTurn = true
        events.push({ ...baseOf(state, parentCallId), type: 'text.delta', delta: text })
      }
      continue
    }
    if (block.type === 'thinking') {
      const thinking = str(block.thinking)
      if (thinking && !flags.thinking) {
        events.push({ ...baseOf(state, parentCallId), type: 'reasoning.delta', delta: thinking })
      }
      continue
    }
    if (block.type === 'tool_use') {
      const callId = str(block.id)
      if (!callId || state.emittedToolCalls.has(callId)) continue
      state.emittedToolCalls.add(callId)
      const name = str(block.name) ?? 'tool'
      state.toolNames.set(callId, name)
      events.push({
        ...baseOf(state, parentCallId),
        type: 'tool.call',
        callId,
        name,
        ...(block.input !== undefined ? { input: block.input } : {})
      })
      if (name === 'Agent' || name === 'Task') {
        const input = asRecord(block.input) ?? {}
        announceSubagent(state, events, callId, name)
        const started = events[events.length - 1]
        if (started && started.type === 'subagent.started') {
          const prompt = str(input.prompt) ?? str(input.description)
          if (prompt) started.prompt = prompt
        }
      }
    }
  }
  return events
}

function mapToolResults(state: MapperState, msg: Rec, parentCallId?: string): RuntimeEvent[] {
  const events: RuntimeEvent[] = []
  ensureParentSubagent(state, events, parentCallId)
  for (const block of contentBlocks(msg)) {
    if (block.type !== 'tool_result') continue
    const callId = str(block.tool_use_id)
    if (!callId) continue
    const name = state.toolNames.get(callId)
    const isError = block.is_error === true
    events.push({
      ...baseOf(state, parentCallId),
      type: 'tool.result',
      callId,
      ...(name ? { name } : {}),
      ...(block.content !== undefined ? { output: block.content } : {}),
      ...(isError ? { isError: true } : {})
    })
    if (state.subagents.has(callId)) {
      events.push({
        ...baseOf(state, parentCallId),
        type: 'subagent.ended',
        callId,
        ...(isError ? { isError: true } : {})
      })
    }
  }
  return events
}

function mapToolProgress(state: MapperState, msg: Rec, parentCallId?: string): RuntimeEvent[] {
  const events: RuntimeEvent[] = []
  ensureParentSubagent(state, events, parentCallId)
  if (msg.heartbeat === true) return events
  const callId = str(msg.tool_use_id)
  if (!callId) return events
  const elapsed = num(msg.elapsed_time_seconds)
  events.push({
    ...baseOf(state, parentCallId),
    type: 'tool.update',
    callId,
    ...(str(msg.tool_name) ? { name: str(msg.tool_name) } : {}),
    ...(elapsed !== undefined ? { detail: `${Math.round(elapsed)}s` } : {})
  })
  return events
}

function mapRateLimit(state: MapperState, msg: Rec): RuntimeEvent[] {
  const info = asRecord(msg.rate_limit_info) ?? {}
  const rawStatus = str(info.status)
  const status =
    rawStatus === 'rejected' ? 'rejected' : rawStatus === 'allowed_warning' ? 'warning' : 'allowed'
  const utilization = num(info.utilization)
  const resetsAt = num(info.resetsAt)
  return [
    {
      ...baseOf(state),
      type: 'rate.limit',
      status,
      ...(str(info.rateLimitType) ? { rateLimitType: str(info.rateLimitType) } : {}),
      ...(utilization !== undefined ? { utilization } : {}),
      ...(resetsAt !== undefined ? { resetsAt } : {})
    }
  ]
}

function mapResult(
  state: MapperState,
  msg: Rec,
  options: { interrupted?: boolean } = {}
): RuntimeEvent[] {
  const events: RuntimeEvent[] = []
  const usage = asRecord(msg.usage) ?? {}
  const inputTokens = num(usage.input_tokens)
  const outputTokens = num(usage.output_tokens)
  const cachedTokens = num(usage.cache_read_input_tokens)
  const cost = num(msg.total_cost_usd)
  if (
    inputTokens !== undefined ||
    outputTokens !== undefined ||
    cachedTokens !== undefined ||
    cost !== undefined
  ) {
    events.push({
      ...baseOf(state),
      type: 'usage',
      ...(inputTokens !== undefined ? { inputTokens } : {}),
      ...(outputTokens !== undefined ? { outputTokens } : {}),
      ...(cachedTokens !== undefined ? { cachedTokens } : {}),
      ...(cost !== undefined ? { cost } : {})
    })
  }
  const subtype = str(msg.subtype)
  if (subtype === 'success' && msg.is_error !== true) {
    const result = str(msg.result)
    if (result && !state.emittedTextInTurn) {
      state.emittedTextInTurn = true
      events.push({ ...baseOf(state), type: 'text.delta', delta: result })
    }
    return events
  }
  if (!options.interrupted) {
    const errors = Array.isArray(msg.errors)
      ? msg.errors.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      : []
    events.push({
      ...baseOf(state),
      type: 'error',
      message: errors.join('; ') || `Claude turn failed (${subtype ?? 'error'})`,
      code: 'claude.result'
    })
  }
  return events
}

function mapSystem(state: MapperState, msg: Rec): RuntimeEvent[] {
  switch (str(msg.subtype)) {
    case 'compact_boundary':
      return [{ ...baseOf(state), type: 'compaction' }]
    case 'permission_denied': {
      const tool = str(msg.tool_name) ?? 'tool'
      const reason = str(msg.decision_reason_type)
      return [
        {
          ...baseOf(state),
          type: 'diagnostics',
          level: 'warn',
          message: `Claude denied ${tool}${reason ? ` (${reason})` : ''}.`,
          code: 'permission_denied'
        }
      ]
    }
    default:
      return []
  }
}

/**
 * When to use: a Claude runtime session receives SDK messages and needs them
 * normalized into the orchestrator's `RuntimeEvent` contract. Token deltas come
 * from `stream_event`; assistant messages only contribute fallback text and
 * tool calls, with subagent activity tagged by its parent call id.
 */
export class ClaudeEventMapper {
  private readonly state: MapperState

  constructor(sessionId: string, now: () => number = Date.now) {
    this.state = {
      sessionId,
      now,
      turnId: null,
      streams: new Map(),
      emittedTextInTurn: false,
      toolNames: new Map(),
      emittedToolCalls: new Set(),
      subagents: new Set()
    }
  }

  /** Reset per-turn fallback state when the session starts a new turn. */
  beginTurn(turnId: string): void {
    this.state.turnId = turnId
    this.state.emittedTextInTurn = false
    this.state.streams.clear()
    this.state.toolNames.clear()
    this.state.emittedToolCalls.clear()
    this.state.subagents.clear()
  }

  /** Clear the active turn id after a settled result. */
  endTurn(): void {
    this.state.turnId = null
    this.state.streams.clear()
  }

  /** Map one SDK message, returning zero or more normalized runtime events. */
  map(message: ClaudeSdkMessage, options: { interrupted?: boolean } = {}): RuntimeEvent[] {
    const msg = asRecord(message)
    if (!msg) return []
    const type = str(msg.type)
    const parentCallId = str(msg.parent_tool_use_id)
    switch (type) {
      case 'stream_event': {
        const events: RuntimeEvent[] = []
        if (parentCallId) ensureParentSubagent(this.state, events, parentCallId)
        return [...events, ...mapStreamEvent(this.state, msg, parentCallId)]
      }
      case 'assistant':
        return mapAssistant(this.state, msg, parentCallId)
      case 'user':
        return mapToolResults(this.state, msg, parentCallId)
      case 'tool_progress':
        return mapToolProgress(this.state, msg, parentCallId)
      case 'rate_limit_event':
        return mapRateLimit(this.state, msg)
      case 'result':
        return mapResult(this.state, msg, options)
      case 'system':
        return mapSystem(this.state, msg)
      default:
        return []
    }
  }
}
