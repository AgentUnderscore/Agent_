import { describe, expect, it } from 'vitest'
import { CodexEventMapper } from './codex-event-map'

const SESSION = 'sess-1'
const NOW = 1_700_000_000_000

function makeMapper(): CodexEventMapper {
  return new CodexEventMapper(SESSION, () => NOW)
}

function startTurn(mapper: CodexEventMapper, turnId = 'turn-1'): void {
  mapper.map({ method: 'turn/started', params: { turn: { id: turnId } } })
}

describe('CodexEventMapper turn lifecycle', () => {
  it('maps turn/started and accepts the turnId parameter form', () => {
    const mapper = makeMapper()
    expect(mapper.map({ method: 'turn/started', params: { turn: { id: 'turn-1' } } })).toEqual([
      { sessionId: SESSION, at: NOW, type: 'turn.started', turnId: 'turn-1' }
    ])

    const byParam = makeMapper()
    expect(byParam.map({ method: 'turn/started', params: { turnId: 'turn-2' } })).toEqual([
      { sessionId: SESSION, at: NOW, type: 'turn.started', turnId: 'turn-2' }
    ])

    expect(makeMapper().map({ method: 'turn/started', params: {} })).toEqual([])
  })

  it('maps a completed turn and clears the active turn id', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')

    const events = mapper.map({
      method: 'turn/completed',
      params: { turn: { id: 'turn-1', status: 'completed' } }
    })
    expect(events).toMatchObject([
      { sessionId: SESSION, at: NOW, type: 'turn.ended', turnId: 'turn-1', outcome: 'completed' }
    ])

    const after = mapper.map({ method: 'item/agentMessage/delta', params: { delta: 'late' } })
    expect(after).toMatchObject([{ type: 'text.delta', delta: 'late' }])
    expect(after[0]).not.toHaveProperty('turnId')
  })

  it('maps an interrupted turn without an error event', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    const events = mapper.map({
      method: 'turn/completed',
      params: { turn: { id: 'turn-1', status: 'interrupted' } }
    })
    expect(events).toMatchObject([
      { sessionId: SESSION, at: NOW, type: 'turn.ended', turnId: 'turn-1', outcome: 'interrupted' }
    ])
  })

  it('emits an error and a failed outcome when the turn fails with a message', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    const events = mapper.map({
      method: 'turn/completed',
      params: { turn: { id: 'turn-1', status: 'failed', error: { message: 'model crashed' } } }
    })
    expect(events).toMatchObject([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'error',
        message: 'model crashed',
        code: 'turn.failed'
      },
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'turn.ended', outcome: 'failed' }
    ])
  })

  it.each(['failed', 'cancelled'])(
    'emits a default error and failed outcome for %s turns without an error message',
    (status) => {
      const mapper = makeMapper()
      startTurn(mapper, 'turn-1')
      const events = mapper.map({
        method: 'turn/completed',
        params: { turn: { id: 'turn-1', status } }
      })
      expect(events).toMatchObject([
        {
          type: 'error',
          turnId: 'turn-1',
          message: 'Codex turn failed',
          code: 'turn.failed'
        },
        { type: 'turn.ended', turnId: 'turn-1', outcome: 'failed' }
      ])
    }
  )

  it('ignores inProgress completions and keeps the active turn', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    const events = mapper.map({
      method: 'turn/completed',
      params: { turn: { id: 'turn-1', status: 'inProgress' } }
    })
    expect(events).toEqual([])

    const after = mapper.map({ method: 'item/agentMessage/delta', params: { delta: 'still here' } })
    expect(after[0]).toMatchObject({ type: 'text.delta', turnId: 'turn-1' })
  })

  it('falls back to the active or placeholder turn id when completion omits one', () => {
    const idle = makeMapper()
    const placeholder = idle.map({
      method: 'turn/completed',
      params: { turn: { status: 'completed' } }
    })
    expect(placeholder).toMatchObject([
      { type: 'turn.ended', turnId: 'codex-turn', outcome: 'completed' }
    ])

    const active = makeMapper()
    startTurn(active, 'turn-5')
    const inherited = active.map({
      method: 'turn/completed',
      params: { turn: { status: 'completed' } }
    })
    expect(inherited).toMatchObject([
      { type: 'turn.ended', turnId: 'turn-5', outcome: 'completed' }
    ])
  })
})

