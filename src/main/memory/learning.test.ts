import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_GLOBAL_SCOPE_ID, type MemoryContext, type MemoryRecord } from '../../shared/memory'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import { createSqliteMemoryReviewStore } from '../storage/sqlite/memory-review'
import { SqliteMemoryStore } from '../storage/sqlite/memory'
import { MemoryLearningService } from './learning'
import { MemoryError, MemoryService } from './service'

const NOW = 1_800_000_000_000
const databases: AppDatabase[] = []

function setup(now: () => number = () => NOW): {
  db: AppDatabase
  store: SqliteMemoryStore
  memory: MemoryService
  learning: MemoryLearningService
} {
  const db = openAppDatabase(':memory:')
  databases.push(db)
  const store = new SqliteMemoryStore(db.db)
  const review = createSqliteMemoryReviewStore(db.db)
  const memory = new MemoryService({ store, now, log: () => {} })
  const learning = new MemoryLearningService({ store, review, memory, now })
  return { db, store, memory, learning }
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
})

describe('MemoryLearningService propose', () => {
  it('writes a proposed candidate with default confidence and source, hidden from recall', async () => {
    const { learning, memory } = setup()
    const candidate = await learning.propose(
      { scope: 'session', kind: 'lesson', text: 'Prefer the new deploy script' },
      agentContext()
    )
    expect(candidate).toMatchObject({
      scope: 'session',
      scopeId: 's1',
      kind: 'lesson',
      status: 'proposed',
      confidence: 0.5,
      author: { kind: 'agent', id: 'bot-1' }
    })
    expect(await memory.recall({ query: 'deploy script', context: agentContext() })).toEqual([])

    const promoted = await memory.promote(candidate.id, userContext())
    expect(promoted.status).toBe('active')
    expect(
      (await memory.recall({ query: 'deploy script', context: agentContext() })).map(
        (hit) => hit.record.id
      )
    ).toEqual([candidate.id])
  })

  it('keeps an explicit confidence and source citation', async () => {
    const { learning } = setup()
    const candidate = await learning.propose(
      {
        scope: 'project',
        kind: 'decision',
        text: 'Use JSONB document columns',
        confidence: 0.8,
        source: { kind: 'file', path: 'docs/architecture.md' }
      },
      agentContext()
    )
    expect(candidate).toMatchObject({
      status: 'proposed',
      confidence: 0.8,
      source: { kind: 'file', path: 'docs/architecture.md' }
    })
  })

  it('still refuses global agent writes and unavailable scopes', async () => {
    const { learning, memory } = setup()
    await expect(
      learning.propose({ scope: 'global', kind: 'fact', text: 'global candidate' }, agentContext())
    ).rejects.toThrow(/Only the local user/)
    await expect(
      learning.propose(
        { scope: 'project', kind: 'fact', text: 'project candidate' },
        agentContext({ projectId: undefined })
      )
    ).rejects.toThrow(/not available in this context/)
    expect(await memory.list('global', DEFAULT_GLOBAL_SCOPE_ID)).toEqual([])
  })

  it('does not archive a superseded target until the candidate is promoted', async () => {
    const { learning, memory } = setup()
    const existing = await memory.remember(
      { scope: 'session', kind: 'fact', text: 'old preference' },
      agentContext()
    )
    const candidate = await learning.propose(
      { scope: 'session', kind: 'fact', text: 'new preference', supersedes: existing.id },
      agentContext()
    )
    expect((await memory.list('session', 's1', { statuses: ['active'] })).map((r) => r.id)).toEqual(
      [existing.id]
    )
    await memory.promote(candidate.id, userContext())
    expect(
      (await memory.list('session', 's1', { statuses: ['archived'] })).map((r) => r.id)
    ).toEqual([existing.id])
  })
})

