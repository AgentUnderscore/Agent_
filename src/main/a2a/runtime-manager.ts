import type { A2aExposure } from '../../shared/a2a-server'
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
  isActive: () => boolean
}

/** Live exposure runtime cache that validates and rebuilds runtimes by fingerprint. */
export interface ExposureRuntimeManager {
  resolve(id: string): Promise<ExposureRuntime | null>
  sync(id: string, resolved: ResolvedExposure): Promise<ExposureRuntime | null>
  invalidate(id: string): Promise<void>
  shutdown(): Promise<void>
}

function trackAbort(
  runtime: ExposureRuntime,
  aborts: Set<Promise<void>>
): Promise<void> {
  const abort = runtime.executor.abortAll().catch(() => undefined)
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

/**
 * When to use: the A2A HTTP server must serve live exposure cards/executors,
 * rebuilding when a target is renamed or edited and aborting removed targets.
 */
export function createExposureRuntimeManager(
  options: ExposureRuntimeManagerOptions
): ExposureRuntimeManager {
  const runtimes = new Map<string, ExposureRuntime>()
  const exposuresById = new Map(options.exposures.map((exposure) => [exposure.id, exposure]))
  const queues = new Map<string, Promise<void>>()
  const aborts = new Set<Promise<void>>()
  let shuttingDown = false
  const active = (): boolean => !shuttingDown && options.isActive()

  async function disposeUnlocked(id: string): Promise<void> {
    const old = runtimes.get(id)
    if (!old) return
    runtimes.delete(id)
    await trackAbort(old, aborts)
  }

  async function syncUnlocked(
    id: string,
    resolved: ResolvedExposure
  ): Promise<ExposureRuntime | null> {
    if (!active()) return null
    const existing = runtimes.get(id)
    if (existing && existing.fingerprint === exposureFingerprint(resolved)) return existing
    if (existing) await disposeUnlocked(id)
    if (!active()) return null
    const runtime = createExposureRuntime({
      exposure: resolved,
      baseUrl: options.baseUrl,
      orchestrator: options.orchestrator
    })
    runtimes.set(id, runtime)
    return runtime
  }

  async function resolveUnlocked(id: string): Promise<ExposureRuntime | null> {
    if (!active()) return null
    const exposure = exposuresById.get(id)
    if (!exposure) {
      await disposeUnlocked(id)
      return null
    }
    let resolved: ResolvedExposure
    try {
      resolved = await resolveExposure(options.directories, exposure)
    } catch {
      await disposeUnlocked(id)
      return null
    }
    return syncUnlocked(id, resolved)
  }

  return {
    resolve(id) {
      return enqueueTask(queues, id, () => resolveUnlocked(id))
    },
    sync(id, resolved) {
      return enqueueTask(queues, id, () => syncUnlocked(id, resolved))
    },
    invalidate(id) {
      return enqueueTask(queues, id, async () => {
        await disposeUnlocked(id)
      })
    },
    async shutdown() {
      shuttingDown = true
      const current = [...runtimes.values()]
      runtimes.clear()
      const tasks: Array<Promise<unknown>> = [
        ...current.map((runtime) => trackAbort(runtime, aborts)),
        ...aborts,
        ...queues.values()
      ]
      await Promise.allSettled(tasks)
    }
  }
}
