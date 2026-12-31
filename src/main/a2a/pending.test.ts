import { describe, expect, it } from 'vitest'
import type { Room, StoredRoomEvent } from '../../shared/harness/room'
import type { RoomSnapshot } from '../../shared/harness/room'
import {
  findParticipantPendingRequest,
  findPendingRequest,
  findRoomPendingRequest,
  pendingKey,
  taskStartSeq
} from './pending'

function taskEvent(seq: number, taskId: string): StoredRoomEvent {
  return {
    seq,
    type: 'task',
    at: seq,
    roomId: 'room-1',
    taskId,
    state: seq === 1 ? 'submitted' : 'working',
    from: 'user',
    to: 'researcher',
    parentTaskId: null
  }
}

function approvalRequested(seq: number, approvalId: string): StoredRoomEvent {
  return {
    seq,
    type: 'runtime',
    at: seq,
    roomId: 'room-1',
    sessionId: 'session-1',
    event: {
      type: 'approval.requested',
      at: seq,
      sessionId: 'session-1',
      approvalId,
      title: 'Approve?'
    }
  }
}

describe('pending request replay floors', () => {
  it('uses the latest room task event so a queued task does not inherit an earlier approval', () => {
    const events: StoredRoomEvent[] = [
      taskEvent(1, 'task-a'),
      approvalRequested(2, 'approval-a'),
      taskEvent(3, 'task-b')
    ]
    const floorA = taskStartSeq(events, 'task-a')
    const floorB = taskStartSeq(events, 'task-b')
    expect(floorA).toBe(1)
    expect(floorB).toBe(3)
    expect(findPendingRequest(events, 'session-1', floorA)).toMatchObject({
      kind: 'approval',
      id: 'approval-a'
    })
    expect(findPendingRequest(events, 'session-1', floorB)).toBeNull()
  })

  it('ignores requests before the latest task event but includes later ones', () => {
    const events: StoredRoomEvent[] = [
      taskEvent(1, 'task-a'),
      approvalRequested(2, 'approval-a'),
      taskEvent(3, 'task-a'),
      approvalRequested(4, 'approval-b')
    ]
    expect(taskStartSeq(events, 'task-a')).toBe(3)
    expect(findPendingRequest(events, 'session-1', 3)).toMatchObject({
      kind: 'approval',
      id: 'approval-b'
    })
  })
})

function participantSnapshot(events: StoredRoomEvent[]): RoomSnapshot {
  const room: Room = {
    id: 'room-1',
    name: 'Team room',
    mode: 'peer',
    policy: {
      profileId: 'content',
      profileName: 'Content',
      workspace: { provider: 'shared' },
      tools: [],
      approvals: { requireFor: [] },
      budgets: {}
    },
    workspace: null,
    participants: [
      { handle: 'coordinator', name: 'Coordinator', kind: 'runtime', adapterId: 'opencode', sessionId: 'session-1' },
      { handle: 'member', name: 'Member', kind: 'runtime', adapterId: 'opencode', sessionId: 'session-2' }
    ],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1
  }
  return {
    room,
    participants: room.participants.map((participant) => ({
      ...participant,
      status: 'working',
      busy: true
    })),
    messages: [],
    tasks: [],
    events
  }
}

