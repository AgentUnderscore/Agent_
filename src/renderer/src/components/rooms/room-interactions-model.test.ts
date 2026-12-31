import { describe, expect, it } from 'vitest'
import { CODE_ROOM_PROFILE, snapshotRoomProfile } from '../../../../shared/harness/profiles'
import type {
  Room,
  RoomParticipantView,
  RoomSnapshot,
  StoredRoomEvent
} from '../../../../shared/harness/room'
import type { RuntimeEvent } from '../../../../shared/harness/events'
import { pendingRoomPrompts, promptKey } from './room-interactions-model'

function room(id = 'room-1'): Room {
  return {
    id,
    name: 'Room',
    mode: 'peer',
    policy: snapshotRoomProfile(CODE_ROOM_PROFILE),
    workspace: null,
    participants: [],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1
  }
}

function participant(
  handle: string,
  sessionId: string | undefined,
  adapterId = 'claude'
): RoomParticipantView {
  return {
    handle,
    name: handle,
    kind: 'runtime',
    adapterId,
    ...(sessionId ? { sessionId } : {}),
    status: 'idle',
    busy: false
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

type RuntimeInputEvent = DistributiveOmit<RuntimeEvent, 'sessionId' | 'at'> & {
  sessionId?: string
  at?: number
}

function runtime(seq: number, sessionId: string, event: RuntimeInputEvent): StoredRoomEvent {
  const inner = {
    sessionId: 'embedded-ignored',
    at: seq,
    ...event
  } as RuntimeEvent
  return { type: 'runtime', seq, at: seq, roomId: 'room-1', sessionId, event: inner }
}

function snapshot(
  events: StoredRoomEvent[],
  participants: RoomParticipantView[] = [
    participant('builder', 'session-a'),
    participant('reviewer', 'session-b', 'codex')
  ]
): RoomSnapshot {
  return { room: room(), participants, messages: [], tasks: [], events }
}

describe('pendingRoomPrompts', () => {
  it('derives approvals and questions from concurrent sessions in snapshot order', () => {
    const events: StoredRoomEvent[] = [
      runtime(1, 'session-a', {
        type: 'approval.requested',
        approvalId: 'a1',
        title: 'Run command',
        detail: 'npm test',
        parentCallId: 'call-1'
      }),
      { type: 'message', seq: 2, at: 2, roomId: 'room-1', message: {} as never },
      runtime(3, 'session-a', { type: 'text.delta', delta: 'ignored' }),
      runtime(4, 'session-b', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Which file?',
        options: ['a.ts', 'b.ts']
      }),
      runtime(5, 'session-b', { type: 'turn.started', turnId: 't1' }),
      runtime(6, 'session-a', { type: 'question.requested', questionId: 'q2', prompt: 'Continue?' })
    ]

    const prompts = pendingRoomPrompts(snapshot(events))

    expect(prompts.map((prompt) => prompt.seq)).toEqual([1, 4, 6])
    expect(prompts[0]).toMatchObject({
      kind: 'approval',
      handle: 'builder',
      adapterId: 'claude',
      approvalId: 'a1',
      title: 'Run command',
      detail: 'npm test'
    })
    expect(prompts[1]).toMatchObject({
      kind: 'question',
      handle: 'reviewer',
      adapterId: 'codex',
      questionId: 'q1',
      prompt: 'Which file?',
      options: ['a.ts', 'b.ts']
    })
    expect(prompts[2]).toMatchObject({
      kind: 'question',
      handle: 'builder',
      questionId: 'q2',
      prompt: 'Continue?'
    })
  })

  it('keeps distinct keys when prompt ids collide across kinds and sessions', () => {
    const events = [
      runtime(1, 'session-a', {
        type: 'approval.requested',
        approvalId: 'same',
        title: 'Approve'
      }),
      runtime(2, 'session-b', {
        type: 'approval.requested',
        approvalId: 'same',
        title: 'Other approve'
      }),
      runtime(3, 'session-a', {
        type: 'question.requested',
        questionId: 'same',
        prompt: 'Question'
      })
    ]

    const prompts = pendingRoomPrompts(snapshot(events))

    expect(prompts).toHaveLength(3)
    expect(new Set(prompts.map((prompt) => prompt.key)).size).toBe(3)
    expect(prompts.map((prompt) => prompt.handle)).toEqual(['builder', 'reviewer', 'builder'])
    expect(prompts[0]?.key).toBe(promptKey('room-1', 'session-a', 'approval', 'same'))
  })

  it('removes only the matching session, kind and id on answered events', () => {
    const events = [
      runtime(1, 'session-a', { type: 'approval.requested', approvalId: 'x', title: 'A' }),
      runtime(2, 'session-a', { type: 'approval.requested', approvalId: 'y', title: 'B' }),
      runtime(3, 'session-b', { type: 'approval.requested', approvalId: 'x', title: 'C' }),
      runtime(4, 'session-a', { type: 'approval.answered', approvalId: 'x', decision: 'approved' })
    ]
    expect(
      pendingRoomPrompts(snapshot(events)).map((prompt) =>
        prompt.kind === 'approval' ? prompt.title : prompt.prompt
      )
    ).toEqual(['B', 'C'])

    const questionEvents = [
      runtime(1, 'session-a', { type: 'question.requested', questionId: 'q', prompt: 'One' }),
      runtime(2, 'session-b', { type: 'question.requested', questionId: 'q', prompt: 'Two' }),
      runtime(3, 'session-a', { type: 'question.answered', questionId: 'q', answer: 'yes' })
    ]
    expect(
      pendingRoomPrompts(snapshot(questionEvents)).map((prompt) =>
        prompt.kind === 'question' ? prompt.prompt : prompt.title
      )
    ).toEqual(['Two'])
  })

  it('clears same-turn and turnless prompts on a turn-scoped end only', () => {
    const events = [
      runtime(1, 'session-a', {
        type: 'approval.requested',
        approvalId: 'a-t1',
        title: 'T1',
        turnId: 't1'
      }),
      runtime(2, 'session-a', {
        type: 'question.requested',
        questionId: 'q-t2',
        prompt: 'T2',
        turnId: 't2'
      }),
      runtime(3, 'session-a', {
        type: 'question.requested',
        questionId: 'q-none',
        prompt: 'No turn'
      }),
      runtime(4, 'session-b', {
        type: 'approval.requested',
        approvalId: 'b-t1',
        title: 'Other',
        turnId: 't1'
      }),
      runtime(5, 'session-a', { type: 'turn.ended', turnId: 't1', outcome: 'completed' })
    ]

    const prompts = pendingRoomPrompts(snapshot(events))
    expect(
      prompts.map((prompt) => (prompt.kind === 'approval' ? prompt.approvalId : prompt.questionId))
    ).toEqual(['q-t2', 'b-t1'])
  })

  it('clears every prompt for the session when a turn ends without a turn id', () => {
    const events = [
      runtime(1, 'session-a', {
        type: 'approval.requested',
        approvalId: 'a1',
        title: 'A',
        turnId: 't1'
      }),
      runtime(2, 'session-a', { type: 'question.requested', questionId: 'q1', prompt: 'Q' }),
      runtime(3, 'session-b', {
        type: 'approval.requested',
        approvalId: 'b1',
        title: 'B',
        turnId: 't1'
      }),
      runtime(4, 'session-a', {
        type: 'turn.ended',
        turnId: undefined as unknown as string,
        outcome: 'completed'
      })
    ]

    const prompts = pendingRoomPrompts(snapshot(events))
    expect(prompts).toHaveLength(1)
    expect(prompts[0]?.handle).toBe('reviewer')
  })

  it('deduplicates repeated requests and blocks same-turn resurrection after resolution', () => {
    const events = [
      runtime(1, 'session-a', {
        type: 'approval.requested',
        approvalId: 'a1',
        title: 'First',
        turnId: 't1'
      }),
      runtime(2, 'session-a', {
        type: 'approval.requested',
        approvalId: 'a1',
        title: 'Duplicate',
        turnId: 't1'
      }),
      runtime(3, 'session-a', { type: 'approval.answered', approvalId: 'a1', decision: 'denied' }),
      runtime(4, 'session-a', {
        type: 'approval.requested',
        approvalId: 'a1',
        title: 'Resurrected',
        turnId: 't1'
      }),
      runtime(5, 'session-a', {
        type: 'approval.requested',
        approvalId: 'a1',
        title: 'Next turn',
        turnId: 't2'
      })
    ]

    const prompts = pendingRoomPrompts(snapshot(events))
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toMatchObject({ title: 'Next turn', turnId: 't2' })
  })

  it('retains per-turn tombstones so a late replay cannot resurrect a resolved id', () => {
    const events = [
      runtime(1, 'session-a', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Turn one',
        turnId: 't1'
      }),
      runtime(2, 'session-a', {
        type: 'question.answered',
        questionId: 'q1',
        answer: 'a',
        turnId: 't1'
      }),
      runtime(3, 'session-a', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Turn two',
        turnId: 't2'
      }),
      runtime(4, 'session-a', {
        type: 'question.answered',
        questionId: 'q1',
        answer: 'b',
        turnId: 't2'
      }),
      runtime(5, 'session-a', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Late replay',
        turnId: 't1'
      }),
      runtime(6, 'session-a', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Late replay two',
        turnId: 't2'
      })
    ]

    expect(pendingRoomPrompts(snapshot(events))).toEqual([])
  })

  it('prevents a duplicate request after a turn end from resurrecting the prompt', () => {
    const events = [
      runtime(1, 'session-a', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'First',
        turnId: 't1'
      }),
      runtime(2, 'session-a', { type: 'turn.ended', turnId: 't1', outcome: 'completed' }),
      runtime(3, 'session-a', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Duplicate',
        turnId: 't1'
      }),
      runtime(4, 'session-a', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'New turn',
        turnId: 't2'
      })
    ]

    const prompts = pendingRoomPrompts(snapshot(events))
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toMatchObject({ prompt: 'New turn', turnId: 't2' })
  })

  it('ignores prompts when the session has no current participant binding', () => {
    const events = [
      runtime(1, 'missing-session', {
        type: 'approval.requested',
        approvalId: 'a1',
        title: 'Approve'
      }),
      runtime(2, 'embedded-ignored', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Not bound'
      })
    ]

    expect(pendingRoomPrompts(snapshot(events))).toEqual([])
    expect(pendingRoomPrompts(snapshot(events, [participant('builder', undefined)]))).toEqual([])
  })
})