describe('MemoryLearningService listCandidates', () => {
  it('lists only pending non-expired candidates across scopes for the user', async () => {
    let time = NOW
    const { learning, memory } = setup(() => time)
    const sessionCandidate = await learning.propose(
      { scope: 'session', kind: 'note', text: 'session candidate' },
      agentContext()
    )
    time += 1
    const roomCandidate = await learning.propose(
      { scope: 'room', kind: 'note', text: 'room candidate' },
      agentContext({ roomId: 'r1' })
    )
    time += 1
    const expiring = await learning.propose(
      { scope: 'session', kind: 'note', text: 'expiring candidate', expiresAt: NOW + 10 },
      agentContext()
    )
    time += 1
    await memory.remember({ scope: 'session', kind: 'note', text: 'active record' }, agentContext())
    const archived = await learning.propose(
      { scope: 'session', kind: 'note', text: 'archived candidate' },
      agentContext()
    )
    await memory.archive(archived.id, userContext())

    const listed = await learning.listCandidates(userContext())
    expect(listed.map((record) => record.id)).toEqual([
      expiring.id,
      roomCandidate.id,
      sessionCandidate.id
    ])
    expect(await learning.listCandidates(userContext(), { limit: 1 })).toEqual([expiring])
    time = NOW + 11
    expect((await learning.listCandidates(userContext())).map((record) => record.id)).toEqual([
      roomCandidate.id,
      sessionCandidate.id
    ])
  })

  it('is user/system only and validates context and limit', async () => {
    const { learning } = setup()
    await expect(learning.listCandidates(agentContext())).rejects.toThrow(/Only the user/)
    await expect(
      learning.listCandidates({ principal: { kind: 'system', id: 'system' }, origin: 'ui' })
    ).resolves.toEqual([])
    await expect(learning.listCandidates(userContext(), { limit: 0 })).rejects.toThrow(MemoryError)
    await expect(learning.listCandidates(userContext(), { limit: 201 })).rejects.toThrow(
      /Invalid memory candidate list/
    )
    await expect(learning.listCandidates({ principal: { kind: 'user', id: '' } })).rejects.toThrow(
      /Invalid memory context/
    )
  })
})

describe('MemoryLearningService candidate review', () => {
  it('promotes only proposed records and archives superseded targets atomically', async () => {
    const { learning, memory } = setup()
    const older = await learning.propose(
      { scope: 'session', kind: 'fact', text: 'older candidate' },
      agentContext()
    )
    const newer = await learning.propose(
      { scope: 'session', kind: 'fact', text: 'newer candidate', supersedes: older.id },
      agentContext()
    )
    const promoted = await learning.promoteCandidate(newer.id, userContext())
    expect(promoted.status).toBe('active')
    expect(
      (await memory.list('session', 's1', { statuses: ['archived'] })).map((r) => r.id)
    ).toEqual([older.id])
    await expect(learning.promoteCandidate(older.id, userContext())).rejects.toThrow(
      /no longer awaiting review/
    )
    await expect(learning.archiveCandidate(newer.id, userContext())).rejects.toThrow(
      /no longer awaiting review/
    )
    expect(
      (await memory.list('session', 's1', { statuses: ['archived'] })).map((r) => r.id)
    ).toEqual([older.id])
    expect((await memory.list('session', 's1', { statuses: ['active'] })).map((r) => r.id)).toEqual(
      [newer.id]
    )
  })

  it('rejects an expired candidate without archiving its supersedes target', async () => {
    let time = NOW
    const { learning, memory } = setup(() => time)
    const existing = await memory.remember(
      { scope: 'session', kind: 'fact', text: 'current active fact' },
      agentContext()
    )
    const candidate = await learning.propose(
      {
        scope: 'session',
        kind: 'fact',
        text: 'expired replacement',
        supersedes: existing.id,
        expiresAt: NOW + 10
      },
      agentContext()
    )
    time = NOW + 11
    await expect(learning.promoteCandidate(candidate.id, userContext())).rejects.toThrow(
      /no longer awaiting review/
    )
    expect(
      (await memory.list('session', 's1', { statuses: ['active'] })).map((r) => r.id)
    ).toEqual([existing.id])
    expect(
      (await memory.list('session', 's1', { statuses: ['proposed'], includeExpired: true })).map(
        (r) => r.id
      )
    ).toEqual([candidate.id])
    expect(await memory.list('session', 's1', { statuses: ['archived'] })).toEqual([])
  })

  it('archives proposed candidates and refuses agent, invalid and missing reviews', async () => {
    const { learning, memory } = setup()
    const candidate = await learning.propose(
      { scope: 'session', kind: 'note', text: 'dismiss me' },
      agentContext()
    )
    await expect(learning.archiveCandidate(candidate.id, agentContext())).rejects.toThrow(
      /Only the user/
    )
    const archived = await learning.archiveCandidate(candidate.id, userContext())
    expect(archived.status).toBe('archived')
    expect((await memory.list('session', 's1', { statuses: ['archived'] })).map((r) => r.id)).toEqual(
      [candidate.id]
    )
    await expect(learning.archiveCandidate(candidate.id, userContext())).rejects.toThrow(
      /no longer awaiting review/
    )
    await expect(learning.promoteCandidate('missing', userContext())).rejects.toThrow(
      /no longer awaiting review/
    )
    await expect(learning.promoteCandidate('', userContext())).rejects.toThrow(
      /Invalid memory review/
    )
  })
})

