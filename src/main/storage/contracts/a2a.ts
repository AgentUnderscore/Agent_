import { TaskState } from '@a2a-js/sdk'
import type { ListTasksRequest, ListTasksResponse, Task } from '@a2a-js/sdk'
import { expect } from 'vitest'
import type { StorageContractCase, StorageContractContext } from './context'

function contractTask(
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
            artifactId: `artifact-${id}`,
            name: 'result',
            description: '',
            parts: [
              {
                content: { $case: 'text', value: 'contract result' },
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

function listQuery(overrides: Partial<ListTasksRequest> = {}): ListTasksRequest {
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

function taskIds(response: ListTasksResponse): string[] {
  return response.tasks.map((task) => task.id)
}

async function saveTask(
  ctx: StorageContractContext,
  exposureId: string,
  id: string,
  contextId: string,
  state?: TaskState,
  options?: { timestamp?: string; artifact?: boolean }
): Promise<void> {
  await ctx.a2aTasks.save(exposureId, contractTask(id, contextId, state, options))
}

async function listIds(
  ctx: StorageContractContext,
  exposureId: string,
  overrides: Partial<ListTasksRequest> = {}
): Promise<string[]> {
  return taskIds(await ctx.a2aTasks.list(exposureId, listQuery(overrides)))
}

async function seedListTasks(ctx: StorageContractContext): Promise<void> {
  await saveTask(ctx, 'exposure-a', 'task-c', 'ctx-one')
  await saveTask(ctx, 'exposure-a', 'task-a', 'ctx-one')
  await saveTask(ctx, 'exposure-a', 'task-b', 'ctx-two')
}

/**
 * When to use: SQLite and Postgres A2A task adapters must agree on exposure
 * scoping, list filters, cursor pagination, artifact inclusion and recovery.
 */
export const A2A_CONTRACT_CASES: StorageContractCase[] = [
  {
    name: 'A2A tasks isolate per exposure and preserve SDK task JSON',
    async run(ctx) {
      await saveTask(ctx, 'exposure-a', 'task-one', 'ctx-one')
      await saveTask(ctx, 'exposure-b', 'task-other', 'ctx-one')
      await ctx.a2aTasks.save('exposure-a', {
        ...contractTask('task-one', 'ctx-one', TaskState.TASK_STATE_COMPLETED, {
          timestamp: '2026-01-01T00:00:00.000Z',
          artifact: true
        }),
        metadata: { contract: { room: 'room-one' } }
      })
      expect(await ctx.a2aTasks.load('exposure-b', 'task-one')).toBeUndefined()
      expect(await ctx.a2aTasks.load('exposure-a', 'task-one')).toMatchObject({
        id: 'task-one',
        status: { state: TaskState.TASK_STATE_COMPLETED },
        metadata: { contract: { room: 'room-one' } }
      })
      expect(await listIds(ctx, 'exposure-a')).toEqual(['task-one'])
      expect(await listIds(ctx, 'exposure-b')).toEqual(['task-other'])
    }
  },
  {
    name: 'A2A task list filters by context, state and timestamp',
    async run(ctx) {
      await seedListTasks(ctx)
      await saveTask(ctx, 'exposure-a', 'task-d', 'ctx-one', TaskState.TASK_STATE_COMPLETED, {
        timestamp: '2026-02-01T00:00:00.000Z',
        artifact: true
      })
      const all = await ctx.a2aTasks.list('exposure-a', listQuery())
      expect(taskIds(all)).toEqual(['task-a', 'task-b', 'task-c', 'task-d'])
      expect(all.tasks[0].artifacts).toEqual([])
      expect(all.totalSize).toBe(4)
      expect(await listIds(ctx, 'exposure-a', { contextId: 'ctx-one' })).toEqual([
        'task-a',
        'task-c',
        'task-d'
      ])
      const completed = await ctx.a2aTasks.list(
        'exposure-a',
        listQuery({ status: TaskState.TASK_STATE_COMPLETED, includeArtifacts: true })
      )
      expect(taskIds(completed)).toEqual(['task-d'])
      expect(completed.tasks[0].artifacts).toHaveLength(1)
      expect(
        await listIds(ctx, 'exposure-a', {
          statusTimestampAfter: '2026-01-15T00:00:00.000Z'
        })
      ).toEqual(['task-d'])
      expect(await listIds(ctx, 'exposure-a', { statusTimestampAfter: 'not-a-date' })).toEqual([])
    }
  },
  {
    name: 'A2A task list paginates deterministically and rejects bad cursors',
    async run(ctx) {
      await seedListTasks(ctx)
      await saveTask(ctx, 'exposure-a', 'task-d', 'ctx-one')
      const firstPage = await ctx.a2aTasks.list('exposure-a', listQuery({ pageSize: 2 }))
      expect(taskIds(firstPage)).toEqual(['task-a', 'task-b'])
      expect(firstPage.nextPageToken).not.toBe('')
      const secondPage = await ctx.a2aTasks.list(
        'exposure-a',
        listQuery({ pageSize: 2, pageToken: firstPage.nextPageToken })
      )
      expect(taskIds(secondPage)).toEqual(['task-c', 'task-d'])
      expect(secondPage.nextPageToken).toBe('')
      const badToken = await ctx.a2aTasks.list('exposure-a', listQuery({ pageToken: 'bad-token' }))
      expect(badToken.tasks).toEqual([])
    }
  },
  {
    name: 'A2A task recovery lists one state and every stored exposure',
    async run(ctx) {
      await saveTask(ctx, 'exposure-z', 'task-one', 'ctx-one')
      await saveTask(ctx, 'exposure-z', 'task-two', 'ctx-one', TaskState.TASK_STATE_FAILED)
      await saveTask(ctx, 'exposure-a', 'task-three', 'ctx-one', TaskState.TASK_STATE_FAILED)
      const failed = await ctx.a2aTasks.listByState('exposure-z', TaskState.TASK_STATE_FAILED)
      expect(failed.map((task) => task.id)).toEqual(['task-two'])
      expect((await ctx.a2aTasks.exposureIds()).sort()).toEqual(['exposure-a', 'exposure-z'])
    }
  }
]
