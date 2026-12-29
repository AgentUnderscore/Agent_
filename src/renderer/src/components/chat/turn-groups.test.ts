import { describe, expect, it } from 'vitest'
import type { ChatTurn, Part } from '../../../../shared/types'
import {
  awaitingReply,
  groupTurns,
  latestRequest,
  sameTurnChanges,
  sameTurnSpeaker,
  sameTurnViewProps
} from './turn-groups'
import type { TurnChanges } from './turn-groups'
import type { TurnSpeaker } from './turn-speaker'

/** The speaker a turn's `agent` field names, for grouping tests. */
function speakerOf(turn: ChatTurn): TurnSpeaker | undefined {
  if (!turn.agent) return undefined
  return {
    key: `agent:${turn.agent}`,
    kind: 'agent',
    id: turn.agent,
    name: turn.agent,
    color: '#6366f1'
  }
}

/** One text part, so a grouped bubble's turns can be read back in order. */
function text(id: string): Part {
  return { type: 'text', id, text: id, streaming: false }
}

function turn(
  id: string,
  role: ChatTurn['role'],
  agent?: string,
  parts: Part[] = [text(`${id}-part`)]
): ChatTurn {
  return { id, role, createdAt: 0, parts, ...(agent ? { agent } : {}) }
}

describe('groupTurns', () => {
  it('merges consecutive replies from one speaker into one group', () => {
    const turns = [
      turn('msg_ask', 'user'),
      turn('msg_one', 'assistant', 'build'),
      turn('msg_two', 'assistant', 'build'),
      turn('msg_three', 'assistant', 'build')
    ]

    const groups = groupTurns(turns, speakerOf)

    expect(groups).toHaveLength(2)
    expect(groups[1].turns.map((item) => item.id)).toEqual(['msg_one', 'msg_two', 'msg_three'])
    expect(groups[1].turns[0].id).toBe('msg_one')
    expect(groups[1].turns.flatMap((item) => item.parts.map((part) => part.id))).toEqual([
      'msg_one-part',
      'msg_two-part',
      'msg_three-part'
    ])
    expect(groups[1].speaker?.key).toBe('agent:build')
    expect(groups[1].start).toBe(1)
  })

  it('keeps a user turn as its own group and never groups across it', () => {
    const turns = [
      turn('msg_one', 'assistant', 'build'),
      turn('msg_ask', 'user'),
      turn('msg_two', 'assistant', 'build')
    ]

    const groups = groupTurns(turns, speakerOf)

    expect(groups.map((group) => group.turns.map((item) => item.id))).toEqual([
      ['msg_one'],
      ['msg_ask'],
      ['msg_two']
    ])
    expect(groups[1].speaker).toBeUndefined()
  })

  it('starts a new group when a different agent speaks', () => {
    const turns = [
      turn('msg_one', 'assistant', 'build'),
      turn('msg_two', 'assistant', 'build'),
      turn('msg_three', 'assistant', 'plan'),
      turn('msg_four', 'assistant', 'plan')
    ]

    const groups = groupTurns(turns, speakerOf)

    expect(groups.map((group) => group.speaker?.id)).toEqual(['build', 'plan'])
    expect(groups.map((group) => group.turns[0].id)).toEqual(['msg_one', 'msg_three'])
    expect(groups[1].start).toBe(2)
  })

  it('collapses replies whose speaker cannot be resolved', () => {
    const groups = groupTurns(
      [turn('msg_one', 'assistant'), turn('msg_two', 'assistant')],
      speakerOf
    )

    expect(groups).toHaveLength(1)
    expect(groups[0].speaker).toBeUndefined()
  })

  it('returns no groups for an empty transcript', () => {
    expect(groupTurns([], speakerOf)).toEqual([])
  })

  it('leaves the transcript untouched, so grouping twice gives the same groups', () => {
    const turns = [turn('msg_one', 'assistant', 'build'), turn('msg_two', 'assistant', 'build')]

    const first = groupTurns(turns, speakerOf)
    const second = groupTurns(turns, speakerOf)

    expect(first[0].turns.map((item) => item.id)).toEqual(['msg_one', 'msg_two'])
    expect(second[0].turns.map((item) => item.id)).toEqual(['msg_one', 'msg_two'])
    expect(turns[0].parts).toHaveLength(1)
    expect(first[0].turns[0]).toBe(turns[0])
  })
})