describe('participant pending attribution', () => {
  it('finds the latest pending request across all room participant sessions and returns its owner', () => {
    const events: StoredRoomEvent[] = [
      taskEvent(1, 'task-a'),
      approvalRequested(2, 'approval-coordinator'),
      {
        seq: 3,
        type: 'runtime',
        at: 3,
        roomId: 'room-1',
        sessionId: 'session-2',
        event: {
          type: 'question.requested',
          at: 3,
          sessionId: 'session-2',
          questionId: 'question-member',
          prompt: 'Pick one?'
        }
      }
    ]
    const snapshot = participantSnapshot(events)
    const pending = findParticipantPendingRequest(snapshot, 1)
    expect(pending).toMatchObject({
      kind: 'question',
      id: 'question-member',
      handle: 'member',
      sessionId: 'session-2'
    })
    const ignored = new Set([pendingKey(pending!, 'member')])
    expect(findParticipantPendingRequest(snapshot, 1, ignored)).toMatchObject({
      kind: 'approval',
      id: 'approval-coordinator',
      handle: 'coordinator',
      sessionId: 'session-1'
    })
  })

  it('clears answered member requests and ignores events before the replay floor', () => {
    const events: StoredRoomEvent[] = [
      taskEvent(1, 'task-a'),
      {
        seq: 2,
        type: 'runtime',
        at: 2,
        roomId: 'room-1',
        sessionId: 'session-2',
        event: {
          type: 'approval.requested',
          at: 2,
          sessionId: 'session-2',
          approvalId: 'approval-member',
          title: 'Approve?'
        }
      },
      {
        seq: 3,
        type: 'runtime',
        at: 3,
        roomId: 'room-1',
        sessionId: 'session-2',
        event: {
          type: 'approval.answered',
          at: 3,
          sessionId: 'session-2',
          approvalId: 'approval-member',
          decision: 'approved'
        }
      }
    ]
    const snapshot = participantSnapshot(events)
    expect(findParticipantPendingRequest(snapshot, 1)).toBeNull()
    expect(findParticipantPendingRequest(snapshot, 2)).toBeNull()
  })

  it('keeps a delegated child prompt that precedes a parent task progress event', () => {
    const events: StoredRoomEvent[] = [
      {
        seq: 1,
        type: 'task',
        at: 1,
        roomId: 'room-1',
        taskId: 'root-task',
        state: 'submitted',
        from: 'user',
        to: 'coordinator',
        parentTaskId: null
      },
      {
        seq: 2,
        type: 'task',
        at: 2,
        roomId: 'room-1',
        taskId: 'child-task',
        state: 'working',
        from: 'coordinator',
        to: 'member',
        parentTaskId: 'root-task'
      },
      {
        seq: 3,
        type: 'runtime',
        at: 3,
        roomId: 'room-1',
        sessionId: 'session-2',
        event: {
          type: 'approval.requested',
          at: 3,
          sessionId: 'session-2',
          approvalId: 'child-approval',
          title: 'Approve child?'
        }
      },
      {
        seq: 4,
        type: 'task',
        at: 4,
        roomId: 'room-1',
        taskId: 'root-task',
        state: 'working',
        from: 'user',
        to: 'coordinator',
        parentTaskId: null
      }
    ]
    const snapshot = participantSnapshot(events)
    snapshot.tasks = [
      {
        id: 'root-task',
        contextId: 'room-1',
        parentTaskId: null,
        from: 'user',
        to: 'coordinator',
        status: { state: 'working', updatedAt: 4 },
        artifacts: [],
        createdAt: 1,
        updatedAt: 4
      },
      {
        id: 'child-task',
        contextId: 'room-1',
        parentTaskId: 'root-task',
        from: 'coordinator',
        to: 'member',
        status: { state: 'working', updatedAt: 3 },
        artifacts: [],
        createdAt: 2,
        updatedAt: 3
      }
    ]
    expect(findRoomPendingRequest(snapshot, 'root-task')).toMatchObject({
      kind: 'approval',
      id: 'child-approval',
      handle: 'member',
      sessionId: 'session-2'
    })
  })

  it('treats a participant without a working task event in the root tree as ineligible', () => {
    const events: StoredRoomEvent[] = [
      {
        seq: 1,
        type: 'task',
        at: 1,
        roomId: 'room-1',
        taskId: 'root-task',
        state: 'submitted',
        from: 'user',
        to: 'coordinator',
        parentTaskId: null
      },
      {
        seq: 2,
        type: 'runtime',
        at: 2,
        roomId: 'room-1',
        sessionId: 'session-2',
        event: {
          type: 'approval.requested',
          at: 2,
          sessionId: 'session-2',
          approvalId: 'earlier-member-prompt',
          title: 'Earlier member prompt'
        }
      },
      {
        seq: 3,
        type: 'task',
        at: 3,
        roomId: 'room-1',
        taskId: 'root-task',
        state: 'working',
        from: 'user',
        to: 'coordinator',
        parentTaskId: null
      }
    ]
    const snapshot = participantSnapshot(events)
    snapshot.tasks = [
      {
        id: 'root-task',
        contextId: 'room-1',
        parentTaskId: null,
        from: 'user',
        to: 'coordinator',
        status: { state: 'working', updatedAt: 3 },
        artifacts: [],
        createdAt: 1,
        updatedAt: 3
      }
    ]
    expect(findRoomPendingRequest(snapshot, 'root-task')).toBeNull()
  })

  it('excludes a queued task with only a submitted event from an earlier approval', () => {
    const events: StoredRoomEvent[] = [
      {
        seq: 1,
        type: 'task',
        at: 1,
        roomId: 'room-1',
        taskId: 'queued-task',
        state: 'submitted',
        from: 'user',
        to: 'coordinator',
        parentTaskId: null
      },
      {
        seq: 2,
        type: 'runtime',
        at: 2,
        roomId: 'room-1',
        sessionId: 'session-1',
        event: {
          type: 'approval.requested',
          at: 2,
          sessionId: 'session-1',
          approvalId: 'first-task-approval',
          title: 'First task prompt'
        }
      }
    ]
    const snapshot = participantSnapshot(events)
    snapshot.tasks = [
      {
        id: 'queued-task',
        contextId: 'room-1',
        parentTaskId: null,
        from: 'user',
        to: 'coordinator',
        status: { state: 'submitted', updatedAt: 1 },
        artifacts: [],
        createdAt: 1,
        updatedAt: 1
      }
    ]
    expect(findRoomPendingRequest(snapshot, 'queued-task')).toBeNull()
  })
})