describe('MemoryLearningService feedback', () => {
  async function activeRecord(
    learning: MemoryLearningService,
    context: MemoryContext = agentContext()
  ): Promise<MemoryRecord> {
    const candidate = await learning.propose(
      { scope: 'session', kind: 'note', text: 'helpful fact', metadata: { topic: 'deploy' } },
      context
    )
    return candidate
  }

  it('increments helpful and unhelpful counters while preserving metadata', async () => {
    let time = NOW
    const { learning, memory } = setup(() => time)
    const record = await activeRecord(learning)
    await memory.promote(record.id, userContext())
    time += 5
    const first = await learning.recordFeedback({ id: record.id, helpful: true }, agentContext())
    expect(first.metadata).toEqual({
      topic: 'deploy',
      feedback: { helpful: 1, unhelpful: 0, lastAt: NOW + 5 }
    })
    time += 5
    const second = await learning.recordFeedback({ id: record.id, helpful: false }, agentContext())
    expect(second.metadata).toEqual({
      topic: 'deploy',
      feedback: { helpful: 1, unhelpful: 1, lastAt: NOW + 10 }
    })
    expect(second.updatedAt).toBe(NOW + 10)
  })

  it('keeps both increments when feedback calls race on the same record', async () => {
    const { learning, memory } = setup()
    const record = await memory.remember(
      { scope: 'session', kind: 'note', text: 'concurrent feedback fact' },
      agentContext()
    )
    await Promise.all([
      learning.recordFeedback({ id: record.id, helpful: true }, agentContext()),
      learning.recordFeedback({ id: record.id, helpful: true }, agentContext())
    ])
    const stored = await memory.list('session', 's1')
    expect(stored[0]?.metadata).toEqual({
      feedback: { helpful: 2, unhelpful: 0, lastAt: NOW }
    })
  })

  it('rejects feedback on proposed, archived and expired records', async () => {
    const { learning, memory } = setup()
    const proposed = await learning.propose(
      { scope: 'session', kind: 'note', text: 'unpromoted fact' },
      agentContext()
    )
    await expect(
      learning.recordFeedback({ id: proposed.id, helpful: true }, agentContext())
    ).rejects.toThrow(/Only active memory records/)
    await learning.promoteCandidate(proposed.id, userContext())
    await memory.archive(proposed.id, userContext())
    await expect(
      learning.recordFeedback({ id: proposed.id, helpful: true }, agentContext())
    ).rejects.toThrow(/Only active memory records/)
    const expired = await memory.remember(
      { scope: 'session', kind: 'note', text: 'expired fact', expiresAt: NOW - 1 },
      agentContext()
    )
    await expect(
      learning.recordFeedback({ id: expired.id, helpful: true }, agentContext())
    ).rejects.toThrow(/Only active memory records/)
    const all = await memory.list('session', 's1', { includeExpired: true })
    expect(all.every((record) => record.metadata === undefined)).toBe(true)
  })

  it('rejects invalid input, missing records and records outside the caller scope', async () => {
    const { learning } = setup()
    const record = await activeRecord(learning)
    await expect(
      learning.recordFeedback({ id: 'missing', helpful: true }, agentContext())
    ).rejects.toThrow(/not found/)
    await expect(
      learning.recordFeedback(
        { id: record.id, helpful: true },
        agentContext({ sessionId: 'other' })
      )
    ).rejects.toThrow(/outside this context/)
    await expect(
      learning.recordFeedback({ id: '', helpful: true }, agentContext())
    ).rejects.toThrow(MemoryError)
    await expect(
      learning.recordFeedback(
        { id: record.id, helpful: 'yes' as unknown as boolean },
        agentContext()
      )
    ).rejects.toThrow(/Invalid memory feedback/)
  })
})
