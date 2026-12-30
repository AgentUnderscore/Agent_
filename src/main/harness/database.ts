import type { DatabaseSync } from 'node:sqlite'
import { openDatabase } from '../storage/sqlite'

const SCHEMA = `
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
CREATE INDEX IF NOT EXISTS harness_events_by_session
  ON harness_events(session_id, seq);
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
CREATE INDEX IF NOT EXISTS harness_tasks_by_context
  ON harness_tasks(context_id, created_at);
CREATE INDEX IF NOT EXISTS harness_tasks_by_parent
  ON harness_tasks(parent_task_id);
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
CREATE INDEX IF NOT EXISTS harness_inbox_by_recipient
  ON harness_inbox(recipient, created_at);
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
CREATE INDEX IF NOT EXISTS harness_room_events_by_room
  ON harness_room_events(room_id, seq);
`

/**
 * When to use: the experimental harness foundation needs one SQLite connection
 * shared by the session/event/task store and the room store.
 */
export function openHarnessDatabase(file: string): DatabaseSync {
  return openDatabase(file, SCHEMA)
}
