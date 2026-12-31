import type { TaskStore } from '@a2a-js/sdk/server'
import type { A2aExposure } from '../../shared/a2a-server'
import type { ResolvedExposure } from './exposures'
import { failTasksInState } from './task-store'

const INPUT_REQUIRED_STATE = 6

/**
 * When to use: the A2A server starts and configured exposure targets are
 * resolved; targets that disappeared must fail their suspended tasks.
 */
export async function failUnavailableExposures(
  exposures: A2aExposure[],
  resolved: Array<ResolvedExposure | null>,
  taskStoreFor: (exposureId: string) => TaskStore
): Promise<void> {
  for (let index = 0; index < exposures.length; index += 1) {
    const exposure = exposures[index]!
    if (resolved[index] !== null) continue
    await failTasksInState(
      taskStoreFor(exposure.id),
      INPUT_REQUIRED_STATE,
      `Exposure "${exposure.id}" target is unavailable`
    ).catch((error: unknown) => {
      console.warn('[a2a] failed to close tasks for unavailable exposure', error)
    })
  }
}

/**
 * When to use: stored tasks belong to an exposure id that was removed from
 * settings while the app was closed; fail them with a clear reason.
 */
export async function failRemovedExposures(
  exposures: A2aExposure[],
  storedIds: string[],
  taskStoreFor: (exposureId: string) => TaskStore
): Promise<void> {
  const configured = new Set(exposures.map((exposure) => exposure.id))
  for (const id of storedIds) {
    if (configured.has(id)) continue
    await failTasksInState(
      taskStoreFor(id),
      INPUT_REQUIRED_STATE,
      `Exposure "${id}" was removed`
    ).catch((error: unknown) => {
      console.warn('[a2a] failed to close tasks for removed exposure', error)
    })
  }
}
