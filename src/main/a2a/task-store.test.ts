import { TaskState } from '@a2a-js/sdk'
import type { ListTasksRequest, Task } from '@a2a-js/sdk'
import { describe, expect, it } from 'vitest'
import { openAppDatabase } from '../storage/database'
import { A2aTaskStore, failTasksInState, listTasksByState } from './task-store'

function sdkTask(
  id: string,
  contextId: string,
  state: TaskState = TaskState.TASK_STATE_WORKING,
  options: { timestamp?: string; artifact?: boolean } = {}
): Task {
  return {
    id,
    contextId,
    status: {
      state,
      message: undefined,
      timestamp: options.timestamp
    },
    artifacts: options.artifact
      ? [
          {
            artifactId: 'artifact-1',
            name: 'result',
            description: '',
            parts: [
              {
                content: { $case: 'text', value: 'done' },
                metadata: undefined,
                filename: '',
                mediaType: 'text/plain'
              }
            ],
            metadata: undefined,
            extensions: []
          }
        ]
      : [],
    history: [],
    metadata: {}
  } as unknown as Task
}

function listParams(overrides: Partial<ListTasksRequest> = {}): ListTasksRequest {
  return {
    tenant: '',
    contextId: '',
    status: TaskState.TASK_STATE_UNSPECIFIED,
    pageToken: '',
    statusTimestampAfter: undefined,
    includeArtifacts: false,
    ...overrides
  }
}