describe('CodexEventMapper text and reasoning', () => {
  it('maps agent message deltas with the active turn and omits turnId when idle', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')

    expect(
      mapper.map({ method: 'item/agentMessage/delta', params: { itemId: 'msg-1', delta: 'Hello' } })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'text.delta', delta: 'Hello' }
    ])
    expect(
      mapper.map({
        method: 'item/agentMessage/delta',
        params: { turnId: 'turn-9', delta: 'Other' }
      })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-9', type: 'text.delta', delta: 'Other' }
    ])
    expect(mapper.map({ method: 'item/agentMessage/delta', params: { delta: '' } })).toEqual([])
    expect(mapper.map({ method: 'item/agentMessage/delta', params: { delta: 7 } })).toEqual([])

    const idle = makeMapper()
    const events = idle.map({ method: 'item/agentMessage/delta', params: { delta: 'Idle' } })
    expect(events).toMatchObject([{ type: 'text.delta', delta: 'Idle' }])
    expect(events[0]).not.toHaveProperty('turnId')
  })

  it('emits a text fallback from a completed agentMessage without streamed deltas', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    const events = mapper.map({
      method: 'item/completed',
      params: { item: { type: 'agentMessage', id: 'msg-1', text: 'Full answer' } }
    })
    expect(events).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'text.delta', delta: 'Full answer' }
    ])

    expect(
      mapper.map({
        method: 'item/completed',
        params: { item: { type: 'agentMessage', id: 'msg-2', text: '' } }
      })
    ).toEqual([])
  })

  it('suppresses the completed fallback when deltas already streamed the item', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    mapper.map({
      method: 'item/agentMessage/delta',
      params: { itemId: 'msg-1', delta: 'Partial' }
    })

    expect(
      mapper.map({
        method: 'item/completed',
        params: { item: { type: 'agentMessage', id: 'msg-1', text: 'Partial done' } }
      })
    ).toEqual([])
  })

  it('does not mark an item streamed when the agent message delta is empty or non-string', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')

    expect(
      mapper.map({
        method: 'item/agentMessage/delta',
        params: { itemId: 'item-1', delta: '' }
      })
    ).toEqual([])
    expect(
      mapper.map({
        method: 'item/agentMessage/delta',
        params: { itemId: 'item-1' }
      })
    ).toEqual([])
    expect(
      mapper.map({
        method: 'item/agentMessage/delta',
        params: { itemId: 'item-1', delta: 42 }
      })
    ).toEqual([])

    const fallback = mapper.map({
      method: 'item/completed',
      params: { item: { type: 'agentMessage', id: 'item-1', text: 'Full reply' } }
    })
    expect(fallback).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'text.delta', delta: 'Full reply' }
    ])
  })

  it('clears streamed item tracking when a turn completes', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    mapper.map({
      method: 'item/agentMessage/delta',
      params: { itemId: 'item-2', delta: 'streamed' }
    })
    mapper.map({
      method: 'turn/completed',
      params: { turn: { id: 'turn-1', status: 'completed' } }
    })
    startTurn(mapper, 'turn-2')

    const fallback = mapper.map({
      method: 'item/completed',
      params: { item: { type: 'agentMessage', id: 'item-2', text: 'New reply' } }
    })
    expect(fallback).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-2', type: 'text.delta', delta: 'New reply' }
    ])
  })

  it('maps reasoning summary and text deltas', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')

    expect(
      mapper.map({ method: 'item/reasoning/summaryTextDelta', params: { delta: 'Consider' } })
    ).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'reasoning.delta', delta: 'Consider' }
    ])
    expect(mapper.map({ method: 'item/reasoning/textDelta', params: { delta: 'Reason' } })).toEqual(
      [{ sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'reasoning.delta', delta: 'Reason' }]
    )
    expect(mapper.map({ method: 'item/reasoning/textDelta', params: {} })).toEqual([])
  })
})

