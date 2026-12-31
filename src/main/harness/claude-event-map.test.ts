import { describe, expect, it } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import { ClaudeEventMapper } from './claude-event-map'
import type { ClaudeSdkMessage } from './claude-sdk'

const SESSION = 'sess-1'
const NOW = 1_700_000_000_000

function makeMapper(): ClaudeEventMapper {
  return new ClaudeEventMapper(SESSION, () => NOW)
}

function map(
  mapper: ClaudeEventMapper,
  message: Record<string, unknown> | null,
  options: { interrupted?: boolean } = {}
): RuntimeEvent[] {
  return mapper.map(message as unknown as ClaudeSdkMessage, options)
}

function startTurn(mapper: ClaudeEventMapper, turnId = 'turn-1'): void {
  mapper.beginTurn(turnId)
}

function textDelta(text: string): Record<string, unknown> {
  return {
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text } }
  }
}

function thinkingDelta(thinking: string): Record<string, unknown> {
  return {
    type: 'stream_event',
    event: {
      type: 'content_block_delta',
      delta: { type: 'thinking_delta', thinking }
    }
  }
}

describe('ClaudeEventMapper stream events', () => {
  it('maps text and thinking deltas with the active turn', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(map(mapper, textDelta('Hello'))).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'text.delta', delta: 'Hello' }
    ])
    expect(map(mapper, thinkingDelta('Plan'))).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'reasoning.delta', delta: 'Plan' }
    ])
  })

  it('ignores empty deltas, message_start and unknown stream events', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(map(mapper, textDelta(''))).toEqual([])
    expect(map(mapper, thinkingDelta(''))).toEqual([])
    expect(
      map(mapper, {
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{}' } }
      })
    ).toEqual([])
    expect(
      map(mapper, { type: 'stream_event', event: { type: 'message_start', message: {} } })
    ).toEqual([])
    expect(map(mapper, { type: 'stream_event' })).toEqual([])
  })

  it('announces a parent subagent once and tags forwarded stream deltas', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(map(mapper, { ...textDelta('Hi'), parent_tool_use_id: 'call-1' })).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'subagent.started', callId: 'call-1' },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        parentCallId: 'call-1',
        type: 'text.delta',
        delta: 'Hi'
      }
    ])
    expect(map(mapper, { ...thinkingDelta('Why'), parent_tool_use_id: 'call-1' })).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        parentCallId: 'call-1',
        type: 'reasoning.delta',
        delta: 'Why'
      }
    ])
  })

  it('resets stream flags on message_start and omits turnId when idle', () => {
    const mapper = makeMapper()
    expect(map(mapper, textDelta('Idle'))).toEqual([
      { sessionId: SESSION, at: NOW, type: 'text.delta', delta: 'Idle' }
    ])

    startTurn(mapper, 'turn-2')
    map(mapper, {
      type: 'stream_event',
      event: { type: 'message_start', message: {} }
    })
    expect(
      map(mapper, {
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'Fallback' }] }
      })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-2', type: 'text.delta', delta: 'Fallback' }
    ])
  })
})

