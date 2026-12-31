import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_GLOBAL_SCOPE_ID, type MemoryContext, type MemoryScope } from '../../shared/memory'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import { SqliteMemoryStore } from '../storage/sqlite/memory'
import { MemoryError, MemoryService } from './service'

const NOW = 1_800_000_000_000
const DAY = 24 * 60 * 60 * 1000
const databases: AppDatabase[] = []
const dirs: string[] = []

function tempDir(label = 'memory-'): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), label)))
  dirs.push(dir)
  return dir
}

function setup(options: { file?: string; dropFts?: boolean; now?: () => number } = {}): {
  db: AppDatabase
  store: SqliteMemoryStore
  service: MemoryService
  logs: string[]
} {
  const db = openAppDatabase(options.file ?? ':memory:')
  databases.push(db)
  if (options.dropFts) db.db.exec('DROP TABLE memory_fts')
  const store = new SqliteMemoryStore(db.db)
  const logs: string[] = []
  const service = new MemoryService({
    store,
    now: options.now ?? (() => NOW),
    log: (message) => logs.push(message)
  })
  return { db, store, service, logs }
}

function userContext(extra: Partial<MemoryContext> = {}): MemoryContext {
  return { principal: { kind: 'user', id: 'local' }, origin: 'ui', ...extra }
}

