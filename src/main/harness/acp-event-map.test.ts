import { describe, expect, it } from 'vitest'
import { AcpEventMapper } from './acp-event-map'

const SESSION = 'sess-1'
const NOW = 1_700_000_000_000

function makeMapper(): AcpEventMapper {
  return new AcpEventMapper(SESSION, () => NOW)
}

function note(update: Record<string, unknown>): Record<string, unknown> {
  return { sessionId: SESSION, update }
}

function base(): { sessionId: string; at: number } {
  return { sessionId: SESSION, at: NOW }
}

describe('AcpEventMapper text, thought and turn tagging', () => {
  it('maps message and thought chunks, tagging events with the active turn', () => {
    const mapper = makeMapper()
    expect(
      mapper.map(note({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } }))
    ).toEqual([{ ...base(), type: 'text.delta', delta: 'Hi' }])

    mapper.beginTurn('turn-1')
    expect(
      mapper.map(note({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Hmm' } }))
    ).toEqual([{ ...base(), turnId: 'turn-1', type: 'reasoning.delta', delta: 'Hmm' }])

    mapper.endTurn()
    const idle = mapper.map(
      note({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Later' } })
    )
    expect(idle).toEqual([{ ...base(), type: 'text.delta', delta: 'Later' }])
    expect(idle[0]).not.toHaveProperty('turnId')
  })

  it('ignores user chunks, non-text content, empty text and unknown updates', () => {
    const mapper = makeMapper()
    mapper.beginTurn('turn-1')
    expect(
      mapper.map(note({ sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'me' } }))
    ).toEqual([])
    expect(
      mapper.map(note({ sessionUpdate: 'agent_message_chunk', content: { type: 'image', data: 'x' } }))
    ).toEqual([])
    expect(
      mapper.map(note({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '' } }))
    ).toEqual([])
    expect(mapper.map(note({ sessionUpdate: 'agent_message_chunk' }))).toEqual([])
    expect(mapper.map(note({ sessionUpdate: 'plan_update' }))).toEqual([])
    expect(mapper.map(note({ sessionUpdate: 'current_mode_update', currentModeId: 'plan' }))).toEqual([])
    expect(mapper.map(note({ sessionUpdate: 'config_option_update' }))).toEqual([])
    expect(mapper.map(note({ sessionUpdate: 'future_update' }))).toEqual([])
  })

  it('ignores malformed notifications and updates', () => {
    const mapper = makeMapper()
    for (const value of [null, undefined, 'text', [], {}, { update: null }, { update: 'x' }]) {
      expect(mapper.map(value)).toEqual([])
    }
  })
})

describe('AcpEventMapper tool lifecycle', () => {
  it('emits tool.call once per call id with name fallbacks and optional input', () => {
    const cases: Array<{ update: Record<string, unknown>; name: string }> = [
      {
        update: { toolCallId: 'c1', name: 'delegate', title: 'Delegate', kind: 'execute', status: 'pending' },
        name: 'delegate'
      },
      { update: { toolCallId: 'c2', title: 'Run', kind: 'execute' }, name: 'Run' },
      { update: { toolCallId: 'c3', kind: 'read' }, name: 'read' },
      { update: { toolCallId: 'c4' }, name: 'tool' }
    ]
    for (const { update, name } of cases) {
      const mapper = makeMapper()
      const events = mapper.map(note({ sessionUpdate: 'tool_call', ...update }))
      expect(events).toEqual([{ ...base(), type: 'tool.call', callId: update.toolCallId, name }])
    }

    const withInput = makeMapper().map(
      note({ sessionUpdate: 'tool_call', toolCallId: 'c5', title: 'T', rawInput: { x: 1 } })
    )
    expect(withInput).toEqual([
      { ...base(), type: 'tool.call', callId: 'c5', name: 'T', input: { x: 1 } }
    ])
    expect(
      makeMapper().map(note({ sessionUpdate: 'tool_call', title: 'no id' }))
    ).toEqual([])
  })

  it('keeps the first tool name and turns later non-terminal updates into tool.update', () => {
    const mapper = makeMapper()
    mapper.beginTurn('turn-1')
    expect(
      mapper.map(
        note({
          sessionUpdate: 'tool_call',
          toolCallId: 'c1',
          title: 'Original',
          status: 'pending',
          rawInput: { x: 1 }
        })
      )
    ).toEqual([
      {
        ...base(),
        turnId: 'turn-1',
        type: 'tool.call',
        callId: 'c1',
        name: 'Original',
        input: { x: 1 }
      }
    ])

    expect(
      mapper.map(
        note({ sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'Renamed', status: 'in_progress' })
      )
    ).toEqual([
      {
        ...base(),
        turnId: 'turn-1',
        type: 'tool.update',
        callId: 'c1',
        name: 'Renamed',
        detail: 'Renamed'
      }
    ])

    expect(
      mapper.map(note({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', rawInput: { cmd: 'ls' } }))
    ).toMatchObject([{ type: 'tool.update', callId: 'c1', detail: '{"cmd":"ls"}' }])
    expect(
      mapper.map(note({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'pending' }))
    ).toMatchObject([{ type: 'tool.update', callId: 'c1', detail: 'pending' }])
  })

  it('maps unseen tool_call_update as a call and completes terminal calls once', () => {
    const mapper = makeMapper()
    expect(
      mapper.map(
        note({
          sessionUpdate: 'tool_call_update',
          toolCallId: 'u1',
          title: 'Update only',
          status: 'in_progress'
        })
      )
    ).toEqual([{ ...base(), type: 'tool.call', callId: 'u1', name: 'Update only' }])

    expect(
      mapper.map(
        note({
          sessionUpdate: 'tool_call_update',
          toolCallId: 'u2',
          title: 'Done',
          status: 'completed',
          rawOutput: { ok: 1 }
        })
      )
    ).toEqual([
      { ...base(), type: 'tool.call', callId: 'u2', name: 'Done' },
      { ...base(), type: 'tool.result', callId: 'u2', name: 'Done', output: { ok: 1 } }
    ])
    expect(
      mapper.map(note({ sessionUpdate: 'tool_call_update', toolCallId: 'u2', status: 'failed' }))
    ).toEqual([])
  })

  it('dedupes terminal results, marks failures and falls back output by content/title', () => {
    const mapper = makeMapper()
    mapper.beginTurn('turn-1')
    mapper.map(
      note({ sessionUpdate: 'tool_call', toolCallId: 'f1', name: 'run', title: 'Fail', status: 'pending' })
    )
    const failed = mapper.map(
      note({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'f1',
        status: 'failed',
        content: [{ type: 'content', content: { type: 'text', text: 'bad' } }]
      })
    )
    expect(failed).toEqual([
      {
        ...base(),
        turnId: 'turn-1',
        type: 'tool.result',
        callId: 'f1',
        name: 'run',
        output: 'bad',
        isError: true
      }
    ])
    expect(
      mapper.map(note({ sessionUpdate: 'tool_call_update', toolCallId: 'f1', status: 'completed' }))
    ).toEqual([])

    const titleOnly = makeMapper().map(
      note({ sessionUpdate: 'tool_call', toolCallId: 'f2', title: 'Titled', status: 'completed' })
    )
    expect(titleOnly[1]).toEqual({
      ...base(),
      type: 'tool.result',
      callId: 'f2',
      name: 'Titled',
      output: 'Titled'
    })
  })

  it('emits deduped diff.updated events and resets tracking on a new turn', () => {
    const mapper = makeMapper()
    mapper.beginTurn('turn-1')
    const content = [
      { type: 'diff', path: 'a.ts', oldText: 'old', newText: 'new' },
      { type: 'diff', path: 'b.ts', oldText: '', newText: '+' }
    ]
    expect(
      mapper.map(note({ sessionUpdate: 'tool_call', toolCallId: 'd1', title: 'Edit', content }))
    ).toEqual([
      { ...base(), turnId: 'turn-1', type: 'tool.call', callId: 'd1', name: 'Edit' },
      {
        ...base(),
        turnId: 'turn-1',
        type: 'diff.updated',
        diff: '--- a.ts\n+++ a.ts\n-old\n+new\n--- b.ts\n+++ b.ts\n-\n++'
      }
    ])

    const repeated = mapper.map(
      note({ sessionUpdate: 'tool_call_update', toolCallId: 'd1', content, status: 'in_progress' })
    )
    expect(repeated.some((event) => event.type === 'diff.updated')).toBe(false)

    const otherPath = mapper.map(
      note({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'd1',
        content: [{ type: 'diff', path: 'c.ts', oldText: 'x', newText: 'y' }]
      })
    )
    expect(otherPath).toContainEqual({
      ...base(),
      turnId: 'turn-1',
      type: 'diff.updated',
      diff: '--- c.ts\n+++ c.ts\n-x\n+y'
    })

    expect(
      mapper.map(
        note({
          sessionUpdate: 'tool_call',
          toolCallId: 'd2',
          title: 'Invalid diff',
          content: [{ type: 'diff', oldText: 'a' }]
        })
      )
    ).toEqual([{ ...base(), turnId: 'turn-1', type: 'tool.call', callId: 'd2', name: 'Invalid diff' }])

    mapper.beginTurn('turn-2')
    const nextTurn = mapper.map(
      note({ sessionUpdate: 'tool_call', toolCallId: 'd1', title: 'Edit', content })
    )
    expect(nextTurn).toContainEqual({
      ...base(),
      turnId: 'turn-2',
      type: 'diff.updated',
      diff: '--- a.ts\n+++ a.ts\n-old\n+new\n--- b.ts\n+++ b.ts\n-\n++'
    })
    expect(nextTurn.filter((event) => event.type === 'tool.call')).toHaveLength(1)
  })
})

describe('AcpEventMapper plan, usage, notice and compaction', () => {
  it('maps plan entries with status normalization and title fallbacks', () => {
    const mapper = makeMapper()
    mapper.beginTurn('turn-1')
    expect(
      mapper.map(
        note({
          sessionUpdate: 'plan',
          entries: [
            { content: 'Read', status: 'completed' },
            { title: 'Edit', status: 'in_progress' },
            { step: 'Test' },
            { content: 'Odd', status: 'blocked' },
            null
          ]
        })
      )
    ).toEqual([
      {
        ...base(),
        turnId: 'turn-1',
        type: 'plan.updated',
        steps: [
          { id: 'plan-0', title: 'Read', status: 'done' },
          { id: 'plan-1', title: 'Edit', status: 'active' },
          { id: 'plan-2', title: 'Test', status: 'pending' },
          { id: 'plan-3', title: 'Odd', status: 'pending' },
          { id: 'plan-4', title: '', status: 'pending' }
        ]
      }
    ])

    expect(
      mapper.map(note({ sessionUpdate: 'plan', plan: [{ content: 'Alt', status: 'in_progress' }] }))
    ).toMatchObject([{ type: 'plan.updated', steps: [{ title: 'Alt', status: 'active' }] }])
    expect(mapper.map(note({ sessionUpdate: 'plan' }))).toMatchObject([
      { type: 'plan.updated', steps: [] }
    ])
  })

  it('maps usage_update context fields and cost from record or number', () => {
    const mapper = makeMapper()
    mapper.beginTurn('turn-1')
    expect(
      mapper.map(
        note({
          sessionUpdate: 'usage_update',
          used: 120,
          size: 200_000,
          cost: { amount: 0.0012, currency: 'USD' }
        })
      )
    ).toEqual([
      {
        ...base(),
        turnId: 'turn-1',
        type: 'usage',
        contextUsed: 120,
        contextSize: 200_000,
        cost: 0.0012
      }
    ])
    expect(mapper.map(note({ sessionUpdate: 'usage_update', used: 5, cost: 0.5 }))).toEqual([
      { ...base(), turnId: 'turn-1', type: 'usage', contextUsed: 5, cost: 0.5 }
    ])
    expect(
      mapper.map(note({ sessionUpdate: 'usage_update', used: Number.NaN, size: 10 }))
    ).toEqual([{ ...base(), turnId: 'turn-1', type: 'usage', contextSize: 10 }])
    expect(mapper.map(note({ sessionUpdate: 'usage_update' }))).toEqual([])
  })

  it('maps notice severity levels and combines title with description', () => {
    const cases: Array<[unknown, string]> = [
      ['error', 'error'],
      ['warning', 'warn'],
      ['info', 'info'],
      [undefined, 'info'],
      ['other', 'info']
    ]
    for (const [severity, level] of cases) {
      const events = makeMapper().map(
        note({ sessionUpdate: 'notice', title: 'T', description: 'D', severity })
      )
      expect(events).toEqual([
        { ...base(), type: 'diagnostics', level, message: 'T: D', code: 'acp.notice' }
      ])
    }
    expect(
      makeMapper().map(note({ sessionUpdate: 'notice', title: 'Only title' }))
    ).toEqual([{ ...base(), type: 'diagnostics', level: 'info', message: 'Only title', code: 'acp.notice' }])
    expect(makeMapper().map(note({ sessionUpdate: 'notice' }))).toEqual([
      { ...base(), type: 'diagnostics', level: 'info', message: 'ACP notice', code: 'acp.notice' }
    ])
  })

  it('maps compaction lifecycle, summaries and failures', () => {
    const mapper = makeMapper()
    mapper.beginTurn('turn-1')
    expect(mapper.map(note({ sessionUpdate: 'compaction_update', status: 'in_progress' }))).toEqual([])
    expect(
      mapper.map(note({ sessionUpdate: 'compaction_update', status: 'failed', error: 'disk full' }))
    ).toEqual([
      {
        ...base(),
        turnId: 'turn-1',
        type: 'diagnostics',
        level: 'warn',
        message: 'disk full',
        code: 'acp.compaction'
      }
    ])
    expect(
      mapper.map(note({ sessionUpdate: 'compaction_update', status: 'failed' }))
    ).toMatchObject([{ type: 'diagnostics', message: 'ACP compaction failed', code: 'acp.compaction' }])

    expect(
      mapper.map(
        note({
          sessionUpdate: 'compaction_update',
          status: 'completed',
          summary: [
            { type: 'text', text: ' Summary ' },
            { type: 'image' },
            { type: 'text', text: 'two' }
          ]
        })
      )
    ).toEqual([
      { ...base(), turnId: 'turn-1', type: 'compaction', summary: 'Summary two' }
    ])
    const noSummary = mapper.map(note({ sessionUpdate: 'compaction_update', summary: [] }))
    expect(noSummary).toEqual([{ ...base(), turnId: 'turn-1', type: 'compaction' }])
    expect(noSummary[0]).not.toHaveProperty('summary')
  })
})
