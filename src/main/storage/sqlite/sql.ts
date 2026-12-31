import type { DatabaseSync } from 'node:sqlite'

/** Run one synchronous block inside an immediate transaction, rolling back on failure. */
export function inTransaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // The original failure is the useful one; rollback is best-effort.
    }
    throw error
  }
}

/**
 * When to use: a repository appends a new ordered row and needs the next
 * position in a table whose only ordered scalar is `position`.
 */
export function nextPosition(db: DatabaseSync, table: string): number {
  const row = db
    .prepare(`SELECT COALESCE(MAX(position), -1) + 1 AS next FROM ${table}`)
    .get() as { next: number }
  return row.next
}
