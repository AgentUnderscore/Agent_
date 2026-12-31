import type { DatabaseSync } from 'node:sqlite'

/** SQLite features the app probes at runtime and in packaged smoke checks. */
export interface SqliteFeatures {
  fts5: boolean
}

/** Whether this SQLite build can create an FTS5 virtual table. */
export function probeFts5(db: DatabaseSync): boolean {
  try {
    db.exec('CREATE VIRTUAL TABLE temp.fts5_probe USING fts5(text)')
    db.exec('DROP TABLE temp.fts5_probe')
    return true
  } catch {
    return false
  }
}

/** Probe the optional SQLite features the memory layer depends on. */
export function probeSqliteFeatures(db: DatabaseSync): SqliteFeatures {
  return { fts5: probeFts5(db) }
}
