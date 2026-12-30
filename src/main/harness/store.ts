import type { DatabaseSync } from 'node:sqlite'
import type { Message, Task, WorkspaceRef } from '../../shared/harness/domain'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  HarnessSessionRecord,
  HarnessSessionState,
  InboxKind,
  InboxMessage,
  TaskFilter
} from './orchestrator-types'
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
`

interface SessionRow {
  id: string
  adapter_id: string
  native_ref: string | null
  workspace: string | null
  state: HarnessSessionState
  created_at: number
  updated_at: number
  metadata: string | null
}

interface EventRow {
  payload: string
}

interface TaskRow {
  task_json: string
}

interface InboxRow {
  id: string
  recipient: string
  sender: string
  task_id: string | null
  kind: InboxKind
  created_at: number
  read_at: number | null
  message_json: string
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (value === null) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function toSession(row: SessionRow): HarnessSessionRecord {
  const record: HarnessSessionRecord = {
    id: row.id,
    adapterId: row.adapter_id,
    nativeRef: row.native_ref,
    workspace: parseJson<WorkspaceRef | null>(row.workspace, null),
    state: row.state,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
  const metadata = parseJson<Record<string, unknown> | null>(row.metadata, null)
  if (metadata) record.metadata = metadata
  return record
}

function toInboxMessage(row: InboxRow): InboxMessage {
  return {
    id: row.id,
    recipient: row.recipient,
    sender: row.sender,
    taskId: row.task_id,
    kind: row.kind,
    message: parseJson<Message>(row.message_json, {
      id: row.id,
      contextId: '',
      taskId: row.task_id,
      from: row.sender,
      to: row.recipient,
      parts: [],
      createdAt: row.created_at
    }),
    createdAt: row.created_at,
    readAt: row.read_at
  }
}

/**
 * When to use: a participant inbox needs to persist messages beside the
 * orchestrator's session/event/task log. Access it through `HarnessStore.inbox`.
 */
export class HarnessInbox {
  constructor(private readonly db: DatabaseSync) {}

  /** Store one inbox message; the caller owns its id and timestamp. */
  deliver(entry: InboxMessage): void {
    this.db
      .prepare(
        `INSERT INTO harness_inbox
          (id, recipient, sender, task_id, kind, created_at, read_at, message_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.recipient,
        entry.sender,
        entry.taskId,
        entry.kind,
        entry.createdAt,
        entry.readAt,
        JSON.stringify(entry.message)
      )
  }

  /** List a recipient's inbox oldest first, optionally only unread messages. */
  list(recipient: string, options: { unreadOnly?: boolean } = {}): InboxMessage[] {
    const filter = options.unreadOnly ? ' AND read_at IS NULL' : ''
    const rows = this.db
      .prepare(
        `SELECT * FROM harness_inbox
         WHERE recipient = ?${filter}
         ORDER BY created_at ASC, id ASC`
      )
      .all(recipient) as unknown as InboxRow[]
    return rows.map(toInboxMessage)
  }

  /** Mark every unread message for one recipient as read; returns the count. */
  markRead(recipient: string, readAt: number): number {
    const result = this.db
      .prepare(
        `UPDATE harness_inbox SET read_at = ?
         WHERE recipient = ? AND read_at IS NULL`
      )
      .run(readAt, recipient)
    return Number(result.changes)
  }
}

/**
 * When to use: the experimental harness foundation needs one userData SQLite
 * file for runtime session bindings, normalized events, delegated tasks and
 * participant inboxes. Never point this at the legacy chats database.
 */
export class HarnessStore {
  private readonly db: DatabaseSync
  readonly inbox: HarnessInbox

  constructor(file: string) {
    this.db = openDatabase(file, SCHEMA)
    this.inbox = new HarnessInbox(this.db)
  }

  /** Close the underlying SQLite connection. */
  close(): void {
    this.db.close()
  }

