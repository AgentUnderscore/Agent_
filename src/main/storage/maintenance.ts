import type { DatabaseSync } from 'node:sqlite'
import { pruneRetention, type PruneRetentionResult } from './retention-prune'

/**
 * When to use: `createServices` startup after migrations; runs one retention
 * pass and logs what was pruned, keeping startup alive when maintenance fails.
 */
export function runStartupStorageMaintenance(
  db: DatabaseSync,
  now: () => number = Date.now
): PruneRetentionResult | null {
  try {
    const result = pruneRetention(db, { now: now() })
    const total = result.roomEvents + result.harnessEvents + result.a2aTasks
    if (total > 0) {
      console.info(
        `[storage] retention pruned ${result.roomEvents} room events, ${result.harnessEvents} harness events, ${result.a2aTasks} A2A tasks`
      )
    }
    return result
  } catch (error) {
    console.warn(
      `[storage] retention pruning failed; continuing startup: ${error instanceof Error ? error.message : String(error)}`
    )
    return null
  }
}