function agentContext(extra: Partial<MemoryContext> = {}): MemoryContext {
  return {
    principal: { kind: 'agent', id: 'bot-1' },
    sessionId: 's1',
    agentId: 'bot-1',
    projectId: 'p1',
    origin: 'chat',
    ...extra
  }
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('MemoryService backend selection', () => {
  it('detects FTS5 and logs the chosen lexical backend', () => {
    const { service, logs } = setup()
    expect(service.lexicalBackend).toBe('fts5')
    expect(logs).toContain('[memory] recall backend: fts5')
  })

  it('falls back to LIKE when the FTS table is unavailable', () => {
    const { service, logs } = setup({ dropFts: true })
    expect(service.lexicalBackend).toBe('like')
    expect(logs).toContain('[memory] recall backend: like')
  })
})

describe('MemoryService remember', () => {
  it('derives scope id, author, hash and timestamps from the context', async () => {
    const { service, db } = setup()
    const record = await service.remember(
      {
        scope: 'project',
        kind: 'decision',
        text: 'Use SQLite JSONB for document columns',
        source: { kind: 'session', id: 's1' },
        metadata: { importance: 'high' }
      },
      agentContext()
    )
    expect(record.seq).toBeGreaterThan(0)
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(record).toMatchObject({
      scope: 'project',
      scopeId: 'p1',
      kind: 'decision',
      text: 'Use SQLite JSONB for document columns',
      author: { kind: 'agent', id: 'bot-1' },
      status: 'active',
      source: { kind: 'session', id: 's1' },
      metadata: { importance: 'high' },
      createdAt: NOW,
      updatedAt: NOW
    })
    expect(record.contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(await service.list('project', 'p1')).toEqual([record])
    const kinds = db.db
      .prepare(
        'SELECT typeof(source_json) AS source, typeof(metadata_json) AS metadata FROM memory_records'
      )
      .get() as { source: string; metadata: string }
    expect(kinds).toEqual({ source: 'blob', metadata: 'blob' })
  })

  it('stores confidence, expiry and proposed status', async () => {
    const { service } = setup()
    const record = await service.remember(
      {
        scope: 'session',
        kind: 'note',
        text: 'Maybe the deploy uses blue-green',
        status: 'proposed',
        confidence: 0.4,
        expiresAt: NOW + DAY
      },
      agentContext()
    )
    expect(record).toMatchObject({ status: 'proposed', confidence: 0.4, expiresAt: NOW + DAY })
    expect(await service.recall({ query: 'blue-green', context: agentContext() })).toEqual([])
    const hits = await service.recall({
      query: 'blue-green',
      context: agentContext(),
      includeProposed: true
    })
    expect(hits.map((hit) => hit.record.id)).toEqual([record.id])
  })

  it('refuses unavailable scopes, invalid records and agent global writes', async () => {
    const { service } = setup()
    const bare: MemoryContext = { principal: { kind: 'agent', id: 'bot-1' }, origin: 'chat' }
    for (const scope of ['session', 'room', 'agent', 'project'] as MemoryScope[]) {
      await expect(service.remember({ scope, kind: 'note', text: 'x' }, bare)).rejects.toThrow(
        /not available in this context/
      )
    }
    await expect(
      service.remember({ scope: 'global', kind: 'fact', text: 'x' }, agentContext())
    ).rejects.toThrow(/Only the local user/)
    await expect(
      service.remember({ scope: 'global', kind: 'fact', text: 'x' }, userContext())
    ).resolves.toMatchObject({ scope: 'global', scopeId: DEFAULT_GLOBAL_SCOPE_ID })
    await expect(
      service.remember(
        { scope: 'global', kind: 'fact', text: 'x' },
        userContext({ globalScopeId: 'team-a' })
      )
    ).resolves.toMatchObject({ scope: 'global', scopeId: 'team-a' })
    await expect(
      service.remember({ scope: 'session', kind: 'note', text: '   ' }, agentContext())
    ).rejects.toThrow(MemoryError)
    await expect(
      service.remember(
        { scope: 'session', kind: 'note', text: 'ok', confidence: 2 },
        agentContext()
      )
    ).rejects.toThrow(MemoryError)
    await expect(
      service.remember(
        { scope: 'session', kind: 'note', text: 'ok' },
        { principal: { kind: 'user', id: '' } }
      )
    ).rejects.toThrow(/Invalid memory context/)
  })

  it('archives the superseded record within the same scope only', async () => {
    const { service } = setup()
    const first = await service.remember(
      { scope: 'project', kind: 'decision', text: 'Use the old deploy script' },
      agentContext()
    )
    const replacement = await service.remember(
      {
        scope: 'project',
        kind: 'decision',
        text: 'Use the new deploy script',
        supersedes: first.id
      },
      agentContext()
    )
    expect(replacement.supersedes).toBe(first.id)
    expect(await service.list('project', 'p1')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, status: 'archived' }),
        expect.objectContaining({ id: replacement.id, status: 'active' })
      ])
    )
    const hits = await service.recall({ query: 'deploy script', context: agentContext() })
    expect(hits.map((hit) => hit.record.id)).toEqual([replacement.id])
    await expect(
      service.remember(
        { scope: 'session', kind: 'note', text: 'other', supersedes: first.id },
        agentContext()
      )
    ).rejects.toThrow(/another scope/)
    await expect(
      service.remember(
        { scope: 'project', kind: 'note', text: 'other', supersedes: 'missing' },
        agentContext()
      )
    ).rejects.toThrow(/not found/)
  })
})

