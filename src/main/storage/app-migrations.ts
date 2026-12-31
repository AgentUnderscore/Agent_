import type { DatabaseSync } from 'node:sqlite'

/** One ordered, idempotent change to the app SQLite schema or data. */
export interface Migration {
  version: number
  name: string
  up(db: DatabaseSync): void
}

const HARNESS_TABLES_SCHEMA = `
CREATE TABLE IF NOT EXISTS harness_sessions (
  id TEXT PRIMARY KEY,
  adapter_id TEXT NOT NULL,
  native_ref TEXT,
  workspace TEXT,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  metadata TEXT
);
CREATE TABLE IF NOT EXISTS harness_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  turn_id TEXT,
  type TEXT NOT NULL,
  at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS harness_tasks (
  id TEXT PRIMARY KEY,
  context_id TEXT NOT NULL,
  parent_task_id TEXT,
  from_agent TEXT NOT NULL,
  to_agent TEXT NOT NULL,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  task_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS harness_inbox (
  id TEXT PRIMARY KEY,
  recipient TEXT NOT NULL,
  sender TEXT NOT NULL,
  task_id TEXT,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  message_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS harness_rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  room_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS harness_room_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL,
  type TEXT NOT NULL,
  at INTEGER NOT NULL,
  payload TEXT NOT NULL
);
`

const HARNESS_INDEXES_SCHEMA = `
CREATE INDEX IF NOT EXISTS harness_events_by_session
  ON harness_events(session_id, seq);
CREATE INDEX IF NOT EXISTS harness_tasks_by_context
  ON harness_tasks(context_id, created_at);
CREATE INDEX IF NOT EXISTS harness_tasks_by_parent
  ON harness_tasks(parent_task_id);
CREATE INDEX IF NOT EXISTS harness_inbox_by_recipient
  ON harness_inbox(recipient, created_at);
CREATE INDEX IF NOT EXISTS harness_room_events_by_room
  ON harness_room_events(room_id, seq);
`

const HARNESS_ADOPTION: Record<string, Array<[string, string]>> = {
  harness_sessions: [
    ['adapter_id', "TEXT NOT NULL DEFAULT ''"],
    ['native_ref', 'TEXT'],
    ['workspace', 'TEXT'],
    ['state', "TEXT NOT NULL DEFAULT 'active'"],
    ['created_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['updated_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['metadata', 'TEXT']
  ],
  harness_events: [
    ['session_id', "TEXT NOT NULL DEFAULT ''"],
    ['turn_id', 'TEXT'],
    ['type', "TEXT NOT NULL DEFAULT ''"],
    ['at', 'INTEGER NOT NULL DEFAULT 0'],
    ['payload', "TEXT NOT NULL DEFAULT '{}'"]
  ],
  harness_tasks: [
    ['context_id', "TEXT NOT NULL DEFAULT ''"],
    ['parent_task_id', 'TEXT'],
    ['from_agent', "TEXT NOT NULL DEFAULT ''"],
    ['to_agent', "TEXT NOT NULL DEFAULT ''"],
    ['state', "TEXT NOT NULL DEFAULT 'pending'"],
    ['created_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['updated_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['task_json', "TEXT NOT NULL DEFAULT '{}'"]
  ],
  harness_inbox: [
    ['recipient', "TEXT NOT NULL DEFAULT ''"],
    ['sender', "TEXT NOT NULL DEFAULT ''"],
    ['task_id', 'TEXT'],
    ['kind', "TEXT NOT NULL DEFAULT 'message'"],
    ['created_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['read_at', 'INTEGER'],
    ['message_json', "TEXT NOT NULL DEFAULT '{}'"]
  ],
  harness_rooms: [
    ['name', "TEXT NOT NULL DEFAULT ''"],
    ['created_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['updated_at', 'INTEGER NOT NULL DEFAULT 0'],
    ['room_json', "TEXT NOT NULL DEFAULT '{}'"]
  ],
  harness_room_events: [
    ['room_id', "TEXT NOT NULL DEFAULT ''"],
    ['type', "TEXT NOT NULL DEFAULT ''"],
    ['at', 'INTEGER NOT NULL DEFAULT 0'],
    ['payload', "TEXT NOT NULL DEFAULT '{}'"]
  ]
}

function existingColumns(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as Array<{ name: string }>
  return new Set(rows.map((row) => row.name))
}

function adoptHarnessColumns(db: DatabaseSync): void {
  for (const [table, columns] of Object.entries(HARNESS_ADOPTION)) {
    const present = existingColumns(db, table)
    if (present.size === 0) continue
    for (const [column, definition] of columns) {
      if (present.has(column)) continue
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
    }
  }
}

/**
 * When to use: the desktop app database opens; migration 1 creates the harness
 * schema on fresh files and adopts older dev harness tables without data loss.
 */
export const APP_MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'harness-baseline',
    up(db) {
      db.exec(HARNESS_TABLES_SCHEMA)
      adoptHarnessColumns(db)
      db.exec(HARNESS_INDEXES_SCHEMA)
      db.exec(`
        CREATE TABLE IF NOT EXISTS legacy_imports (
          source TEXT PRIMARY KEY,
          imported_at INTEGER NOT NULL
        );
      `)
    }
  },
  {
    version: 2,
    name: 'a2a-tasks-and-secrets',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS a2a_tasks (
          exposure_id TEXT NOT NULL,
          task_id TEXT NOT NULL,
          context_id TEXT NOT NULL,
          state INTEGER NOT NULL,
          task_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (exposure_id, task_id)
        );
        CREATE INDEX IF NOT EXISTS a2a_tasks_by_exposure_context
          ON a2a_tasks(exposure_id, context_id);
        CREATE TABLE IF NOT EXISTS secrets (
          key TEXT PRIMARY KEY,
          cipher TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `)
    }
  }
]
