import type {
  ExecutionEventBus,
  ExecutionEventBusManager,
  ResultManager,
  TaskStore
} from '@a2a-js/sdk/server'
import type { TaskState as RoomTaskState } from '../../shared/harness/domain'
import type { ResolvedExposure } from './exposures'
import type { A2aOrchestrator, A2aTaskMapping } from './types'

/** Dependencies for one exposure's A2A executor. */
export interface ExposureExecutorDeps {
  exposure: ResolvedExposure
  orchestrator: A2aOrchestrator
  pollMs?: number
  /** Task store used to persist out-of-band watcher updates after execute returns. */
  taskStore?: TaskStore
  /** Bus manager shared with the request handler so restart CancelTask reaches the executor. */
  eventBusManager?: ExecutionEventBusManager
}

/** How stop/apply treats an input-required task when a runtime is disposed. */
export interface ExecutorAbortOptions {
  /** Preserve suspended input-required tasks instead of canceling them. */
  preserveInputRequired?: boolean
  /** Persist input-required tasks as failed with this clear reason. */
  failReason?: string
}

/** Mutable per-A2A-task control shared by execute calls and its watcher. */
export interface TaskControl {
  taskId: string
  contextId: string
  mapping: A2aTaskMapping | null
  abort: AbortController
  eventBus: ExecutionEventBus | null
  terminal: boolean
  canceled: boolean
  /** Set when a suspending stop stops the watcher without changing task state. */
  preserved: boolean
  taskEventPublished: boolean
  lastPublishedState: RoomTaskState | null
  handledPending: Set<string>
  pendingKey: string | null
  mirror: ResultManager | null
  mirrorActive: boolean
  watcher: Promise<void> | null
  waiters: Set<() => void>
}

/** Wake every waiter observing a task control after a state transition. */
export function pulseControl(control: TaskControl): void {
  const waiters = [...control.waiters]
  for (const waiter of waiters) waiter()
}

/**
 * When to use: an execute call must wait until its watcher publishes
 * input-required, reaches a terminal state, or is canceled/aborted.
 */
export function waitUntil(control: TaskControl, predicate: () => boolean): Promise<void> {
  if (predicate()) return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      control.waiters.delete(onPulse)
      control.abort.signal.removeEventListener('abort', onAbort)
      resolve()
    }
    const onPulse = (): void => {
      if (predicate()) done()
    }
    const onAbort = (): void => done()
    if (control.abort.signal.aborted) {
      done()
      return
    }
    control.waiters.add(onPulse)
    control.abort.signal.addEventListener('abort', onAbort, { once: true })
  })
}