describe('MemoryService recall scopes', () => {
  async function seedFive(service: MemoryService): Promise<Record<MemoryScope, string>> {
    const ctx = userContext({
      sessionId: 's1',
      roomId: 'r1',
      agentId: 'bot-1',
      projectId: 'p1'
    })
    const ids = {} as Record<MemoryScope, string>
    for (const scope of ['session', 'room', 'agent', 'project', 'global'] as MemoryScope[]) {
      const record = await service.remember(
        { scope, kind: 'fact', text: `shared token from ${scope}` },
        ctx
      )
      ids[scope] = record.id
    }
    return ids
  }

  it('isolates all five scopes by the resolved context', async () => {
    const { service } = setup()
    const ids = await seedFive(service)

    const all = await service.recall({
      query: 'shared token',
      context: userContext({
        sessionId: 's1',
        roomId: 'r1',
        agentId: 'bot-1',
        projectId: 'p1'
      })
    })
    expect(all.map((hit) => hit.record.scope).sort()).toEqual([
      'agent',
      'global',
      'project',
      'room',
      'session'
    ])

    const chat = await service.recall({ query: 'shared token', context: agentContext() })
    expect(chat.map((hit) => hit.record.scope).sort()).toEqual([
      'agent',
      'global',
      'project',
      'session'
    ])
    expect(chat.map((hit) => hit.record.id)).not.toContain(ids.room)

    const roomOnly = await service.recall({
      query: 'shared token',
      context: { principal: { kind: 'agent', id: 'bot-2' }, roomId: 'r1', origin: 'room' }
    })
    expect(roomOnly.map((hit) => hit.record.scope).sort()).toEqual(['global', 'room'])

    const isolated = await service.recall({
      query: 'shared token',
      context: { principal: { kind: 'agent', id: 'bot-9' }, agentId: 'bot-9' }
    })
    expect(isolated.map((hit) => hit.record.scope)).toEqual(['global'])

    const otherGlobal = await service.recall({
      query: 'shared token',
      context: userContext({ globalScopeId: 'other-namespace' })
    })
    expect(otherGlobal).toEqual([])
  })

  it('narrows to requested scopes and refuses scopes outside the context', async () => {
    const { service } = setup()
    const ids = await seedFive(service)
    const narrowed = await service.recall({
      query: 'shared token',
      context: agentContext(),
      scopes: ['project']
    })
    expect(narrowed.map((hit) => hit.record.id)).toEqual([ids.project])
    await expect(
      service.recall({ query: 'shared token', context: agentContext(), scopes: ['room'] })
    ).rejects.toThrow(/not available in this context/)
  })

  it('clamps invalid limits through validation and orders ties deterministically', async () => {
    const { service } = setup()
    await expect(service.recall({ query: 'x', context: agentContext(), limit: 0 })).rejects.toThrow(
      MemoryError
    )
    await expect(
      service.recall({ query: 'x', context: agentContext(), limit: 51 })
    ).rejects.toThrow(MemoryError)
    let time = NOW
    const { service: ordered } = setup({ now: () => time })
    const older = await ordered.remember(
      { scope: 'session', kind: 'note', text: 'tie term' },
      agentContext()
    )
    time += 1
    const newer = await ordered.remember(
      { scope: 'session', kind: 'note', text: 'tie term' },
      agentContext()
    )
    const hits = await ordered.recall({
      query: 'tie term',
      context: agentContext(),
      limit: 1
    })
    expect(hits).toHaveLength(1)
    expect(hits[0].record.id).toBe(newer.id)
    const both = await ordered.recall({ query: 'tie term', context: agentContext() })
    expect(both.map((hit) => hit.record.id)).toEqual([newer.id, older.id])
  })

  it('excludes archived and expired records from recall', async () => {
    let time = NOW
    const { service } = setup({ now: () => time })
    const active = await service.remember(
      { scope: 'session', kind: 'note', text: 'visible note' },
      agentContext()
    )
    const expiring = await service.remember(
      { scope: 'session', kind: 'note', text: 'visible note', expiresAt: NOW + 10 },
      agentContext()
    )
    await service.remember(
      { scope: 'session', kind: 'note', text: 'visible note', status: 'proposed' },
      agentContext()
    )
    expect(
      (await service.recall({ query: 'visible note', context: agentContext() }))
        .map((hit) => hit.record.id)
        .sort()
    ).toEqual([active.id, expiring.id].sort())
    time = NOW + 11
    expect(
      (await service.recall({ query: 'visible note', context: agentContext() })).map(
        (hit) => hit.record.id
      )
    ).toEqual([active.id])
  })

  it('runs the LIKE fallback with the same scope, limit and shape contract', async () => {
    const { service } = setup({ dropFts: true })
    expect(service.lexicalBackend).toBe('like')
    const m = await service.remember(
      { scope: 'session', kind: 'fact', text: 'Deploy via Blue-Green 100% safe' },
      agentContext()
    )
    const other = await service.remember(
      { scope: 'room', kind: 'fact', text: 'deploy via blue-green in room' },
      agentContext({ roomId: 'r1' })
    )
    const archived = await service.remember(
      { scope: 'session', kind: 'fact', text: 'unrelated note' },
      agentContext()
    )
    await service.archive(archived.id, userContext({ sessionId: 's1' }))
    const hits = await service.recall({ query: 'blue-green', context: agentContext() })
    expect(hits.map((hit) => hit.record.id)).toEqual([m.id])
    expect(hits[0].record).toMatchObject({ id: m.id, scope: 'session', scopeId: 's1' })
    expect(
      (
        await service.recall({
          query: 'deploy',
          context: agentContext({ roomId: 'r1' }),
          scopes: ['session', 'room']
        })
      ).map((hit) => hit.record.id)
    ).toEqual([other.id, m.id])
    expect(await service.recall({ query: '100%', context: agentContext() })).toHaveLength(1)
    await expect(service.recall({ query: '   ', context: agentContext() })).rejects.toThrow(
      MemoryError
    )
  })
})

