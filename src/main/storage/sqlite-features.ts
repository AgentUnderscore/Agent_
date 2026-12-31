import type { DatabaseSync } from 'node:sqlite'
import { loadSqliteVec, type SqliteVecPathOptions } from './sqlite/vector-helpers'

/** SQLite features the app probes at runtime and in packaged smoke checks. */
export interface SqliteFeatures {
  fts5: boolean
  jsonb: boolean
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

/** Whether this SQLite build supports binary JSONB values via `jsonb()`. */
export function probeJsonb(db: DatabaseSync): boolean {
  try {
    const row = db.prepare("SELECT typeof(jsonb('{}')) AS kind").get() as
      | { kind?: string }
      | undefined
    return row?.kind === 'blob'
  } catch {
    return false
  }
}

/** Probe the optional SQLite features the memory layer depends on. */
export function probeSqliteFeatures(db: DatabaseSync): SqliteFeatures {
  return { fts5: probeFts5(db), jsonb: probeJsonb(db) }
}

/**
 * When to use: startup diagnostics and tests check whether the bundled
 * sqlite-vec extension loads on this connection; false selects cosine fallback.
 */
export function probeSqliteVec(db: DatabaseSync, options?: SqliteVecPathOptions): boolean {
  return loadSqliteVec(db, options)
}