describe('CodexEventMapper tool events', () => {
  const toolStartCases: Array<{
    name: string
    item: Record<string, unknown>
    expected: Record<string, unknown>
  }> = [
    {
      name: 'commandExecution',
      item: { type: 'commandExecution', id: 'cmd-1', command: 'npm test', cwd: '/repo' },
      expected: {
        type: 'tool.call',
        callId: 'cmd-1',
        name: 'command',
        input: { command: 'npm test', cwd: '/repo' }
      }
    },
    {
      name: 'fileChange',
      item: { type: 'fileChange', id: 'file-1', changes: [{ path: 'a.ts' }] },
      expected: {
        type: 'tool.call',
        callId: 'file-1',
        name: 'fileChange',
        input: { changes: [{ path: 'a.ts' }] }
      }
    },
    {
      name: 'mcpToolCall',
      item: {
        type: 'mcpToolCall',
        id: 'mcp-1',
        server: 'docs',
        tool: 'search',
        arguments: { q: 'x' }
      },
      expected: {
        type: 'tool.call',
        callId: 'mcp-1',
        name: 'search',
        input: { server: 'docs', arguments: { q: 'x' } }
      }
    },
    {
      name: 'mcpToolCall default name',
      item: { type: 'mcpToolCall', id: 'mcp-2', server: 'docs', arguments: {} },
      expected: {
        type: 'tool.call',
        callId: 'mcp-2',
        name: 'mcp',
        input: { server: 'docs', arguments: {} }
      }
    },
    {
      name: 'dynamicToolCall',
      item: {
        type: 'dynamicToolCall',
        id: 'dyn-1',
        tool: 'delegate',
        arguments: { to: 'bob' }
      },
      expected: {
        type: 'tool.call',
        callId: 'dyn-1',
        name: 'delegate',
        input: { to: 'bob' }
      }
    },
    {
      name: 'dynamicToolCall default name',
      item: { type: 'dynamicToolCall', id: 'dyn-2', arguments: {} },
      expected: { type: 'tool.call', callId: 'dyn-2', name: 'tool', input: {} }
    },
    {
      name: 'collabAgentToolCall',
      item: {
        type: 'collabAgentToolCall',
        id: 'col-1',
        tool: 'spawn',
        prompt: 'go',
        receiverThreadIds: ['thr-2']
      },
      expected: {
        type: 'tool.call',
        callId: 'col-1',
        name: 'spawn',
        input: { prompt: 'go', receiverThreadIds: ['thr-2'] }
      }
    },
    {
      name: 'collabAgentToolCall default name',
      item: { type: 'collabAgentToolCall', id: 'col-2' },
      expected: { type: 'tool.call', callId: 'col-2', name: 'collab' }
    },
    {
      name: 'webSearch query',
      item: { type: 'webSearch', id: 'web-1', query: 'vitest', action: 'search' },
      expected: {
        type: 'tool.call',
        callId: 'web-1',
        name: 'webSearch',
        input: { query: 'vitest' }
      }
    },
    {
      name: 'webSearch action fallback',
      item: { type: 'webSearch', id: 'web-2', action: 'open' },
      expected: {
        type: 'tool.call',
        callId: 'web-2',
        name: 'webSearch',
        input: { query: 'open' }
      }
    }
  ]

  it.each(toolStartCases)('maps item/started for $name', ({ item, expected }) => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    const events = mapper.map({ method: 'item/started', params: { item } })
    expect(events).toMatchObject([{ sessionId: SESSION, at: NOW, turnId: 'turn-1', ...expected }])
  })

  it('ignores item/started for unknown types, missing ids and malformed items', () => {
    const mapper = makeMapper()
    expect(
      mapper.map({
        method: 'item/started',
        params: { item: { type: 'agentMessage', id: 'msg-1' } }
      })
    ).toEqual([])
    expect(
      mapper.map({
        method: 'item/started',
        params: { item: { type: 'commandExecution' } }
      })
    ).toEqual([])
    expect(mapper.map({ method: 'item/started', params: { item: [] } })).toEqual([])
    expect(mapper.map({ method: 'item/started', params: { item: null } })).toEqual([])
  })

  const toolResultCases: Array<{
    name: string
    item: Record<string, unknown>
    expected: Record<string, unknown>
    failed: boolean
  }> = [
    {
      name: 'commandExecution success',
      item: {
        type: 'commandExecution',
        id: 'cmd-1',
        aggregatedOutput: 'ok',
        exitCode: 0,
        status: 'completed'
      },
      expected: {
        type: 'tool.result',
        callId: 'cmd-1',
        name: 'command',
        output: { output: 'ok', exitCode: 0 }
      },
      failed: false
    },
    {
      name: 'commandExecution failed',
      item: {
        type: 'commandExecution',
        id: 'cmd-2',
        aggregatedOutput: 'bad',
        exitCode: 1,
        status: 'failed'
      },
      expected: {
        type: 'tool.result',
        callId: 'cmd-2',
        name: 'command',
        output: { output: 'bad', exitCode: 1 }
      },
      failed: true
    },
    {
      name: 'commandExecution declined with defaults',
      item: { type: 'commandExecution', id: 'cmd-3', status: 'declined' },
      expected: {
        type: 'tool.result',
        callId: 'cmd-3',
        name: 'command',
        output: { output: '', exitCode: null }
      },
      failed: true
    },
    {
      name: 'fileChange success',
      item: {
        type: 'fileChange',
        id: 'file-1',
        changes: [{ path: 'a.ts' }],
        status: 'completed'
      },
      expected: {
        type: 'tool.result',
        callId: 'file-1',
        name: 'fileChange',
        output: { changes: [{ path: 'a.ts' }], status: 'completed' }
      },
      failed: false
    },
    {
      name: 'fileChange failed',
      item: { type: 'fileChange', id: 'file-2', changes: [], status: 'failed' },
      expected: {
        type: 'tool.result',
        callId: 'file-2',
        name: 'fileChange',
        output: { changes: [], status: 'failed' }
      },
      failed: true
    },
    {
      name: 'mcpToolCall success',
      item: {
        type: 'mcpToolCall',
        id: 'mcp-1',
        tool: 'search',
        result: { items: [1] },
        status: 'completed'
      },
      expected: {
        type: 'tool.result',
        callId: 'mcp-1',
        name: 'search',
        output: { items: [1] }
      },
      failed: false
    },
    {
      name: 'mcpToolCall error',
      item: {
        type: 'mcpToolCall',
        id: 'mcp-2',
        server: 'docs',
        error: { message: 'boom' }
      },
      expected: {
        type: 'tool.result',
        callId: 'mcp-2',
        name: 'mcp',
        output: { message: 'boom' }
      },
      failed: true
    },
    {
      name: 'mcpToolCall failed status keeps result',
      item: {
        type: 'mcpToolCall',
        id: 'mcp-3',
        tool: 'search',
        result: 'partial',
        status: 'failed'
      },
      expected: {
        type: 'tool.result',
        callId: 'mcp-3',
        name: 'search',
        output: 'partial'
      },
      failed: true
    },
    {
      name: 'dynamicToolCall success',
      item: {
        type: 'dynamicToolCall',
        id: 'dyn-1',
        tool: 'delegate',
        contentItems: [{ type: 'inputText', text: 'ok' }],
        success: true
      },
      expected: {
        type: 'tool.result',
        callId: 'dyn-1',
        name: 'delegate',
        output: [{ type: 'inputText', text: 'ok' }]
      },
      failed: false
    },
    {
      name: 'dynamicToolCall failure',
      item: {
        type: 'dynamicToolCall',
        id: 'dyn-2',
        tool: 'delegate',
        contentItems: [],
        success: false
      },
      expected: {
        type: 'tool.result',
        callId: 'dyn-2',
        name: 'delegate',
        output: []
      },
      failed: true
    },
    {
      name: 'dynamicToolCall failed status with defaults',
      item: { type: 'dynamicToolCall', id: 'dyn-3', status: 'failed' },
      expected: { type: 'tool.result', callId: 'dyn-3', name: 'tool', output: null },
      failed: true
    },
    {
      name: 'collabAgentToolCall success',
      item: {
        type: 'collabAgentToolCall',
        id: 'col-1',
        tool: 'spawn',
        status: 'completed',
        agentsStates: [{ threadId: 'thr-2', status: 'running' }]
      },
      expected: {
        type: 'tool.result',
        callId: 'col-1',
        name: 'spawn',
        output: {
          status: 'completed',
          agents: [{ threadId: 'thr-2', status: 'running' }]
        }
      },
      failed: false
    },
    {
      name: 'collabAgentToolCall failed',
      item: {
        type: 'collabAgentToolCall',
        id: 'col-2',
        status: 'failed',
        agentsStates: []
      },
      expected: {
        type: 'tool.result',
        callId: 'col-2',
        name: 'collab',
        output: { status: 'failed', agents: [] }
      },
      failed: true
    },
    {
      name: 'webSearch',
      item: { type: 'webSearch', id: 'web-1', query: 'vitest' },
      expected: {
        type: 'tool.result',
        callId: 'web-1',
        name: 'webSearch',
        output: { type: 'webSearch', id: 'web-1', query: 'vitest' }
      },
      failed: false
    }
  ]

  it.each(toolResultCases)('maps item/completed for $name', ({ item, expected, failed }) => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    const events = mapper.map({ method: 'item/completed', params: { item } })
    expect(events).toMatchObject([{ sessionId: SESSION, at: NOW, turnId: 'turn-1', ...expected }])
    if (failed) expect(events[0]).toHaveProperty('isError', true)
    else expect(events[0]).not.toHaveProperty('isError')
  })

  it('ignores item/completed for unknown types and malformed items', () => {
    const mapper = makeMapper()
    expect(
      mapper.map({
        method: 'item/completed',
        params: { item: { type: 'unknown', id: 'x' } }
      })
    ).toEqual([])
    expect(
      mapper.map({
        method: 'item/completed',
        params: { item: { type: 'commandExecution' } }
      })
    ).toEqual([])
    expect(mapper.map({ method: 'item/completed', params: { item: [] } })).toEqual([])
  })

  it('maps command output deltas into tool.update events', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    expect(
      mapper.map({
        method: 'item/commandExecution/outputDelta',
        params: { itemId: 'cmd-1', delta: 'compiling\n' }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.update',
        callId: 'cmd-1',
        name: 'command',
        detail: 'compiling\n'
      }
    ])
    expect(
      mapper.map({
        method: 'item/commandExecution/outputDelta',
        params: { delta: 'more' }
      })
    ).toMatchObject([{ type: 'tool.update', callId: 'command', name: 'command', detail: 'more' }])
    expect(
      mapper.map({
        method: 'item/commandExecution/outputDelta',
        params: { itemId: 'cmd-1', delta: '' }
      })
    ).toEqual([])
  })

  it('maps fileChange patch updates into tool.update counts', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    expect(
      mapper.map({
        method: 'item/fileChange/patchUpdated',
        params: { itemId: 'file-1', changes: [{}, {}] }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'tool.update',
        callId: 'file-1',
        name: 'fileChange',
        detail: '2 file change(s)'
      }
    ])
    expect(
      mapper.map({
        method: 'item/fileChange/patchUpdated',
        params: {}
      })
    ).toMatchObject([{ callId: 'fileChange', name: 'fileChange', detail: '0 file change(s)' }])
  })
})