describe('MemoryService lifecycle', () => {
  it('lists, promotes and archives with user-only status changes', async () => {
    const { service } = setup()
    const record = await service.remember(
      { scope: 'room', kind: 'decision', text: 'Keep the room memory' },
      agentContext({ roomId: 'r1' })
    )
    await expect(service.archive(record.id, agentContext())).rejects.toThrow(/Only the user/)
    const ctx = userContext({ roomId: 'r1' })
    const archived = await service.archive(record.id, ctx)
    expect(archived.status).toBe('archived')
    expect(
      await service.recall({ query: 'room memory', context: agentContext({ roomId: 'r1' }) })
    ).toEqual([])
    const promoted = await service.promote(record.id, userContext())
    expect(promoted.status).toBe('active')
    expect(
      await service.recall({ query: 'room memory', context: agentContext({ roomId: 'r1' }) })
    ).toHaveLength(1)
    await expect(service.promote(record.id, agentContext())).rejects.toThrow(/Only the user/)
    await expect(service.promote('missing', ctx)).rejects.toThrow(/not found/)
  })

  it('keeps a superseded target active until a proposed replacement is promoted', async () => {
    const { service } = setup()
    const existing = await service.remember(
      { scope: 'session', kind: 'fact', text: 'legacy deployment procedure' },
      agentContext()
    )
    const candidate = await service.remember(
      {
        scope: 'session',
        kind: 'fact',
        text: 'modern release procedure',
        status: 'proposed',
        supersedes: existing.id
      },
      agentContext()
    )
    expect(
      (await service.recall({ query: 'legacy deployment', context: agentContext() })).map(
        (hit) => hit.record.id
      )
    ).toEqual([existing.id])
    expect(await service.recall({ query: 'modern release', context: agentContext() })).toEqual([])
    const archived = await service.list('session', 's1', { statuses: ['archived'] })
    expect(archived).toEqual([])

    const promoted = await service.promote(candidate.id, userContext())
    expect(promoted.status).toBe('active')
    expect(await service.recall({ query: 'legacy deployment', context: agentContext() })).toEqual(
      []
    )
    expect(
      (await service.recall({ query: 'modern release', context: agentContext() })).map(
        (hit) => hit.record.id
      )
    ).toEqual([candidate.id])
    const superseded = await service.list('session', 's1', { statuses: ['archived'] })
    expect(superseded.map((record) => record.id)).toEqual([existing.id])
  })

  it('forgets content and writes a content-free tombstone', async () => {
    const { service, db } = setup()
    const record = await service.remember(
      { scope: 'session', kind: 'note', text: 'secret phrase to forget' },
      agentContext()
    )
    await expect(service.forget(record.id, agentContext())).rejects.toThrow(/Only the user/)
    expect(await service.forget(record.id, userContext())).toBe(true)
    expect(await service.forget(record.id, userContext())).toBe(false)
    expect(await service.recall({ query: 'secret phrase', context: agentContext() })).toEqual([])
    expect(db.db.prepare('SELECT COUNT(*) AS count FROM memory_records').get()).toEqual({
      count: 0
    })
    const ftsCount = db.db.prepare('SELECT COUNT(*) AS count FROM memory_fts').get() as {
      count: number
    }
    expect(ftsCount.count).toBe(0)
    const tombstone = db.db
      .prepare('SELECT * FROM memory_tombstones WHERE id = ?')
      .get(record.id) as Record<string, unknown>
    expect(tombstone).toEqual({
      id: record.id,
      scope: 'session',
      scope_id: 's1',
      deleted_at: NOW
    })
    expect(JSON.stringify(tombstone)).not.toContain('secret phrase')
  })

  it('prunes expired records through the tombstone path and prunes old tombstones', async () => {
    const { service, db } = setup()
    const expiring = await service.remember(
      { scope: 'session', kind: 'note', text: 'temporary fact', expiresAt: NOW - 1 },
      agentContext()
    )
    const kept = await service.remember(
      { scope: 'session', kind: 'note', text: 'permanent fact' },
      agentContext()
    )
    const old = await service.remember(
      { scope: 'session', kind: 'note', text: 'old deleted fact' },
      agentContext()
    )
    await service.forget(old.id, userContext())
    db.db
      .prepare('UPDATE memory_tombstones SET deleted_at = ? WHERE id = ?')
      .run(NOW - 181 * DAY, old.id)

    expect(await service.pruneExpired(NOW)).toEqual({ expired: 1, tombstones: 1 })
    expect(await service.pruneExpired(NOW)).toEqual({ expired: 0, tombstones: 0 })
    const ids = (
      db.db.prepare('SELECT id FROM memory_records ORDER BY id').all() as unknown as Array<{
        id: string
      }>
    ).map((row) => row.id)
    expect(ids).toEqual([kept.id])
    const tombstones = db.db
      .prepare('SELECT id, scope, scope_id, deleted_at FROM memory_tombstones ORDER BY id')
      .all() as unknown as Array<{ id: string }>
    expect(tombstones.map((row) => row.id)).toContain(expiring.id)
    expect(tombstones.map((row) => row.id)).not.toContain(old.id)
  })
})

