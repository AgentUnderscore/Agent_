import { ResultManager, ServerCallContext } from '@a2a-js/sdk/server'
import type {
  AgentExecutor,
  ExecutionEventBus,
  RequestContext
} from '@a2a-js/sdk/server'
import { publishCanceled, publishExecutionFailure } from './executor-publish'
import {
  runFollowUp,
  runNewTask,
  watchRoomTask,
  type WatchStarter
} from './executor-run'
import {
  pulseControl,
  type ExposureExecutorDeps,
  type TaskControl
} from './executor-types'
import type { A2aTaskMapping } from './types'

function mappingFromMetadata(metadata: Record<string, unknown> | undefined): A2aTaskMapping | null {
  const value = metadata?.a2a
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (
    typeof record.exposureId !== 'string' ||
    typeof record.roomId !== 'string' ||
    typeof record.roomTaskId !== 'string' ||
    typeof record.handle !== 'string'
  ) {
    return null
  }
  return {
    exposureId: record.exposureId,
    roomId: record.roomId,
    roomTaskId: record.roomTaskId,
    handle: record.handle
  }
}

function createControl(
  taskId: string,
  contextId: string,
  mapping: A2aTaskMapping | null,
  eventBus: ExecutionEventBus
): TaskControl {
  return {
    taskId,
    contextId,
    mapping,
    abort: new AbortController(),
    eventBus,
    terminal: false,
    canceled: false,
    taskEventPublished: false,
    lastPublishedState: null,
    handledPending: new Set(),
    pendingKey: null,
    mirror: null,
    mirrorActive: false,
    watcher: null,
    waiters: new Set()
  }
}

/**
 * When to use: one exposed agent or team needs an SDK AgentExecutor that maps
 * A2A tasks to room tasks, keeps a suspended watcher for input-required tasks,
 * bridges approvals/questions across all room participants and cancellation.
 */
export class ExposureExecutor implements AgentExecutor {
  private readonly controls = new Map<string, TaskControl>()
  private readonly watchers = new Set<Promise<void>>()
  private readonly inFlight = new Set<Promise<void>>()
  private disposed = false

  constructor(private readonly deps: ExposureExecutorDeps) {}

  /** Run one A2A execution while tracking it so stop/apply can await settlement. */
  execute(requestContext: RequestContext, eventBus: ExecutionEventBus): Promise<void> {
    const running = this.runExecute(requestContext, eventBus).finally(() => {
      this.inFlight.delete(running)
    })
    this.inFlight.add(running)
    return running
  }

  /** Cancel one task, stop its watcher and publish a canceled terminal update. */
  async cancelTask(taskId: string, eventBus: ExecutionEventBus): Promise<void> {
    const control = this.controls.get(taskId)
    if (control?.terminal) return
    const target = control ?? createControl(taskId, '', null, eventBus)
    if (control) {
      control.canceled = true
      control.abort.abort()
      control.terminal = true
      control.lastPublishedState = 'canceled'
      pulseControl(control)
    }
    const mapping = control?.mapping ?? null
    if (mapping) {
      await this.deps.orchestrator.cancelTask(mapping.roomId, mapping.roomTaskId).catch(() => [])
    }
    await publishCanceled(control?.eventBus ?? eventBus, target, mapping)
    this.controls.delete(taskId)
  }

  /**
   * Stop every task and watcher, cancel mapped room tasks, then await in-flight
   * execute calls so a racing request cannot persist work after stop resolves.
   */
  async abortAll(): Promise<void> {
    this.disposed = true
    const published: Array<Promise<void>> = []
    const cancellations: Array<Promise<unknown>> = []
    for (const [taskId, control] of [...this.controls.entries()]) {
      control.abort.abort()
      if (control.terminal) {
        pulseControl(control)
        this.controls.delete(taskId)
        continue
      }
      control.canceled = true
      control.terminal = true
      control.lastPublishedState = 'canceled'
      publishPendingCanceled(control, published)
      if (control.mapping) {
        cancellations.push(
          this.deps.orchestrator
            .cancelTask(control.mapping.roomId, control.mapping.roomTaskId)
            .catch(() => [])
        )
      }
      pulseControl(control)
      this.controls.delete(taskId)
    }
    await Promise.allSettled([
      ...published,
      ...cancellations,
      ...this.watchers,
      ...this.inFlight
    ])
  }

  private startWatcher: WatchStarter = (control: TaskControl): void => {
    if (control.watcher) return
    const watcher = watchRoomTask(this.deps, control)
      .catch((error: unknown) => {
        console.error('[a2a] room task watcher failed', error)
      })
      .finally(() => {
        this.watchers.delete(watcher)
        control.watcher = null
        if (control.terminal) this.controls.delete(control.taskId)
      })
    control.watcher = watcher
    this.watchers.add(watcher)
  }

  private async runExecute(
    requestContext: RequestContext,
    eventBus: ExecutionEventBus
  ): Promise<void> {
    const taskId = requestContext.taskId
    const existing = this.controls.get(taskId)
    const mapping =
      mappingFromMetadata(requestContext.task?.metadata) ?? existing?.mapping ?? null
    const control =
      existing ?? createControl(taskId, requestContext.contextId, mapping, eventBus)
    control.contextId = requestContext.contextId
    control.eventBus = eventBus
    control.mapping = mapping ?? control.mapping
    if (this.deps.taskStore && !control.mirror) {
      control.mirror = new ResultManager(this.deps.taskStore, new ServerCallContext())
    }
    control.mirrorActive = false
    this.controls.set(taskId, control)
    try {
      if (this.disposed) throw new Error('A2A server is stopping')
      if (requestContext.task) {
        await runFollowUp(this.deps, control, requestContext, eventBus, this.startWatcher)
      } else {
        await runNewTask(this.deps, control, requestContext, eventBus, this.startWatcher)
      }
    } catch (error) {
      await publishExecutionFailure(eventBus, control, error)
    } finally {
      if (control.terminal) this.controls.delete(taskId)
      else control.mirrorActive = Boolean(control.mirror)
    }
  }
}

function publishPendingCanceled(
  control: TaskControl,
  published: Array<Promise<void>>
): void {
  if (!control.eventBus) return
  published.push(publishCanceled(control.eventBus, control))
}