describe('CodexEventMapper plan, diff and usage', () => {
  it('maps turn/plan/updated statuses to pending, active and done steps', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    const events = mapper.map({
      method: 'turn/plan/updated',
      params: {
        turnId: 'turn-1',
        plan: [
          { step: 'Read code', status: 'completed' },
          { step: 'Write tests', status: 'inProgress' },
          { step: 'Run suite', status: 'pending' },
          { step: 'Mystery' },
          'not-object'
        ]
      }
    })
    expect(events).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'plan.updated',
        steps: [
          { id: 'plan-0', title: 'Read code', status: 'done' },
          { id: 'plan-1', title: 'Write tests', status: 'active' },
          { id: 'plan-2', title: 'Run suite', status: 'pending' },
          { id: 'plan-3', title: 'Mystery', status: 'pending' },
          { id: 'plan-4', title: '', status: 'pending' }
        ]
      }
    ])

    expect(mapper.map({ method: 'turn/plan/updated', params: {} })).toMatchObject([
      { type: 'plan.updated', steps: [] }
    ])
  })

  it('maps turn/diff/updated into diff.updated', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    expect(mapper.map({ method: 'turn/diff/updated', params: { diff: '--- a\n+++ b' } })).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'diff.updated',
        diff: '--- a\n+++ b'
      }
    ])
    expect(mapper.map({ method: 'turn/diff/updated', params: {} })).toMatchObject([
      { type: 'diff.updated', diff: '' }
    ])
  })

  it('maps token usage preferring last over total and ignoring non-finite values', () => {
    const mapper = makeMapper()
    startTurn(mapper, 'turn-1')
    expect(
      mapper.map({
        method: 'thread/tokenUsage/updated',
        params: {
          turnId: 'turn-1',
          tokenUsage: {
            last: { inputTokens: 120, outputTokens: 30, cachedInputTokens: 15 },
            total: { inputTokens: 900, outputTokens: 100 }
          }
        }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'usage',
        inputTokens: 120,
        outputTokens: 30,
        cachedTokens: 15
      }
    ])

    expect(
      mapper.map({
        method: 'thread/tokenUsage/updated',
        params: { tokenUsage: { total: { inputTokens: 10, outputTokens: 2 } } }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'usage',
        inputTokens: 10,
        outputTokens: 2
      }
    ])

    expect(mapper.map({ method: 'thread/tokenUsage/updated', params: {} })).toEqual([
      { sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'usage' }
    ])

    expect(
      mapper.map({
        method: 'thread/tokenUsage/updated',
        params: {
          tokenUsage: { last: { inputTokens: Number.NaN, outputTokens: 5 } }
        }
      })
    ).toEqual([{ sessionId: SESSION, at: NOW, turnId: 'turn-1', type: 'usage', outputTokens: 5 }])
  })
})