describe('ClaudeEventMapper assistant messages', () => {
  it('emits fallback text and thinking when nothing streamed for the block type', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(mapper, {
        type: 'assistant',
        message: {
          content: [
            { type: 'text', text: 'Full answer' },
            { type: 'thinking', thinking: 'Thought' },
            { type: 'text', text: '' }
          ]
        }
      })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'text.delta', delta: 'Full answer' },
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'reasoning.delta', delta: 'Thought' }
    ])
  })

  it('suppresses fallback blocks that were already streamed', () => {
    const streamedText = makeMapper()
    startTurn(streamedText)
    map(streamedText, textDelta('Streamed'))
    expect(
      map(streamedText, {
        type: 'assistant',
        message: {
          content: [
            { type: 'text', text: 'Streamed done' },
            { type: 'thinking', thinking: 'Unstreamed thought' }
          ]
        }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'reasoning.delta',
        delta: 'Unstreamed thought'
      }
    ])

    const streamedAll = makeMapper()
    startTurn(streamedAll)
    map(streamedAll, textDelta('Text'))
    map(streamedAll, thinkingDelta('Thought'))
    expect(
      map(streamedAll, {
        type: 'assistant',
        message: {
          content: [
            { type: 'text', text: 'Text done' },
            { type: 'thinking', thinking: 'Thought done' }
          ]
        }
      })
    ).toEqual([])
  })

  it('maps tool_use blocks, dedupes by callId and defaults the tool name', () => {
    const mapper = makeMapper()
    startTurn(mapper)
    const message = {
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: 'call-1', name: 'Read', input: { file: 'a.ts' } },
          { type: 'tool_use', id: 'call-1', name: 'Read', input: { file: 'a.ts' } },
          { type: 'tool_use', id: 'call-2' },
          { type: 'tool_use', name: 'NoId' }
        ]
      }
    }

    const events = map(mapper, message)
    expect(events).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.call',
        callId: 'call-1',
        name: 'Read',
        input: { file: 'a.ts' }
      },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.call',
        callId: 'call-2',
        name: 'tool'
      }
    ])
    expect(map(mapper, message)).toEqual([])
  })

  it.each([
    { toolName: 'Agent', input: { prompt: 'Do the task' }, prompt: 'Do the task' },
    { toolName: 'Task', input: { description: 'Task description' }, prompt: 'Task description' },
    { toolName: 'Agent', input: {}, prompt: undefined }
  ])(
    'announces a subagent for $toolName input $input',
    ({ toolName, input, prompt }) => {
      const mapper = makeMapper()
      startTurn(mapper)

      const events = map(mapper, {
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'call-9', name: toolName, input }] }
      })

      expect(events).toEqual([
        {
          sessionId: SESSION,
          at: NOW,
          turnId: 'turn-1',
          type: 'tool.call',
          callId: 'call-9',
          name: toolName,
          input
        },
        {
          sessionId: SESSION,
          at: NOW,
          turnId: 'turn-1',
          type: 'subagent.started',
          callId: 'call-9',
          name: toolName,
          ...(prompt ? { prompt } : {})
        }
      ])
    }
  )

  it('tags forwarded assistant events with the parent call id and resolves the subagent name', () => {
    const mapper = makeMapper()
    startTurn(mapper)
    map(mapper, {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 'call-2', name: 'Read' }] }
    })

    const events = map(mapper, {
      type: 'assistant',
      parent_tool_use_id: 'call-2',
      message: {
        content: [
          { type: 'text', text: 'Nested text' },
          { type: 'tool_use', id: 'call-3', name: 'Grep', input: { pattern: 'x' } }
        ]
      }
    })
    expect(events).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'subagent.started',
        callId: 'call-2',
        name: 'Read'
      },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        parentCallId: 'call-2',
        type: 'text.delta',
        delta: 'Nested text'
      },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        parentCallId: 'call-2',
        type: 'tool.call',
        callId: 'call-3',
        name: 'Grep',
        input: { pattern: 'x' }
      }
    ])
    expect(
      map(mapper, {
        type: 'assistant',
        parent_tool_use_id: 'call-2',
        message: { content: [{ type: 'text', text: 'More' }] }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        parentCallId: 'call-2',
        type: 'text.delta',
        delta: 'More'
      }
    ])
  })

  it('ignores malformed assistant content', () => {
    const mapper = makeMapper()
    startTurn(mapper)
    expect(map(mapper, { type: 'assistant' })).toEqual([])
    expect(map(mapper, { type: 'assistant', message: { content: 'bad' } })).toEqual([])
    expect(map(mapper, { type: 'assistant', message: { content: [null, 'bad'] } })).toEqual([])
  })
})

