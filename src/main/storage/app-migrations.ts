import type { DatabaseSync } from 'node:sqlite'
import { probeFts5 } from './sqlite-features'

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

const DOMAIN_SCHEMA = `
CREATE TABLE IF NOT EXISTS bots (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  workspace TEXT NOT NULL,
  role_id TEXT NOT NULL,
  preset_id TEXT,
  model_json BLOB,
  profile_json BLOB NOT NULL,
  appearance_json BLOB,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS bots_by_position ON bots(position);
CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  icon_role TEXT NOT NULL,
  instructions TEXT NOT NULL,
  tool_policy_json BLOB NOT NULL,
  permission_rules_json BLOB,
  skill_ids_json BLOB NOT NULL,
  builtin INTEGER NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS roles_by_position ON roles(position);
CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brief TEXT NOT NULL,
  preset_id TEXT,
  members_json BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS teams_by_position ON teams(position);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  folder TEXT NOT NULL,
  brief TEXT NOT NULL,
  teams_json BLOB,
  agents_json BLOB,
  participants_json BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_by_position ON projects(position);
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  workspace TEXT NOT NULL,
  session_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  brief TEXT,
  teams_json BLOB,
  project_id TEXT,
  project_team_id TEXT,
  project_team_name TEXT,
  custom_roster INTEGER,
  participants_json BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  position INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chats_by_position ON chats(position);
CREATE INDEX IF NOT EXISTS chats_by_session ON chats(session_id);
CREATE INDEX IF NOT EXISTS chats_by_project ON chats(project_id);
CREATE INDEX IF NOT EXISTS chats_by_bot ON chats(bot_id);
CREATE TABLE IF NOT EXISTS session_forks (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  fork_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('history', 'briefing')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_forks_by_source ON session_forks(source_id, seq);
CREATE INDEX IF NOT EXISTS session_forks_by_fork ON session_forks(fork_id);
CREATE TABLE IF NOT EXISTS a2ui_surfaces (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL,
  title TEXT,
  messages_json BLOB NOT NULL,
  surface_ids_json BLOB NOT NULL,
  component_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS a2ui_surfaces_by_session ON a2ui_surfaces(session_id, seq);
CREATE TABLE IF NOT EXISTS a2ui_actions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  session_id TEXT NOT NULL,
  surface_id TEXT NOT NULL,
  action TEXT NOT NULL,
  context_json BLOB NOT NULL,
  source_component_id TEXT,
  timestamp TEXT,
  user_message TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  error TEXT,
  prompt_text TEXT NOT NULL,
  message_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS a2ui_actions_by_session ON a2ui_actions(session_id, seq);
`

const MEMORY_SCHEMA = `
CREATE TABLE IF NOT EXISTS memory_records (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('session','room','agent','project','global')),
  scope_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('fact','decision','preference','summary','procedure','lesson','artifact','note')),
  text TEXT NOT NULL,
  author_kind TEXT NOT NULL CHECK (author_kind IN ('user','agent','system')),
  author_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('active','proposed','archived')),
  confidence REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  source_json BLOB,
  content_hash TEXT NOT NULL,
  supersedes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER,
  metadata_json BLOB
);
CREATE INDEX IF NOT EXISTS memory_records_scope
  ON memory_records(scope, scope_id, status, updated_at);
CREATE INDEX IF NOT EXISTS memory_records_hash
  ON memory_records(scope, scope_id, content_hash);
CREATE INDEX IF NOT EXISTS memory_records_supersedes
  ON memory_records(supersedes);
CREATE TABLE IF NOT EXISTS memory_tombstones (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  scope_id TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS memory_tombstones_scope
  ON memory_tombstones(scope, scope_id, deleted_at);
CREATE TABLE IF NOT EXISTS memory_embeddings (
  record_seq INTEGER NOT NULL REFERENCES memory_records(seq) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  vector BLOB NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (record_seq, fingerprint)
);
CREATE INDEX IF NOT EXISTS memory_embeddings_by_fingerprint
  ON memory_embeddings(fingerprint);
CREATE TABLE IF NOT EXISTS memory_embedding_jobs (
  record_seq INTEGER NOT NULL REFERENCES memory_records(seq) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (record_seq, fingerprint)
);
CREATE INDEX IF NOT EXISTS memory_embedding_jobs_due
  ON memory_embedding_jobs(next_attempt_at, record_seq);
CREATE TABLE IF NOT EXISTS memory_embedding_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active_fingerprint TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  model TEXT NOT NULL,
  dim INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`

function createMemoryFts(db: DatabaseSync): void {
  if (!probeFts5(db)) return
  db.exec(
    'CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(seq UNINDEXED, text)'
  )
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
  },
  {
    version: 3,
    name: 'domain-repositories',
    up(db) {
      db.exec(DOMAIN_SCHEMA)
    }
  },
  {
    version: 4,
    name: 'memory',
    up(db) {
      db.exec(MEMORY_SCHEMA)
      createMemoryFts(db)
    }
  },
  {
    version: 5,
    name: 'memory-candidate-index',
    up(db) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS memory_records_status_updated
          ON memory_records(status, updated_at DESC, seq DESC)
      `)
    }
  }
]