describe('MemoryService with a file database', () => {
  it('keeps FTS links, seq and vectors stable across VACUUM', async () => {
    const file = join(tempDir('memory-file-'), 'app.db')
    const { service, db } = setup({ file })
    const first = await service.remember(
      { scope: 'session', kind: 'fact', text: 'vacuum alpha fact' },
      agentContext()
    )
    const second = await service.remember(
      { scope: 'session', kind: 'fact', text: 'vacuum beta fact' },
      agentContext()
    )
    expect(first.seq).toBeLessThan(second.seq)
    db.db.exec('VACUUM')
    const hits = await service.recall({ query: 'vacuum', context: agentContext() })
    expect(hits.map((hit) => hit.record.id).sort()).toEqual([first.id, second.id].sort())
    expect(hits.every((hit) => hit.record.seq > 0)).toBe(true)
    const ftsLink = db.db
      .prepare('SELECT rowid, seq FROM memory_fts ORDER BY rowid')
      .all() as unknown as Array<{ rowid: number; seq: number }>
    expect(ftsLink).toEqual([
      { rowid: first.seq, seq: first.seq },
      { rowid: second.seq, seq: second.seq }
    ])
    expect((await service.list('session', 's1')).map((record) => record.seq).sort()).toEqual(
      [first.seq, second.seq].sort()
    )
  })

  it('reopens an existing file with migrations recorded once', () => {
    const file = join(tempDir('memory-reopen-'), 'app.db')
    const first = setup({ file })
    expect(first.db.applied).toEqual([1, 2, 3, 4, 5])
    first.db.close()
    const second = setup({ file })
    expect(second.db.applied).toEqual([1, 2, 3, 4, 5])
    expect(second.service.lexicalBackend).toBe('fts5')
  })
})
