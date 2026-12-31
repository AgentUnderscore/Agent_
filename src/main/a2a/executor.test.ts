import { describe, expect, it, vi } from 'vitest'
import { TaskState as SdkTaskState } from '@a2a-js/sdk'
import type { AgentExecutionEvent, ExecutionEventBus, RequestContext } from '@a2a-js/sdk/server'
import type { Task, TaskState } from '../../shared/harness/domain'
import type { Room, StoredRoomEvent } from '../../shared/harness/room'
import type { PeerRoomOrchestrator } from '../harness/room-orchestrator'
import { exposureFingerprint, type ResolvedExposure } from './exposures'
import { ExposureExecutor } from './executor'

const exposure: ResolvedExposure = {
  exposure: { id: 'researcher', kind: 'agent', targetId: 'bot-1' },
  id: 'researcher',
  kind: 'agent',
  targetId: 'bot-1',
  name: 'Researcher',
  description: 'Researches',
  participants: [{ name: 'Researcher', adapterId: 'opencode', metadata: { botID: 'bot-1' } }]
}

function room(): Room {
  return {
    id: 'room-1',
    name: 'Researcher · ctx',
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
      { handle: 'researcher', name: 'Researcher', kind: 'runtime', adapterId: 'opencode' }
    ],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1,
    metadata: {
      a2a: {
        exposureId: 'researcher',
        contextId: 'ctx-1',
        fingerprint: exposureFingerprint(exposure)
      }
    }
  }
}

function roomWithSession(): Room {
  const value = room()
  value.participants = [
    {
      handle: 'researcher',
      name: 'Researcher',
      kind: 'runtime',
      adapterId: 'opencode',
      sessionId: 'session-1'
    }
  ]
  return value
}

function roomTask(state: TaskState): Task {
  return {
    id: 'room-task-1',
    contextId: 'room-1',
    parentTaskId: null,
    from: 'user',
    to: 'researcher',
    status: { state, updatedAt: 1 },
    artifacts:
      state === 'completed'
        ? [{ artifactId: 'artifact-1', name: 'result', parts: [{ kind: 'text', text: 'Done' }] }]
        : [],
    createdAt: 1,
    updatedAt: 1
  }
}

function followUpContext(): RequestContext {
  const base = requestContext()
  return {
    ...base,
    task: {
      id: 'task-1',
      contextId: 'ctx-1',
      status: { state: SdkTaskState.TASK_STATE_INPUT_REQUIRED },
      artifacts: [],
      history: [],
      metadata: {
        a2a: {
          exposureId: 'researcher',
          roomId: 'room-1',
          roomTaskId: 'room-task-1',
          handle: 'researcher'
        }
      }
    }
  } as unknown as RequestContext
}

function statusStates(events: AgentExecutionEvent[]): number[] {
  return events
    .filter((event) => event.kind === 'statusUpdate')
    .map((event) => (event.kind === 'statusUpdate' ? (event.data.status?.state ?? -1) : -1))
}

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function eventBus(): { bus: ExecutionEventBus; events: AgentExecutionEvent[] } {
  const events: AgentExecutionEvent[] = []
  const bus = {
    publish: (event: AgentExecutionEvent) => {
      events.push(event)
    },
    on: () => bus,
    off: () => bus,
    once: () => bus,
    removeAllListeners: () => bus,
    finished: () => undefined
  } as ExecutionEventBus
  return { bus, events }
}

function requestContext(): RequestContext {
  return {
    taskId: 'task-1',
    contextId: 'ctx-1',
    userMessage: {
      messageId: 'm-1',
      contextId: 'ctx-1',
      taskId: 'task-1',
      role: 1,
      parts: [
        {
          content: { $case: 'text', value: 'Do work' },
          metadata: undefined,
          filename: '',
          mediaType: 'text/plain'
        }
      ],
      metadata: undefined,
      extensions: [],
      referenceTaskIds: []
    }
  } as unknown as RequestContext
}