describe('ClaudeEventMapper tool results and progress', () => {
  it('maps tool_result blocks with resolved names and error flags', () => {
    const mapper = makeMapper()
    startTurn(mapper)
    map(mapper, {
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: 'call-1', name: 'Bash', input: { command: 'ls' } },
          { type: 'tool_use', id: 'call-2', name: 'Read' }
        ]
      }
    })

    expect(
      map(mapper, {
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 'call-1', content: 'ok' },
            {
              type: 'tool_result',
              tool_use_id: 'call-2',
              content: [{ type: 'text', text: 'failed' }],
              is_error: true
            },
            { type: 'text', text: 'ignored' },
            { type: 'tool_result', content: 'missing id' }
          ]
        }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.result',
        callId: 'call-1',
        name: 'Bash',
        output: 'ok'
      },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.result',
        callId: 'call-2',
        name: 'Read',
        output: [{ type: 'text', text: 'failed' }],
        isError: true
      }
    ])
  })

  it('ends a subagent when its tool_result arrives and omits absent output', () => {
    const mapper = makeMapper()
    startTurn(mapper)
    map(mapper, {
      type: 'assistant',
      message: {
        content: [{ type: 'tool_use', id: 'agent-1', name: 'Agent', input: { prompt: 'go' } }]
      }
    })

    expect(
      map(mapper, {
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'agent-1', is_error: true }]
        }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.result',
        callId: 'agent-1',
        name: 'Agent',
        isError: true
      },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'subagent.ended',
        callId: 'agent-1',
        isError: true
      }
    ])
  })

  it('tags forwarded tool results and announces the parent subagent', () => {
    const mapper = makeMapper()
    startTurn(mapper)
    expect(
      map(mapper, {
        type: 'user',
        parent_tool_use_id: 'agent-2',
        message: { content: [{ type: 'tool_result', tool_use_id: 'call-4', content: 'ok' }] }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'subagent.started',
        callId: 'agent-2'
      },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        parentCallId: 'agent-2',
        type: 'tool.result',
        callId: 'call-4',
        output: 'ok'
      }
    ])
  })

  it('maps non-heartbeat tool progress updates with rounded elapsed seconds', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(mapper, {
        type: 'tool_progress',
        tool_use_id: 'call-1',
        tool_name: 'Bash',
        elapsed_time_seconds: 2.4
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.update',
        callId: 'call-1',
        name: 'Bash',
        detail: '2s'
      }
    ])
    expect(
      map(mapper, { type: 'tool_progress', tool_use_id: 'call-1', elapsed_time_seconds: 12 })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.update',
        callId: 'call-1',
        detail: '12s'
      }
    ])
    expect(
      map(mapper, {
        type: 'tool_progress',
        tool_use_id: 'call-1',
        tool_name: 'Bash',
        elapsed_time_seconds: 'bad'
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.update',
        callId: 'call-1',
        name: 'Bash'
      }
    ])
  })

  it('ignores heartbeat progress and progress without a tool call id', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(mapper, {
        type: 'tool_progress',
        tool_use_id: 'call-1',
        tool_name: 'Bash',
        heartbeat: true,
        elapsed_time_seconds: 3
      })
    ).toEqual([])
    expect(
      map(mapper, { type: 'tool_progress', tool_name: 'Bash', elapsed_time_seconds: 3 })
    ).toEqual([])
  })
})