describe('CodexEventMapper diagnostics and fallbacks', () => {
  it('maps error notifications with a default message', () => {
    const mapper = makeMapper()
    expect(
      mapper.map({
        method: 'error',
        params: { error: { message: 'rate limited', code: 429 }, turnId: 'turn-1' }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        turnId: 'turn-1',
        type: 'error',
        message: 'rate limited',
        code: 'codex.error'
      }
    ])
    expect(mapper.map({ method: 'error', params: {} })).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        type: 'error',
        message: 'Codex reported an error',
        code: 'codex.error'
      }
    ])
  })

  it('maps thread systemError status to a diagnostics event and ignores other statuses', () => {
    const mapper = makeMapper()
    expect(
      mapper.map({
        method: 'thread/status/changed',
        params: { status: { type: 'systemError' } }
      })
    ).toEqual([
      {
        sessionId: SESSION,
        at: NOW,
        type: 'diagnostics',
        level: 'error',
        message: 'Codex thread entered a system error state.',
        code: 'thread.systemError'
      }
    ])
    expect(
      mapper.map({ method: 'thread/status/changed', params: { status: { type: 'idle' } } })
    ).toEqual([])
    expect(mapper.map({ method: 'thread/status/changed', params: {} })).toEqual([])
  })

  it('maps thread/compacted to a compaction event', () => {
    const mapper = makeMapper()
    expect(mapper.map({ method: 'thread/compacted', params: {} })).toEqual([
      { sessionId: SESSION, at: NOW, type: 'compaction' }
    ])
  })

  it('ignores unknown methods and non-object params', () => {
    const mapper = makeMapper()
    expect(mapper.map({ method: 'thread/unknown', params: { foo: 'bar' } })).toEqual([])
    expect(mapper.map({ method: 'turn/started', params: null })).toEqual([])
  })
})
