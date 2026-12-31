import { TaskState as SdkTaskState } from '@a2a-js/sdk'
import type { Task as SdkTask } from '@a2a-js/sdk'
import { ResultManager, ServerCallContext } from '@a2a-js/sdk/server'
import type {
  AgentExecutor,
  ExecutionEventBus,
  RequestContext
} from '@a2a-js/sdk/server'
import { finishWithState, publishCanceled, publishExecutionFailure } from './executor-publish'
import {
  runFollowUp,
  runNewTask,
  watchRoomTask,
  type WatchStarter
} from './executor-run'
import {
  pulseControl,
  type ExecutorAbortOptions,
  type ExposureExecutorDeps,
  type TaskControl
} from './executor-types'
import { exposureFingerprint } from './exposures'
import { roomExposureBinding } from './room-binding'
import { failedTask, listTasksByState } from './task-store'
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

function pendingKeyFromMetadata(
  metadata: Record<string, unknown> | undefined,
  fallbackHandle: string
): string | null {
  const value = metadata?.a2aPending
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.kind !== 'string' || typeof record.id !== 'string') return null
  const handle = typeof record.handle === 'string' ? record.handle : fallbackHandle
  return `${handle}:${record.kind}:${record.id}`
}

function noopEventBus(): ExecutionEventBus {
  const bus = {
    publish: () => undefined,
    on: () => bus,
    off: () => bus,
    once: () => bus,
    removeAllListeners: () => bus,
    finished: () => undefined
  } as unknown as ExecutionEventBus
  return bus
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
    preserved: false,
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

  /**
   * When to use: a rebuilt exposure runtime must resume watching preserved
   * input-required tasks from its task store so out-of-band room answers and
   * completion keep updating the persisted task.
   */
  async rehydrate(): Promise<void> {
    if (this.disposed || !this.deps.taskStore) return
    const tasks = await listTasksByState(
      this.deps.taskStore,
      SdkTaskState.TASK_STATE_INPUT_REQUIRED
    )
    const expectedFingerprint = exposureFingerprint(this.deps.exposure)
    for (const task of tasks) {
      if (this.disposed) return
      const mapping = mappingFromMetadata(task.metadata)
      if (!mapping || mapping.exposureId !== this.deps.exposure.id) {
        await this.failStoredTask(task, 'Task is missing its room binding')
        continue
      }
      const snapshot = this.deps.orchestrator.snapshot(mapping.roomId)
      if (!snapshot) {
        await this.failStoredTask(task, `Room not found: ${mapping.roomId}`)
        continue
      }
      const binding = roomExposureBinding(snapshot.room)
      if (!binding || binding.exposureId !== this.deps.exposure.id) {
        await this.failStoredTask(task, 'Task room binding is missing')
        continue
      }
      if (binding.fingerprint !== expectedFingerprint) {
        await this.failStoredTask(
          task,
          `Exposure "${this.deps.exposure.id}" target changed; task cannot continue`
        )
        continue
      }
      const eventBus =
        this.deps.eventBusManager?.createOrGetByTaskId(task.id) ?? noopEventBus()
      const control = createControl(task.id, task.contextId, mapping, eventBus)
      control.mirror = new ResultManager(this.deps.taskStore, new ServerCallContext())
      control.mirrorActive = true
      control.lastPublishedState = 'input-required'
      control.taskEventPublished = true
      control.pendingKey = pendingKeyFromMetadata(task.metadata, mapping.handle)
      this.controls.set(task.id, control)
      this.startWatcher(control)
    }
  }

  private async failStoredTask(task: SdkTask, reason: string): Promise<void> {
    if (!this.deps.taskStore) return
    await this.deps.taskStore.save(failedTask(task, reason), new ServerCallContext())
  }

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
      if (control.mirror) control.mirrorActive = true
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
   * Stop every task and watcher, cancel mapped room tasks for active work,
   * preserve or fail suspended input-required tasks per options, then await
   * in-flight execute calls so a racing request cannot persist work after stop.
   */
  async abortAll(options: ExecutorAbortOptions = {}): Promise<void> {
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
      if (control.lastPublishedState === 'input-required') {
        if (options.failReason) {
          if (control.mirror) control.mirrorActive = true
          const bus = control.eventBus ?? noopEventBus()
          published.push(finishWithState(bus, control, 'failed', options.failReason))
        } else if (options.preserveInputRequired) {
          control.preserved = true
          pulseControl(control)
        } else {
          control.canceled = true
          control.terminal = true
          control.lastPublishedState = 'canceled'
          if (control.mirror) control.mirrorActive = true
          published.push(publishCanceled(control.eventBus ?? noopEventBus(), control))
          if (control.mapping) {
            cancellations.push(
              this.deps.orchestrator
                .cancelTask(control.mapping.roomId, control.mapping.roomTaskId)
                .catch(() => [])
            )
          }
          pulseControl(control)
        }
        this.controls.delete(taskId)
        continue
      }
      control.canceled = true
      control.terminal = true
      control.lastPublishedState = 'canceled'
      if (control.mirror) control.mirrorActive = true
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
    control.preserved = false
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
