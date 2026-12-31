import type { TaskStore } from '@a2a-js/sdk/server'
import type { A2aExposure } from '../../shared/a2a-server'
import type { ExecutorAbortOptions } from './executor-types'
import {
  exposureFingerprint,
  resolveExposure,
  type ExposureDirectories,
  type ResolvedExposure
} from './exposures'
import { createExposureRuntime, type ExposureRuntime } from './runtime'
import type { A2aOrchestrator } from './types'

/** Options for the per-server live exposure runtime cache. */
export interface ExposureRuntimeManagerOptions {
  exposures: A2aExposure[]
  baseUrl: string
  directories: ExposureDirectories
  orchestrator: A2aOrchestrator
  /** Build a fresh exposure-scoped task store for each rebuilt runtime. */
  taskStoreFor: (exposureId: string) => TaskStore
  isActive: () => boolean
}

/** How shutdown treats suspended input-required tasks per runtime. */
export interface RuntimeShutdownOptions {
  /** Preserve suspended tasks when no fail callback gives a reason. */
  preserveInputRequired?: boolean
  /** Return a failure reason to fail a runtime's input-required tasks, or null to preserve. */
  failInputRequired?: (runtime: ExposureRuntime) => string | null
}

/** Live exposure runtime cache that validates and rebuilds runtimes by fingerprint. */
export interface ExposureRuntimeManager {
  resolve(id: string): Promise<ExposureRuntime | null>
  sync(id: string, resolved: ResolvedExposure): Promise<ExposureRuntime | null>
  invalidate(id: string): Promise<void>
  shutdown(options?: RuntimeShutdownOptions): Promise<void>
}

function abortOptions(
  runtime: ExposureRuntime,
  options?: RuntimeShutdownOptions
): ExecutorAbortOptions {
  if (!options) return { preserveInputRequired: true }
  if (options.failInputRequired) {
    const failReason = options.failInputRequired(runtime)
    if (failReason) return { preserveInputRequired: false, failReason }
    return { preserveInputRequired: true }
  }
  return { preserveInputRequired: options.preserveInputRequired === true }
}

function trackAbort(
  runtime: ExposureRuntime,
  aborts: Set<Promise<void>>,
  options?: RuntimeShutdownOptions
): Promise<void> {
  const abort = runtime.executor
    .abortAll(abortOptions(runtime, options))
    .catch(() => undefined)
  aborts.add(abort)
  void abort.finally(() => aborts.delete(abort))
  return abort
}

function enqueueTask<T>(
  queues: Map<string, Promise<void>>,
  id: string,
  task: () => Promise<T>
): Promise<T> {
  const previous = queues.get(id) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(task)
  const tail = next.then(
    () => undefined,
    () => undefined
  )
  queues.set(id, tail)
  void tail.finally(() => {
    if (queues.get(id) === tail) queues.delete(id)
  })
  return next
}

class ExposureRuntimeCache implements ExposureRuntimeManager {
  private readonly runtimes = new Map<string, ExposureRuntime>()
  private readonly exposuresById: Map<string, A2aExposure>
  private readonly queues = new Map<string, Promise<void>>()
  private readonly aborts = new Set<Promise<void>>()
  private shuttingDown = false

  constructor(private readonly options: ExposureRuntimeManagerOptions) {
    this.exposuresById = new Map(options.exposures.map((exposure) => [exposure.id, exposure]))
  }

  private active(): boolean {
    return !this.shuttingDown && this.options.isActive()
  }

  private async disposeUnlocked(id: string, failReason: string): Promise<void> {
    const old = this.runtimes.get(id)
    if (!old) return
    this.runtimes.delete(id)
    await trackAbort(old, this.aborts, {
      preserveInputRequired: false,
      failInputRequired: () => failReason
    })
  }

  private async syncUnlocked(
    id: string,
    resolved: ResolvedExposure
  ): Promise<ExposureRuntime | null> {
    if (!this.active()) return null
    const existing = this.runtimes.get(id)
    if (existing && existing.fingerprint === exposureFingerprint(resolved)) return existing
    if (existing) {
      await this.disposeUnlocked(id, `Exposure "${id}" target changed; task cannot continue`)
    }
    if (!this.active()) return null
    const runtime = createExposureRuntime({
      exposure: resolved,
      baseUrl: this.options.baseUrl,
      orchestrator: this.options.orchestrator,
      taskStore: this.options.taskStoreFor(id)
    })
    await runtime.executor.rehydrate()
    if (!this.active()) {
      await trackAbort(runtime, this.aborts, {
        preserveInputRequired: false,
        failInputRequired: () => 'A2A server is stopping'
      })
      return null
    }
    this.runtimes.set(id, runtime)
    return runtime
  }

  private async resolveUnlocked(id: string): Promise<ExposureRuntime | null> {
    if (!this.active()) return null
    const exposure = this.exposuresById.get(id)
    if (!exposure) {
      await this.disposeUnlocked(id, `Exposure "${id}" was removed`)
      return null
    }
    let resolved: ResolvedExposure
    try {
      resolved = await resolveExposure(this.options.directories, exposure)
    } catch {
      await this.disposeUnlocked(id, `Exposure "${id}" target is unavailable`)
      return null
    }
    return this.syncUnlocked(id, resolved)
  }

  resolve(id: string): Promise<ExposureRuntime | null> {
    return enqueueTask(this.queues, id, () => this.resolveUnlocked(id))
  }

  sync(id: string, resolved: ResolvedExposure): Promise<ExposureRuntime | null> {
    return enqueueTask(this.queues, id, () => this.syncUnlocked(id, resolved))
  }

  invalidate(id: string): Promise<void> {
    return enqueueTask(this.queues, id, async () => {
      await this.disposeUnlocked(id, `Exposure "${id}" target is unavailable`)
    })
  }

  async shutdown(shutdownOptions?: RuntimeShutdownOptions): Promise<void> {
    this.shuttingDown = true
    const current = [...this.runtimes.values()]
    this.runtimes.clear()
    const tasks: Array<Promise<unknown>> = [
      ...current.map((runtime) => trackAbort(runtime, this.aborts, shutdownOptions)),
      ...this.aborts,
      ...this.queues.values()
    ]
    await Promise.allSettled(tasks)
  }
}

/**
 * When to use: the A2A HTTP server must serve live exposure cards/executors,
 * rebuilding when a target is renamed or edited and failing or preserving
 * suspended tasks when an exposure changes.
 */
export function createExposureRuntimeManager(
  options: ExposureRuntimeManagerOptions
): ExposureRuntimeManager {
  return new ExposureRuntimeCache(options)
}
