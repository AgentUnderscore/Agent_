import type { DatabaseSync } from 'node:sqlite'
import { openAppDatabase } from '../storage/database'

/**
 * When to use: harness tests or a standalone harness foundation need a
 * migrated SQLite connection without the shared composition AppDatabase.
 */
export function openHarnessDatabase(file: string): DatabaseSync {
  return openAppDatabase(file).db
}
