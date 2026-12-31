import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { APP_MIGRATIONS, type Migration } from './app-migrations'

/** Options for opening the shared app database; tests inject small migrations. */
export interface AppDatabaseOptions {
  migrations?: Migration[]
  now?: () => number
}

/** The one SQLite connection owned by the main process for app data. */
export interface AppDatabase {
  /** The underlying synchronous SQLite connection; never closed by feature stores. */
  readonly db: DatabaseSync
  /** File path, or `:memory:` in tests. */
  readonly file: string
  /** Migration versions applied before the connection was returned. */
  readonly applied: number[]
  /** Idempotently close the connection; call once during app shutdown. */
  close(): void
}

/** Startup/open/migration failure that must fail closed with a visible error. */
export class AppDatabaseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AppDatabaseError'
  }
}

function configure(db: DatabaseSync, file: string): void {
  db.exec('PRAGMA journal_mode = WAL;')
  if (file !== ':memory:') {
    const mode = (db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined)
      ?.journal_mode
    if (mode?.toLowerCase() !== 'wal') {
      throw new AppDatabaseError(
        `Storage database ${file} cannot enable WAL mode (journal_mode is ${mode ?? 'unknown'})`
      )
    }
  }
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec('PRAGMA busy_timeout = 5000;')
  db.exec('PRAGMA synchronous = NORMAL;')
}

function ensureMigrationTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `)
}

function appliedVersions(db: DatabaseSync): number[] {
  const rows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as unknown as Array<{ version: number }>
  return rows.map((row) => row.version)
}

function applyPending(db: DatabaseSync, migrations: Migration[], now: () => number): void {
  const applied = new Set(appliedVersions(db))
  const ordered = [...migrations].sort((left, right) => left.version - right.version)
  for (const migration of ordered) {
    if (applied.has(migration.version)) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      migration.up(db)
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        migration.version,
        migration.name,
        now()
      )
      db.exec('COMMIT')
    } catch (error) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // The original failure is the useful one; rollback is best-effort.
      }
      throw new AppDatabaseError(
        `Storage migration ${migration.version} (${migration.name}) failed: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }
}

/**
 * When to use: app composition, the harness foundation or tests need the one
 * migrated SQLite connection for app-managed data. Fails closed on open or
 * migration errors and never leaves a half-migrated connection open.
 */
export function openAppDatabase(
  file: string,
  options: AppDatabaseOptions = {}
): AppDatabase {
  const migrations = options.migrations ?? APP_MIGRATIONS
  const now = options.now ?? Date.now
  try {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  } catch (error) {
    throw new AppDatabaseError(
      `Cannot create storage folder for ${file}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  let db: DatabaseSync
  try {
    // Extension loading is needed for the bundled sqlite-vec memory index.
    db = new DatabaseSync(file, { allowExtension: true })
  } catch (error) {
    throw new AppDatabaseError(
      `Cannot open storage database ${file}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  try {
    configure(db, file)
    ensureMigrationTable(db)
    applyPending(db, migrations, now)
  } catch (error) {
    try {
      db.close()
    } catch {
      // Closing on the failure path is best-effort; the startup error is kept.
    }
    if (error instanceof AppDatabaseError) throw error
    throw new AppDatabaseError(
      `Cannot prepare storage database ${file}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  let closed = false
  return {
    db,
    file,
    applied: appliedVersions(db),
    close() {
      if (closed) return
      closed = true
      db.close()
    }
  }
}