describe('awaitingReply', () => {
  it('ignores compaction turns when deciding whether the user is owed a reply', () => {
    expect(awaitingReply([turn('u', 'user'), turn('c', 'compaction')])).toBe(true)
    expect(
      awaitingReply([turn('u', 'user'), turn('a', 'assistant'), turn('c', 'compaction')])
    ).toBe(false)
    expect(latestRequest([turn('u', 'user'), turn('c', 'compaction')])).toBe('u-part')
    expect(
      groupTurns(
        [turn('a', 'assistant'), turn('c', 'compaction'), turn('b', 'assistant')],
        speakerOf
      )
    ).toHaveLength(3)
  })
  it('is true until the assistant has started a turn after the user', () => {
    expect(awaitingReply([])).toBe(true)
    expect(awaitingReply([turn('msg_ask', 'user')])).toBe(true)
    expect(awaitingReply([turn('msg_ask', 'user'), turn('msg_reply', 'assistant', 'build')])).toBe(
      false
    )
    expect(awaitingReply([turn('msg_reply', 'assistant', 'build'), turn('msg_ask', 'user')])).toBe(
      true
    )
  })
})

describe('turn view comparators', () => {
  const speaker = (overrides: Partial<TurnSpeaker> = {}): TurnSpeaker => ({
    key: 'agent:build',
    kind: 'agent',
    id: 'build',
    name: 'Builder',
    color: '#6366f1',
    ...overrides
  })

  const changes = (overrides: Partial<TurnChanges> = {}): TurnChanges => ({
    from: 'abc123',
    to: 'def456',
    paths: ['src/a.ts', 'src/b.ts'],
    ...overrides
  })

  it('compares resolved speaker fields by value', () => {
    expect(sameTurnSpeaker(speaker(), speaker())).toBe(true)
    expect(sameTurnSpeaker(undefined, undefined)).toBe(true)
    expect(sameTurnSpeaker(speaker(), speaker({ name: 'Renamed' }))).toBe(false)
    expect(sameTurnSpeaker(speaker(), undefined)).toBe(false)
  })

  it('compares diff ranges and ordered paths without requiring the same object', () => {
    expect(sameTurnChanges(changes(), changes())).toBe(true)
    expect(sameTurnChanges(undefined, undefined)).toBe(true)
    expect(sameTurnChanges(changes({ from: 'other' }), changes())).toBe(false)
    expect(sameTurnChanges(changes({ paths: ['src/b.ts', 'src/a.ts'] }), changes())).toBe(false)
    expect(sameTurnChanges(changes({ to: undefined }), changes())).toBe(false)
  })

  it('reuses chrome props by value but keeps session and A2UI reference checks', () => {
    const surfaces = [{ id: 'surface-1' }] as never
    const actions = [{ id: 'action-1' }] as never
    const base = {
      speaker: speaker(),
      changes: changes(),
      sessionID: 'session-1',
      a2uiSurfaces: surfaces,
      a2uiActions: actions
    }

    expect(sameTurnViewProps(base, { ...base, speaker: speaker(), changes: changes() })).toBe(true)
    expect(sameTurnViewProps(base, { ...base, speaker: speaker({ id: 'plan' }) })).toBe(false)
    expect(sameTurnViewProps(base, { ...base, changes: changes({ paths: ['src/c.ts'] }) })).toBe(
      false
    )
    expect(sameTurnViewProps(base, { ...base, sessionID: 'session-2' })).toBe(false)
    expect(sameTurnViewProps(base, { ...base, a2uiSurfaces: [...surfaces] })).toBe(false)
    expect(sameTurnViewProps(base, { ...base, a2uiActions: [...actions] })).toBe(false)
  })
})

describe('latestRequest', () => {
  it('returns the latest human message as one trimmed line', () => {
    const turns = [
      turn('u1', 'user', undefined, [
        { type: 'text', id: 't1', text: 'first request', streaming: false }
      ]),
      turn('a1', 'assistant', 'build'),
      turn('u2', 'user', undefined, [
        { type: 'text', id: 't2', text: '  second\n  request  ', streaming: false }
      ])
    ]
    expect(latestRequest(turns)).toBe('second request')
  })

  it('caps long requests and skips empty ones', () => {
    const long = 'a'.repeat(120)
    const turns = [
      turn('u1', 'user', undefined, [{ type: 'text', id: 't1', text: '   ', streaming: false }]),
      turn('u2', 'user', undefined, [{ type: 'text', id: 't2', text: long, streaming: false }])
    ]
    expect(latestRequest(turns, 20)).toBe(`${'a'.repeat(19)}…`)
    expect(latestRequest([turn('a1', 'assistant', 'build')])).toBeUndefined()
  })
})