describe('A2aTaskStore', () => {
  it('scopes tasks per exposure and preserves task JSON across saves', async () => {
    const database = openAppDatabase(':memory:')
    const now = (): number => 100
    const first = new A2aTaskStore(database.db, 'exposure-a', now)
    const second = new A2aTaskStore(database.db, 'exposure-b', now)

    await first.save(sdkTask('task-1', 'ctx-1'))
    await first.save(
      {
        ...sdkTask('task-1', 'ctx-1', TaskState.TASK_STATE_COMPLETED, {
          timestamp: '2026-01-01T00:00:00.000Z',
          artifact: true
        }),
        metadata: { a2a: { roomId: 'room-1' } }
      },
    )
    await second.save(sdkTask('task-2', 'ctx-1'))

    expect(await second.load('task-1')).toBeUndefined()
    expect(await first.load('task-1')).toMatchObject({
      id: 'task-1',
      contextId: 'ctx-1',
      status: { state: TaskState.TASK_STATE_COMPLETED },
      metadata: { a2a: { roomId: 'room-1' } }
    })
    expect((await first.list(listParams())).tasks.map((task) => task.id)).toEqual([
      'task-1'
    ])
    expect((await second.list(listParams())).tasks.map((task) => task.id)).toEqual([
      'task-2'
    ])
    const row = database.db
      .prepare('SELECT created_at, updated_at FROM a2a_tasks WHERE exposure_id = ? AND task_id = ?')
      .get('exposure-a', 'task-1')
    expect(row).toEqual({ created_at: 100, updated_at: 100 })
    database.close()
  })

  it('filters by context, state and timestamp and only includes artifacts on request', async () => {
    const database = openAppDatabase(':memory:')
    let clock = 1
    const store = new A2aTaskStore(database.db, 'exposure-a', () => (clock += 1))
    await store.save(
      sdkTask('a', 'ctx-1', TaskState.TASK_STATE_WORKING, {
        timestamp: '2026-01-01T00:00:00.000Z',
        artifact: true
      }),
    )
    await store.save(
      sdkTask('b', 'ctx-1', TaskState.TASK_STATE_INPUT_REQUIRED, {
        timestamp: '2026-01-02T00:00:00.000Z'
      }),
    )
    await store.save(
      sdkTask('c', 'ctx-2', TaskState.TASK_STATE_WORKING, {
        timestamp: '2026-01-03T00:00:00.000Z'
      }),
    )

    const byContext = await store.list(
      listParams({ contextId: 'ctx-1', includeArtifacts: true }),
    )
    expect(byContext.tasks.map((task) => task.id)).toEqual(['b', 'a'])
    expect(byContext.totalSize).toBe(2)
    expect(byContext.tasks[1]?.artifacts).toHaveLength(1)

    const byState = await store.list(
      listParams({ status: TaskState.TASK_STATE_WORKING }),
    )
    expect(byState.tasks.map((task) => task.id)).toEqual(['c', 'a'])
    expect(byState.tasks.every((task) => task.artifacts.length === 0)).toBe(true)

    const after = await store.list(
      listParams({ statusTimestampAfter: '2026-01-02T12:00:00.000Z' }),
    )
    expect(after.tasks.map((task) => task.id)).toEqual(['c'])
    database.close()
  })

  it('treats statusTimestampAfter as strict and excludes tasks without a timestamp', async () => {
    const database = openAppDatabase(':memory:')
    let clock = 0
    const store = new A2aTaskStore(database.db, 'exposure-a', () => (clock += 1))
    await store.save(
      sdkTask('jan1', 'ctx', TaskState.TASK_STATE_WORKING, {
        timestamp: '2026-01-01T00:00:00.000Z'
      }),
    )
    await store.save(
      sdkTask('jan2', 'ctx', TaskState.TASK_STATE_WORKING, {
        timestamp: '2026-01-02T00:00:00.000Z'
      }),
    )
    await store.save(
      sdkTask('jan3', 'ctx', TaskState.TASK_STATE_WORKING, {
        timestamp: '2026-01-03T00:00:00.000Z'
      }),
    )
    await store.save(sdkTask('undated', 'ctx', TaskState.TASK_STATE_WORKING))

    const boundary = await store.list(
      listParams({ statusTimestampAfter: '2026-01-02T00:00:00.000Z' }),
    )
    expect(boundary.tasks.map((task) => task.id)).toEqual(['jan3'])

    const afterJan1 = await store.list(
      listParams({ statusTimestampAfter: '2026-01-01T00:00:00.000Z' }),
    )
    expect(afterJan1.tasks.map((task) => task.id)).toEqual(['jan3', 'jan2'])
    expect(afterJan1.totalSize).toBe(2)
    database.close()
  })

  it('paginates with stable ordering and a cursor page token', async () => {
    const database = openAppDatabase(':memory:')
    let clock = 10
    const store = new A2aTaskStore(database.db, 'exposure-a', () => {
      clock += 1
      return clock
    })
    for (const id of ['t1', 't2', 't3', 't4', 't5']) {
      await store.save(sdkTask(id, 'ctx'))
    }
    const first = await store.list(listParams({ pageSize: 2 }))
    expect(first.tasks.map((task) => task.id)).toEqual(['t5', 't4'])
    expect(first.totalSize).toBe(5)
    expect(first.nextPageToken).not.toBe('')
    const second = await store.list(
      listParams({ pageSize: 2, pageToken: first.nextPageToken }),
    )
    expect(second.tasks.map((task) => task.id)).toEqual(['t3', 't2'])
    expect(second.nextPageToken).not.toBe('')
    const third = await store.list(
      listParams({ pageSize: 2, pageToken: second.nextPageToken }),
    )
    expect(third.tasks.map((task) => task.id)).toEqual(['t1'])
    expect(third.nextPageToken).toBe('')

    const bad = await store.list(
      listParams({ pageSize: 2, pageToken: 'not-a-cursor' }),
    )
    expect(bad.tasks).toEqual([])

    await store.save(sdkTask('a0', 'ctx'))
    const sameClock = new A2aTaskStore(database.db, 'exposure-b', () => 50)
    await sameClock.save(sdkTask('b2', 'ctx'))
    await sameClock.save(sdkTask('b1', 'ctx'))
    const stable = await sameClock.list(listParams())
    expect(stable.tasks.map((task) => task.id)).toEqual(['b1', 'b2'])
    database.close()
  })

  it('lists tasks by state and fails suspended tasks with a clear reason', async () => {
    const database = openAppDatabase(':memory:')
    const store = new A2aTaskStore(database.db, 'exposure-a')
    await store.save(
      sdkTask('suspended', 'ctx', TaskState.TASK_STATE_INPUT_REQUIRED),
    )
    await store.save(sdkTask('done', 'ctx', TaskState.TASK_STATE_COMPLETED))

    const suspended = await listTasksByState(store, TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(suspended.map((task) => task.id)).toEqual(['suspended'])
    await failTasksInState(store, TaskState.TASK_STATE_INPUT_REQUIRED, 'Exposure target changed')
    const failed = await store.load('suspended')
    expect(failed?.status?.state).toBe(TaskState.TASK_STATE_FAILED)
    expect(failed?.metadata?.a2aPending).toBeNull()
    expect(JSON.stringify(failed)).toContain('Exposure target changed')
    expect(await listTasksByState(store, TaskState.TASK_STATE_INPUT_REQUIRED)).toEqual([])
    database.close()
  })
})
