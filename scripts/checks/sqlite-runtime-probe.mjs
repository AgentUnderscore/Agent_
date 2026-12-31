import { DatabaseSync } from 'node:sqlite'
import { getLoadablePath } from 'sqlite-vec'

/**
 * Probe SQLite FTS5, JSONB and optional sqlite-vec support on one connection.
 * Injectable implementations let tests exercise both extension outcomes.
 */
export function probeSqliteRuntime(options = {}) {
  const DatabaseSyncImpl = options.DatabaseSyncImpl ?? DatabaseSync
  const getVecLoadablePath = options.getVecLoadablePath ?? getLoadablePath
  const db = new DatabaseSyncImpl(':memory:', { allowExtension: true })
  let sqlite
  try {
    const row = db.prepare('select sqlite_version() as version').get()
    sqlite = row?.version ?? 'unknown'
  } catch {
    sqlite = 'unknown'
  }
  let fts5 = true
  try {
    db.exec('CREATE VIRTUAL TABLE temp.fts5_probe USING fts5(text)')
    db.exec('DROP TABLE temp.fts5_probe')
  } catch {
    fts5 = false
  }
  let jsonb
  try {
    jsonb = db.prepare("SELECT typeof(jsonb('{}')) AS kind").get()?.kind === 'blob'
  } catch {
    jsonb = false
  }
  let sqliteVec = false
  try {
    const path = getVecLoadablePath()
    if (path) {
      db.loadExtension(path)
      db.exec('CREATE VIRTUAL TABLE temp.vec0_probe USING vec0(embedding float[2])')
      db.exec('DROP TABLE temp.vec0_probe')
      sqliteVec = true
    }
  } catch {
    sqliteVec = false
  }
  db.close()
  return {
    runtime: process.versions.electron ? 'electron' : 'node',
    node: process.versions.node,
    electron: process.versions.electron ?? null,
    sqlite,
    fts5,
    jsonb,
    sqliteVec
  }
}