describe('ClaudeEventMapper rate limits, system and results', () => {
  it.each([
    { raw: 'rejected', expected: 'rejected' },
    { raw: 'allowed_warning', expected: 'warning' },
    { raw: 'allowed', expected: 'allowed' },
    { raw: 'something_else', expected: 'allowed' },
    { raw: undefined, expected: 'allowed' }
  ])('maps rate_limit_event status $raw to $expected', ({ raw, expected }) => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(mapper, {
        type: 'rate_limit_event',
        rate_limit_info: {
          ...(raw !== undefined ? { status: raw } : {}),
          rateLimitType: 'five_hour',
          utilization: 0.75,
          resetsAt: 1_700_000_500
        }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'rate.limit',
        status: expected,
        rateLimitType: 'five_hour',
        utilization: 0.75,
        resetsAt: 1_700_000_500
      }
    ])
  })

  it('omits absent or non-finite rate limit details', () => {
    const mapper = makeMapper()
    expect(map(mapper, { type: 'rate_limit_event', rate_limit_info: {} })).toEqual([
      { sessionId: SESSION, at: NOW, type: 'rate.limit', status: 'allowed' }
    ])
    expect(map(mapper, { type: 'rate_limit_event' })).toEqual([
      { sessionId: SESSION, at: NOW, type: 'rate.limit', status: 'allowed' }
    ])
    expect(
      map(mapper, {
        type: 'rate_limit_event',
        rate_limit_info: { utilization: Number.NaN, resetsAt: 'soon' }
      })
    ).toEqual([{ sessionId: SESSION, at: NOW, type: 'rate.limit', status: 'allowed' }])
  })

  it('maps compact_boundary to compaction and permission_denied to diagnostics', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(map(mapper, { type: 'system', subtype: 'compact_boundary' })).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'compaction' }
    ])
    expect(
      map(mapper, {
        type: 'system',
        subtype: 'permission_denied',
        tool_name: 'Bash',
        decision_reason_type: 'policy'
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'diagnostics',
        level: 'warn',
        message: 'Claude denied Bash (policy).',
        code: 'permission_denied'
      }
    ])
    expect(map(mapper, { type: 'system', subtype: 'permission_denied' })).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'diagnostics',
        level: 'warn',
        message: 'Claude denied tool.',
        code: 'permission_denied'
      }
    ])
    expect(map(mapper, { type: 'system', subtype: 'other' })).toEqual([])
  })

  it('maps a successful result to usage and fallback text when no text streamed', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(mapper, {
        type: 'result',
        subtype: 'success',
        is_error: false,
        usage: {
          input_tokens: 120,
          output_tokens: 40,
          cache_read_input_tokens: 15
        },
        total_cost_usd: 0.012,
        result: 'Final answer'
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'usage',
        inputTokens: 120,
        outputTokens: 40,
        cachedTokens: 15,
        cost: 0.012
      },
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'text.delta', delta: 'Final answer' }
    ])
  })

  it('suppresses the result fallback text once text streamed in the turn', () => {
    const mapper = makeMapper()
    startTurn(mapper)
    map(mapper, textDelta('Streamed'))

    expect(
      map(mapper, {
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'Final answer'
      })
    ).toEqual([])
    expect(
      map(mapper, {
        type: 'result',
        subtype: 'success',
        usage: { input_tokens: 5 },
        result: ''
      })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'usage', inputTokens: 5 }
    ])
  })

  it('emits an error for failure results joining string errors and skipping blanks', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(mapper, {
        type: 'result',
        subtype: 'error_max_turns',
        is_error: true,
        usage: { output_tokens: 3 },
        errors: ['First failure', '  ', 7, 'Second failure']
      })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'usage', outputTokens: 3 },
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'error',
        message: 'First failure; Second failure',
        code: 'claude.result'
      }
    ])
    expect(
      map(mapper, { type: 'result', subtype: 'error_during_execution', is_error: true })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'error',
        message: 'Claude turn failed (error_during_execution)',
        code: 'claude.result'
      }
    ])
    expect(map(mapper, { type: 'result', is_error: true })).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'error',
        message: 'Claude turn failed (error)',
        code: 'claude.result'
      }
    ])
    expect(map(mapper, { type: 'result', subtype: 'success', is_error: true })).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'error',
        message: 'Claude turn failed (success)',
        code: 'claude.result'
      }
    ])
  })

  it('suppresses error events on an interrupted result while keeping usage', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(
        mapper,
        {
          type: 'result',
          subtype: 'error_during_execution',
          is_error: true,
          usage: { input_tokens: 10 },
          errors: ['interrupted']
        },
        { interrupted: true }
      )
    ).toEqual([{ sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'usage', inputTokens: 10 }])
  })

  it('ignores non-finite usage values and unknown message types', () => {
    const mapper = makeMapper()
    startTurn(mapper)

    expect(
      map(mapper, {
        type: 'result',
        subtype: 'success',
        usage: {
          input_tokens: Number.NaN,
          output_tokens: 4,
          cache_read_input_tokens: Number.POSITIVE_INFINITY
        },
        total_cost_usd: Number.NaN
      })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'usage', outputTokens: 4 }
    ])
    expect(map(mapper, { type: 'unknown' })).toEqual([])
    expect(map(mapper, null)).toEqual([])
  })
})

describe('ClaudeEventMapper turn lifecycle', () => {
  it('resets per-turn fallback state on beginTurn and clears context on endTurn', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    map(mapper, textDelta('Streamed'))
    map(mapper, {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 'call-1', name: 'Agent' }] }
    })

    mapper.endTurn()
    expect(map(mapper, textDelta('After end'))).toEqual([
      { sessionId: SESSION, at: NOW, type: 'text.delta', delta: 'After end' }
    ])

    startTurn(mapper, 'turn-2')
    expect(
      map(mapper, {
        type: 'result',
        subtype: 'success',
        is_error: false,
        result: 'Fresh fallback'
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-2',
        type: 'text.delta',
        delta: 'Fresh fallback'
      }
    ])

    expect(
      map(mapper, {
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'call-1', name: 'Read' }] }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-2',
        type: 'tool.call',
        callId: 'call-1',
        name: 'Read'
      }
    ])
  })
})
