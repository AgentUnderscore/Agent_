import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { openAppDatabase, AppDatabaseError } from './database'
import { probeFts5, probeJsonb, probeSqliteFeatures } from './sqlite-features'
import { openHarnessDatabase } from '../harness/database'

const dirs: string[] = []

function tempDb(name = 'app.db'): string {
  const dir = mkdtempSync(join(tmpdir(), 'app-storage-'))
  dirs.push(dir)
  return join(dir, name)
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tableNames(db: DatabaseSync): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all() as unknown as Array<{ name: string }>
  return rows.map((row) => row.name)
}

describe('openAppDatabase', () => {
  it('creates the harness schema, migration marker and pragmas on a fresh file', () => {
    const file = tempDb()
    const database = openAppDatabase(file, { now: () => 1234 })
    const tables = tableNames(database.db)

    expect(tables).toEqual(
      expect.arrayContaining([
        'schema_migrations',
        'legacy_imports',
        'harness_sessions',
        'harness_events',
        'harness_tasks',
        'harness_inbox',
        'harness_rooms',
        'harness_room_events',
        'a2a_tasks',
        'secrets',
        'bots',
        'roles',
        'teams',
        'projects',
        'chats',
        'session_forks',
        'a2ui_surfaces',
        'a2ui_actions',
        'memory_records',
        'memory_tombstones',
        'memory_embeddings',
        'memory_embedding_jobs',
        'memory_embedding_meta',
        'memory_fts'
      ])
    )
    expect(database.applied).toEqual([1, 2, 3, 4, 5])
    expect(
      database.db
        .prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version')
        .all() as unknown as unknown[]
    ).toEqual([
      { version: 1, name: 'harness-baseline', applied_at: 1234 },
      { version: 2, name: 'a2a-tasks-and-secrets', applied_at: 1234 },
      { version: 3, name: 'domain-repositories', applied_at: 1234 },
      { version: 4, name: 'memory', applied_at: 1234 },
      { version: 5, name: 'memory-candidate-index', applied_at: 1234 }
    ])
    expect((database.db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys).toBe(1)
    expect(
      (database.db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode
    ).toBe('wal')
    database.close()
    database.close()
  })

  it('keeps data and does not reapply migrations across reopen', () => {
    const file = tempDb()
    const first = openAppDatabase(file)
    first.db
      .prepare(
        `INSERT INTO harness_rooms (id, name, created_at, updated_at, room_json)
         VALUES ('r1', 'Room', 1, 1, '{}')`
      )
      .run()
    first.close()

    const reopened = openAppDatabase(file)
    expect(reopened.applied).toEqual([1, 2, 3, 4, 5])
    expect(
      reopened.db.prepare("SELECT name FROM harness_rooms WHERE id = 'r1'").get()
    ).toEqual({ name: 'Room' })
    expect(
      reopened.db.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get()
    ).toEqual({ count: 5 })
    reopened.close()
  })

  it('adopts an older harness database and adds missing columns without losing rows', () => {
    const file = tempDb()
    const old = new DatabaseSync(file)
    old.exec(`
      CREATE TABLE harness_sessions (
        id TEXT PRIMARY KEY,
        adapter_id TEXT NOT NULL,
        state TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE harness_inbox (
        id TEXT PRIMARY KEY,
        recipient TEXT NOT NULL,
        sender TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        message_json TEXT NOT NULL
      );
      INSERT INTO harness_sessions (id, adapter_id, state, created_at, updated_at)
        VALUES ('s1', 'fake', 'active', 10, 11);
      INSERT INTO harness_inbox (id, recipient, sender, kind, created_at, message_json)
        VALUES ('i1', 'agent', 'user', 'message', 12, '{}');
    `)
    old.close()

    const database = openAppDatabase(file)
    const sessionColumns = (
      database.db.prepare('PRAGMA table_info(harness_sessions)').all() as unknown as Array<{
        name: string
      }>
    ).map((row) => row.name)
    const inboxColumns = (
      database.db.prepare('PRAGMA table_info(harness_inbox)').all() as unknown as Array<{
        name: string
      }>
    ).map((row) => row.name)
    expect(sessionColumns).toEqual(expect.arrayContaining(['native_ref', 'workspace', 'metadata']))
    expect(inboxColumns).toEqual(expect.arrayContaining(['task_id', 'read_at']))
    expect(
      database.db.prepare("SELECT id, metadata FROM harness_sessions WHERE id = 's1'").get()
    ).toEqual({ id: 's1', metadata: null })
    expect(
      database.db.prepare("SELECT id, task_id FROM harness_inbox WHERE id = 'i1'").get()
    ).toEqual({ id: 'i1', task_id: null })
    expect(database.applied).toEqual([1, 2, 3, 4, 5])
    database.close()
  })

  it('adopts an older harness_events table before creating its index', () => {
    const file = tempDb()
    const old = new DatabaseSync(file)
    old.exec(`
      CREATE TABLE harness_events (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        at INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      INSERT INTO harness_events (type, at, payload) VALUES ('old', 7, '{}');
    `)
    old.close()

    const database = openAppDatabase(file)
    expect(
      database.db.prepare('SELECT seq, session_id, type FROM harness_events WHERE seq = 1').get()
    ).toEqual({ seq: 1, session_id: '', type: 'old' })
    const indexes = (
      database.db.prepare("PRAGMA index_list('harness_events')").all() as unknown as Array<{
        name: string
      }>
    ).map((row) => row.name)
    expect(indexes).toContain('harness_events_by_session')
    database.close()
  })

  it('creates the A2A task and secrets tables with the A2A context index', () => {
    const database = openAppDatabase(tempDb())
    const indexes = (
      database.db.prepare("PRAGMA index_list('a2a_tasks')").all() as unknown as Array<{
        name: string
      }>
    ).map((row) => row.name)
    expect(indexes).toContain('a2a_tasks_by_exposure_context')
    database.close()
  })

  it('creates domain tables with JSONB BLOB columns and query indexes', () => {
    const database = openAppDatabase(tempDb())
    const botColumns = (
      database.db.prepare('PRAGMA table_info(bots)').all() as unknown as Array<{
        name: string
        type: string
      }>
    )
    expect(botColumns.find((column) => column.name === 'profile_json')?.type).toBe('BLOB')
    const chatIndexes = (
      database.db.prepare("PRAGMA index_list('chats')").all() as unknown as Array<{
        name: string
      }>
    ).map((row) => row.name)
    expect(chatIndexes).toEqual(
      expect.arrayContaining(['chats_by_session', 'chats_by_project', 'chats_by_bot'])
    )
    database.close()
  })

  it('rolls back a failing migration and closes the failed connection', () => {
    const file = tempDb()
    expect(() =>
      openAppDatabase(file, {
        migrations: [
          {
            version: 1,
            name: 'first',
            up(db) {
              db.exec('CREATE TABLE first_table (id TEXT PRIMARY KEY)')
            }
          },
          {
            version: 2,
            name: 'broken',
            up(db) {
              db.exec('CREATE TABLE half_done (id TEXT PRIMARY KEY)')
              throw new Error('boom')
            }
          }
        ]
      })
    ).toThrow(AppDatabaseError)

    const check = new DatabaseSync(file)
    expect(tableNames(check)).toContain('first_table')
    expect(tableNames(check)).not.toContain('half_done')
    expect(
      check.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as unknown as unknown[]
    ).toEqual([{ version: 1 }])
    check.close()
  })

  it('applies each pending migration once in version order', () => {
    const file = tempDb()
    const versions: number[] = []
    const migrations = [
      {
        version: 2,
        name: 'second',
        up(db: DatabaseSync) {
          versions.push(2)
          db.exec('CREATE TABLE second_table (id TEXT PRIMARY KEY)')
        }
      },
      {
        version: 1,
        name: 'first',
        up(db: DatabaseSync) {
          versions.push(1)
          db.exec('CREATE TABLE first_table (id TEXT PRIMARY KEY)')
        }
      }
    ]
    const first = openAppDatabase(file, { migrations })
    expect(versions).toEqual([1, 2])
    expect(first.applied).toEqual([1, 2])
    first.close()

    const reopened = openAppDatabase(file, { migrations })
    expect(versions).toEqual([1, 2])
    expect(reopened.applied).toEqual([1, 2])
    reopened.close()
  })

  it('opens the harness database through the shared app migrations', () => {
    const db = openHarnessDatabase(':memory:')
    expect(tableNames(db)).toEqual(
      expect.arrayContaining(['harness_rooms', 'harness_sessions', 'schema_migrations'])
    )
    db.close()
  })
})

describe('sqlite feature probes', () => {
  it('reports FTS5 and JSONB support on the running SQLite build', () => {
    const db = openHarnessDatabase(':memory:')
    expect(probeFts5(db)).toBe(true)
    expect(probeJsonb(db)).toBe(true)
    expect(probeSqliteFeatures(db)).toEqual({ fts5: true, jsonb: true })
    db.exec('CREATE VIRTUAL TABLE probe_docs USING fts5(body)')
    db.prepare('INSERT INTO probe_docs (body) VALUES (?)').run('memory recall')
    expect(db.prepare('SELECT body FROM probe_docs WHERE probe_docs MATCH ?').all('recall')).toEqual(
      [{ body: 'memory recall' }]
    )
    expect(db.prepare("SELECT json(jsonb('{\"ok\":true}')) AS doc").get()).toEqual({
      doc: '{"ok":true}'
    })
    db.close()
  })
})
