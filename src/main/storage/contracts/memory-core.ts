import { expect } from 'vitest'
import type { MemoryRecord } from '../../../shared/memory'
import type { MemoryRecallFilter } from '../memory-store'
import type { StorageContractCase, StorageContractContext } from './context'
import { memoryRecord } from './memory-fixtures'

function recallFilter(overrides: Partial<MemoryRecallFilter> = {}): MemoryRecallFilter {
  return {
    scopes: [{ scope: 'session', scopeId: 'session-one' }],
    includeProposed: false,
    now: 10_000,
    ...overrides
  }
}

function recordIds(records: MemoryRecord[]): string[] {
  return records.map((item) => item.id)
}

async function searchIds(
  ctx: StorageContractContext,
  query: string,
  overrides: Partial<MemoryRecallFilter>,
  limit = 10
): Promise<string[]> {
  const hits = await ctx.memory.searchLexical(query, recallFilter(overrides), limit)
  return hits.map((hit) => hit.record.id).sort()
}

/**
 * When to use: SQLite and Postgres memory stores must agree on scoped record
 * lifecycle, tombstones, expiry and lexical recall filtering.
 */
export const MEMORY_CORE_CONTRACT_CASES: StorageContractCase[] = [
  {
    name: 'memory records insert, fetch and list with scoped status/expiry filters',
    async run(ctx) {
      const first = await ctx.memory.insert(
        memoryRecord('mem-one', {
          confidence: 0.75,
          source: { kind: 'file', path: 'notes.md' },
          metadata: { tag: 'alpha' }
        })
      )
      expect(first.seq).toBeGreaterThan(0)
      expect(await ctx.memory.getById('mem-one')).toEqual(first)
      await ctx.memory.insert(memoryRecord('mem-two', { updatedAt: 200, status: 'proposed' }))
      await ctx.memory.insert(memoryRecord('mem-three', { updatedAt: 300, expiresAt: 5000 }))
      await ctx.memory.insert(memoryRecord('mem-other', { scopeId: 'session-two' }))
      const atStart = await ctx.memory.list('session', 'session-one', { now: 1000 })
      expect(recordIds(atStart)).toEqual(['mem-three', 'mem-two', 'mem-one'])
      const atEnd = await ctx.memory.list('session', 'session-one', { now: 10_000 })
      expect(recordIds(atEnd)).toEqual(['mem-two', 'mem-one'])
      const proposed = await ctx.memory.list('session', 'session-one', {
        statuses: ['proposed'],
        now: 1000
      })
      expect(recordIds(proposed)).toEqual(['mem-two'])
      const bounded = await ctx.memory.list('session', 'session-one', {
        includeExpired: true,
        limit: 1
      })
      expect(recordIds(bounded)).toEqual(['mem-three'])
    }
  },
  {
    name: 'memory supersedes archives only for an active replacement',
    async run(ctx) {
      const target = await ctx.memory.insert(memoryRecord('target-one'))
      await ctx.memory.insert(
        memoryRecord('replacement-proposed', { status: 'proposed', supersedes: target.id })
      )
      expect((await ctx.memory.getById('target-one'))?.status).toBe('active')
      await ctx.memory.insert(
        memoryRecord('replacement-active', { supersedes: target.id, updatedAt: 150 })
      )
      expect((await ctx.memory.getById('target-one'))?.status).toBe('archived')
    }
  },
  {
    name: 'memory deletes write content-free tombstones and prune old ones',
    async run(ctx) {
      await ctx.memory.insert(memoryRecord('delete-one'))
      await ctx.memory.insert(memoryRecord('delete-two'))
      const removed = await ctx.memory.deleteById('delete-one', 500)
      expect(removed?.id).toBe('delete-one')
      expect(await ctx.memory.getById('delete-one')).toBeNull()
      expect(await ctx.memory.deleteById('missing', 500)).toBeNull()
      await ctx.memory.deleteById('delete-two', 2000)
      expect(await ctx.memory.pruneTombstones(1000)).toBe(1)
      expect(await ctx.memory.pruneTombstones(3000)).toBe(1)
      expect(await ctx.memory.pruneTombstones(3000)).toBe(0)
    }
  },
  {
    name: 'memory lexical search respects scopes, status, expiry and limits',
    async run(ctx) {
      await ctx.memory.insert(memoryRecord('alpha-one', { text: 'alpha beta gamma' }))
      await ctx.memory.insert(memoryRecord('alpha-two', { text: 'alpha only', updatedAt: 200 }))
      await ctx.memory.insert(
        memoryRecord('alpha-proposed', { text: 'alpha proposed', status: 'proposed' })
      )
      await ctx.memory.insert(
        memoryRecord('alpha-expired', { text: 'alpha expired', expiresAt: 5000 })
      )
      await ctx.memory.insert(
        memoryRecord('alpha-other-scope', { text: 'alpha elsewhere', scopeId: 'session-two' })
      )
      expect(await searchIds(ctx, 'alpha', {})).toEqual(['alpha-one', 'alpha-two'])
      expect(await searchIds(ctx, 'alpha', { includeProposed: true })).toEqual([
        'alpha-one',
        'alpha-proposed',
        'alpha-two'
      ])
      const limited = await ctx.memory.searchLexical('alpha', recallFilter(), 1)
      expect(limited).toHaveLength(1)
      expect(await searchIds(ctx, 'alpha', { now: 5000 })).toEqual(['alpha-one', 'alpha-two'])
      expect(await searchIds(ctx, '!!!', {})).toEqual([])
      expect(await searchIds(ctx, 'alpha', { scopes: [] })).toEqual([])
      expect(await searchIds(ctx, 'alpha', {}, 0)).toEqual([])
    }
  },
  {
    name: 'memory prunes expired records and reports the removed count',
    async run(ctx) {
      await ctx.memory.insert(memoryRecord('expired-one', { expiresAt: 1000 }))
      await ctx.memory.insert(memoryRecord('expired-two', { expiresAt: 1500 }))
      await ctx.memory.insert(memoryRecord('alive-one', { expiresAt: 5000 }))
      await ctx.memory.insert(memoryRecord('forever-one'))
      expect(await ctx.memory.pruneExpired(2000)).toBe(2)
      expect(await ctx.memory.getById('expired-one')).toBeNull()
      const remaining = await ctx.memory.list('session', 'session-one', { includeExpired: true })
      expect(recordIds(remaining).sort()).toEqual(['alive-one', 'forever-one'])
    }
  },
  {
    name: 'memory insert queues an embedding job and direct updateStatus transitions',
    async run(ctx) {
      const record = await ctx.memory.insert(memoryRecord('queued-one'), {
        queueFingerprint: 'queue-fingerprint'
      })
      expect(await ctx.memoryEmbeddings.jobsSummary('queue-fingerprint')).toEqual({
        pending: 1,
        failing: 0
      })
      const due = await ctx.memoryEmbeddings.dueJobs('queue-fingerprint', record.createdAt, 10)
      expect(due.map((job) => job.seq)).toEqual([record.seq])
      const archived = await ctx.memory.updateStatus(record.id, 'archived', 200)
      expect(archived).toMatchObject({ id: 'queued-one', status: 'archived', updatedAt: 200 })
      expect((await ctx.memory.getById(record.id))?.status).toBe('archived')
      const active = await ctx.memory.updateStatus(record.id, 'active', 300)
      expect(active).toMatchObject({ id: 'queued-one', status: 'active', updatedAt: 300 })
      expect(await ctx.memory.updateStatus('missing', 'active', 300)).toBeNull()
    }
  }
]