  /** Insert or replace one runtime session binding. */
  saveSession(record: HarnessSessionRecord): void {
    this.db
      .prepare(
        `INSERT INTO harness_sessions
          (id, adapter_id, native_ref, workspace, state, created_at, updated_at, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           adapter_id = excluded.adapter_id,
           native_ref = excluded.native_ref,
           workspace = excluded.workspace,
           state = excluded.state,
           updated_at = excluded.updated_at,
           metadata = excluded.metadata`
      )
      .run(
        record.id,
        record.adapterId,
        record.nativeRef,
        record.workspace ? JSON.stringify(record.workspace) : null,
        record.state,
        record.createdAt,
        record.updatedAt,
        record.metadata ? JSON.stringify(record.metadata) : null
      )
  }

  /** Read one session binding by id, or null when it was never stored. */
  getSession(id: string): HarnessSessionRecord | null {
    const row = this.db
      .prepare('SELECT * FROM harness_sessions WHERE id = ?')
      .get(id) as unknown as SessionRow | undefined
    return row ? toSession(row) : null
  }

  /** List every stored session binding, oldest first. */
  listSessions(): HarnessSessionRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM harness_sessions ORDER BY created_at ASC, id ASC')
      .all() as unknown as SessionRow[]
    return rows.map(toSession)
  }

  /** Append one normalized event and return its monotonic sequence number. */
  appendEvent(event: RuntimeEvent): number {
    const result = this.db
      .prepare(
        `INSERT INTO harness_events (session_id, turn_id, type, at, payload)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(event.sessionId, event.turnId ?? null, event.type, event.at, JSON.stringify(event))
    return Number(result.lastInsertRowid)
  }

  /** Read a session's events in sequence order, optionally after one sequence. */
  listEvents(sessionId: string, afterSeq = 0): RuntimeEvent[] {
    const rows = this.db
      .prepare(
        `SELECT payload FROM harness_events
         WHERE session_id = ? AND seq > ?
         ORDER BY seq ASC`
      )
      .all(sessionId, afterSeq) as unknown as EventRow[]
    return rows.map((row) => JSON.parse(row.payload) as RuntimeEvent)
  }

  /** Insert or replace one delegated task. */
  saveTask(task: Task): void {
    this.db
      .prepare(
        `INSERT INTO harness_tasks
          (id, context_id, parent_task_id, from_agent, to_agent, state,
           created_at, updated_at, task_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           context_id = excluded.context_id,
           parent_task_id = excluded.parent_task_id,
           from_agent = excluded.from_agent,
           to_agent = excluded.to_agent,
           state = excluded.state,
           updated_at = excluded.updated_at,
           task_json = excluded.task_json`
      )
      .run(
        task.id,
        task.contextId,
        task.parentTaskId,
        task.from,
        task.to,
        task.status.state,
        task.createdAt,
        task.updatedAt,
        JSON.stringify(task)
      )
  }

  /** Read one delegated task by id, or null when it does not exist. */
  getTask(id: string): Task | null {
    const row = this.db
      .prepare('SELECT task_json FROM harness_tasks WHERE id = ?')
      .get(id) as unknown as TaskRow | undefined
    return row ? (JSON.parse(row.task_json) as Task) : null
  }

  /** List tasks oldest first, optionally scoped by context or parent task id. */
  listTasks(filter: TaskFilter = {}): Task[] {
    const clauses: string[] = []
    const params: string[] = []
    if (filter.contextId !== undefined) {
      clauses.push('context_id = ?')
      params.push(filter.contextId)
    }
    if (filter.parentTaskId !== undefined) {
      clauses.push('parent_task_id = ?')
      params.push(filter.parentTaskId)
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
    const rows = this.db
      .prepare(`SELECT task_json FROM harness_tasks ${where} ORDER BY created_at ASC, id ASC`)
      .all(...params) as unknown as TaskRow[]
    return rows.map((row) => JSON.parse(row.task_json) as Task)
  }
}