describe('ExposureExecutor abort handling', () => {
  it('does not post a room message when aborted while binding the room', async () => {
    let resolveCreate: ((value: Room) => void) | null = null
    const postMessage = vi.fn()
    const cancelTask = vi.fn(async () => [])
    const orchestrator = {
      listRooms: () => [],
      createRoom: () =>
        new Promise<Room>((resolve) => {
          resolveCreate = resolve
        }),
      postMessage,
      snapshot: () => null,
      respond: () => Promise.resolve(null),
      cancelTask
    } as unknown as PeerRoomOrchestrator
    const executor = new ExposureExecutor({ exposure, orchestrator })
    const { bus, events } = eventBus()
    const running = executor.execute(requestContext(), bus)
    for (let index = 0; index < 6; index += 1) await Promise.resolve()
    expect(resolveCreate).not.toBeNull()
    executor.abortAll()
    resolveCreate!(room())
    await running
    expect(postMessage).not.toHaveBeenCalled()
    expect(cancelTask).not.toHaveBeenCalled()
    expect(events.some((event) => event.kind === 'statusUpdate')).toBe(true)
  })

  it('cancels a room task posted just before abort and does not publish a task event', async () => {
    let resolvePost: ((value: { messages: []; taskIds: string[] }) => void) | null = null
    const postMessage = vi.fn(
      () =>
        new Promise<{ messages: []; taskIds: string[] }>((resolve) => {
          resolvePost = resolve
        })
    )
    const cancelTask = vi.fn(async () => [])
    const orchestrator = {
      listRooms: () => [room()],
      createRoom: vi.fn(),
      postMessage,
      snapshot: () => null,
      respond: () => Promise.resolve(null),
      cancelTask
    } as unknown as PeerRoomOrchestrator
    const executor = new ExposureExecutor({ exposure, orchestrator })
    const { bus, events } = eventBus()
    const running = executor.execute(requestContext(), bus)
    for (let index = 0; index < 6; index += 1) await Promise.resolve()
    expect(postMessage).toHaveBeenCalledTimes(1)
    executor.abortAll()
    resolvePost!({ messages: [], taskIds: ['room-task-1'] })
    await running
    expect(cancelTask).toHaveBeenCalledWith('room-1', 'room-task-1')
    expect(events.some((event) => event.kind === 'task')).toBe(false)
    expect(events.some((event) => event.kind === 'statusUpdate')).toBe(true)
  })
})

function taskWorkingEvent(seq: number, to = 'researcher'): StoredRoomEvent {
  return {
    seq,
    type: 'task',
    at: seq,
    roomId: 'room-1',
    taskId: 'room-task-1',
    state: 'working',
    from: 'user',
    to,
    parentTaskId: null
  }
}

describe('ExposureExecutor suspended watcher and follow-up resync', () => {
  it('resyncs a follow-up with no pending request and completes when the active room task ends', async () => {
    let state: TaskState = 'working'
    const snapshot = vi.fn(() => ({
      room: room(),
      participants: [],
      messages: [],
      tasks: [roomTask(state)],
      events: []
    }))
    const orchestrator = {
      listRooms: () => [room()],
      createRoom: vi.fn(),
      postMessage: vi.fn(),
      snapshot,
      respond: vi.fn(async () => null),
      cancelTask: vi.fn(async () => [])
    } as unknown as PeerRoomOrchestrator
    const executor = new ExposureExecutor({ exposure, orchestrator, pollMs: 10 })
    const { bus, events } = eventBus()
    const running = executor.execute(followUpContext(), bus)
    await waitFor(() => snapshot.mock.calls.length > 0)
    state = 'completed'
    await running
    expect(statusStates(events)).toContain(SdkTaskState.TASK_STATE_COMPLETED)
    expect(statusStates(events)).not.toContain(SdkTaskState.TASK_STATE_FAILED)
    expect(events.some((event) => event.kind === 'artifactUpdate')).toBe(true)
  })

  it('observes an out-of-band room answer without duplicate publishes and publishes completion', async () => {
    let state: TaskState = 'working'
    const eventsList: StoredRoomEvent[] = [
      taskWorkingEvent(1),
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
          approvalId: 'approve-out',
          title: 'Approve?'
        }
      }
    ]
    const snapshot = vi.fn(() => ({
      room: roomWithSession(),
      participants: [],
      messages: [],
      tasks: [roomTask(state)],
      events: [...eventsList]
    }))
    const orchestrator = {
      listRooms: () => [roomWithSession()],
      createRoom: vi.fn(),
      postMessage: vi.fn(async () => ({ messages: [], taskIds: ['room-task-1'] })),
      snapshot,
      respond: vi.fn(async () => null),
      cancelTask: vi.fn(async () => [])
    } as unknown as PeerRoomOrchestrator
    const executor = new ExposureExecutor({ exposure, orchestrator, pollMs: 10 })
    const { bus, events } = eventBus()
    await executor.execute(requestContext(), bus)
    expect(statusStates(events)).toContain(SdkTaskState.TASK_STATE_INPUT_REQUIRED)
    await new Promise((resolve) => setTimeout(resolve, 35))
    expect(statusStates(events).filter((state) => state === SdkTaskState.TASK_STATE_INPUT_REQUIRED)).toHaveLength(1)

    eventsList.push({
      seq: 3,
      type: 'runtime',
      at: 3,
      roomId: 'room-1',
      sessionId: 'session-1',
      event: {
        type: 'approval.answered',
        at: 3,
        sessionId: 'session-1',
        approvalId: 'approve-out',
        decision: 'approved'
      }
    })
    state = 'completed'
    await waitFor(() => statusStates(events).includes(SdkTaskState.TASK_STATE_COMPLETED))
    await new Promise((resolve) => setTimeout(resolve, 35))
    expect(statusStates(events).filter((state) => state === SdkTaskState.TASK_STATE_COMPLETED)).toHaveLength(1)
  })

  it('stops its suspended watcher when the task is canceled', async () => {
    const snapshotEvents: StoredRoomEvent[] = [
      taskWorkingEvent(1),
      {
        seq: 2,
        type: 'runtime',
        at: 2,
        roomId: 'room-1',
        sessionId: 'session-1',
        event: {
          type: 'question.requested',
          at: 2,
          sessionId: 'session-1',
          questionId: 'q-cancel',
          prompt: 'Continue?'
        }
      }
    ]
    const snapshot = vi.fn(() => ({
      room: roomWithSession(),
      participants: [],
      messages: [],
      tasks: [roomTask('working')],
      events: [...snapshotEvents]
    }))
    const cancelTask = vi.fn(async () => [])
    const orchestrator = {
      listRooms: () => [roomWithSession()],
      createRoom: vi.fn(),
      postMessage: vi.fn(async () => ({ messages: [], taskIds: ['room-task-1'] })),
      snapshot,
      respond: vi.fn(async () => null),
      cancelTask
    } as unknown as PeerRoomOrchestrator
    const executor = new ExposureExecutor({ exposure, orchestrator, pollMs: 10 })
    const { bus, events } = eventBus()
    await executor.execute(requestContext(), bus)
    await executor.cancelTask('task-1', bus)
    expect(cancelTask).toHaveBeenCalledWith('room-1', 'room-task-1')
    expect(statusStates(events).filter((state) => state === SdkTaskState.TASK_STATE_CANCELED)).toHaveLength(1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const callsAfterCancel = snapshot.mock.calls.length
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(snapshot.mock.calls.length).toBe(callsAfterCancel)
  })

  it('does not publish another task prompt for a submitted queued task until it is working', async () => {
    let state: TaskState = 'submitted'
    const eventsList: StoredRoomEvent[] = [
      {
        seq: 1,
        type: 'task',
        at: 1,
        roomId: 'room-1',
        taskId: 'first-task',
        state: 'working',
        from: 'user',
        to: 'researcher',
        parentTaskId: null
      },
      {
        seq: 2,
        type: 'task',
        at: 2,
        roomId: 'room-1',
        taskId: 'room-task-1',
        state: 'submitted',
        from: 'user',
        to: 'researcher',
        parentTaskId: null
      },
      {
        seq: 3,
        type: 'runtime',
        at: 3,
        roomId: 'room-1',
        sessionId: 'session-1',
        event: {
          type: 'approval.requested',
          at: 3,
          sessionId: 'session-1',
          approvalId: 'first-approval',
          title: 'First prompt'
        }
      }
    ]
    const snapshot = vi.fn(() => ({
      room: roomWithSession(),
      participants: [],
      messages: [],
      tasks: [roomTask(state)],
      events: [...eventsList]
    }))
    const orchestrator = {
      listRooms: () => [roomWithSession()],
      createRoom: vi.fn(),
      postMessage: vi.fn(async () => ({ messages: [], taskIds: ['room-task-1'] })),
      snapshot,
      respond: vi.fn(async () => null),
      cancelTask: vi.fn(async () => [])
    } as unknown as PeerRoomOrchestrator
    const executor = new ExposureExecutor({ exposure, orchestrator, pollMs: 10 })
    const { bus, events } = eventBus()
    const running = executor.execute(requestContext(), bus)
    await new Promise((resolve) => setTimeout(resolve, 35))
    expect(statusStates(events)).not.toContain(SdkTaskState.TASK_STATE_INPUT_REQUIRED)

    state = 'working'
    eventsList.push(taskWorkingEvent(4), {
      seq: 5,
      type: 'runtime',
      at: 5,
      roomId: 'room-1',
      sessionId: 'session-1',
      event: {
        type: 'approval.requested',
        at: 5,
        sessionId: 'session-1',
        approvalId: 'second-approval',
        title: 'Second prompt'
      }
    })
    await waitFor(() => statusStates(events).includes(SdkTaskState.TASK_STATE_INPUT_REQUIRED))
    await running
    expect(JSON.stringify(events)).toContain('Second prompt')
    expect(JSON.stringify(events)).not.toContain('First prompt')
    await executor.abortAll()
  })
})
