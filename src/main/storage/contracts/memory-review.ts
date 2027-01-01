import { expect } from 'vitest'
import type { StorageContractCase } from './context'
import { memoryRecord } from './memory-fixtures'

/**
 * When to use: SQLite and Postgres review stores must agree on candidate
 * listing, guarded promotion/archival and atomic feedback counters.
 */
export const MEMORY_REVIEW_CONTRACT_CASES: StorageContractCase[] = [
  {
    name: 'memory review lists non-expired candidates across scopes newest first',
    async run(ctx) {
      await ctx.memory.insert(memoryRecord('candidate-one', { status: 'proposed', updatedAt: 100 }))
      await ctx.memory.insert(
        memoryRecord('candidate-two', {
          status: 'proposed',
          scopeId: 'session-two',
          updatedAt: 300
        })
      )
      await ctx.memory.insert(
        memoryRecord('candidate-expired', {
          status: 'proposed',
          updatedAt: 400,
          expiresAt: 500
        })
      )
      await ctx.memory.insert(memoryRecord('active-one', { updatedAt: 500 }))
      const live = await ctx.memoryReview.listByStatus('proposed', { now: 1000 })
      expect(live.map((item) => item.id)).toEqual(['candidate-two', 'candidate-one'])
      const limited = await ctx.memoryReview.listByStatus('proposed', { now: 1000, limit: 1 })
      expect(limited.map((item) => item.id)).toEqual(['candidate-two'])
      const all = await ctx.memoryReview.listByStatus('proposed', {
        includeExpired: true,
        now: 1000
      })
      expect(all.map((item) => item.id)).toEqual([
        'candidate-expired',
        'candidate-two',
        'candidate-one'
      ])
    }
  },
  {
    name: 'memory review promotes a live candidate and archives its supersedes target',
    async run(ctx) {
      const target = await ctx.memory.insert(
        memoryRecord('superseded-target', { text: 'target memory' })
      )
      const candidate = memoryRecord('promote-me', {
        status: 'proposed',
        supersedes: target.id
      })
      await ctx.memory.insert(candidate)
      await ctx.memory.insert(
        memoryRecord('expired-candidate', { status: 'proposed', expiresAt: 900 })
      )
      await ctx.memory.insert(memoryRecord('active-already'))
      const promoted = await ctx.memoryReview.transitionProposed('promote-me', 'active', 1000)
      expect(promoted).toMatchObject({ id: 'promote-me', status: 'active', updatedAt: 1000 })
      expect((await ctx.memory.getById(target.id))?.status).toBe('archived')
      expect(await ctx.memoryReview.transitionProposed('promote-me', 'archived', 1100)).toBeNull()
      expect(
        await ctx.memoryReview.transitionProposed('expired-candidate', 'active', 1000)
      ).toBeNull()
      expect(
        await ctx.memoryReview.transitionProposed('active-already', 'archived', 1000)
      ).toBeNull()
      expect(await ctx.memoryReview.transitionProposed('missing', 'active', 1000)).toBeNull()
      const archived = await ctx.memory.insert(memoryRecord('archive-me', { status: 'proposed' }))
      expect(
        await ctx.memoryReview.transitionProposed(archived.id, 'archived', 1200)
      ).toMatchObject({
        status: 'archived',
        updatedAt: 1200
      })
    }
  },
  {
    name: 'memory review records feedback only on active unexpired records',
    async run(ctx) {
      await ctx.memory.insert(
        memoryRecord('feedback-one', {
          metadata: { topic: 'kept', feedback: { helpful: 1, unhelpful: 2 } }
        })
      )
      await ctx.memory.insert(memoryRecord('feedback-proposed', { status: 'proposed' }))
      await ctx.memory.insert(memoryRecord('feedback-expired', { expiresAt: 500 }))
      const helpful = await ctx.memoryReview.recordFeedback('feedback-one', true, 1000)
      expect(helpful?.updatedAt).toBe(1000)
      expect(helpful?.metadata).toEqual({
        topic: 'kept',
        feedback: { helpful: 2, unhelpful: 2, lastAt: 1000 }
      })
      const unhelpful = await ctx.memoryReview.recordFeedback('feedback-one', false, 1100)
      expect(unhelpful?.metadata).toEqual({
        topic: 'kept',
        feedback: { helpful: 2, unhelpful: 3, lastAt: 1100 }
      })
      expect(await ctx.memoryReview.recordFeedback('feedback-proposed', true, 1000)).toBeNull()
      expect(await ctx.memoryReview.recordFeedback('feedback-expired', true, 1000)).toBeNull()
      expect(await ctx.memoryReview.recordFeedback('missing', true, 1000)).toBeNull()
    }
  },
  {
    name: 'memory review serializes concurrent transitions and feedback increments',
    async run(ctx) {
      const target = memoryRecord('race-target')
      await ctx.memory.insert(target)
      const candidate = memoryRecord('race-candidate', {
        status: 'proposed',
        supersedes: target.id
      })
      await ctx.memory.insert(candidate)
      const [promoted, archived] = await Promise.all([
        ctx.memoryReview.transitionProposed('race-candidate', 'active', 1000),
        ctx.memoryReview.transitionProposed('race-candidate', 'archived', 1001)
      ])
      expect([promoted, archived].filter(Boolean)).toHaveLength(1)
      await ctx.memory.insert(memoryRecord('race-feedback'))
      await Promise.all([
        ctx.memoryReview.recordFeedback('race-feedback', true, 2000),
        ctx.memoryReview.recordFeedback('race-feedback', true, 2001)
      ])
      const updated = await ctx.memory.getById('race-feedback')
      expect(updated?.metadata?.feedback).toMatchObject({ helpful: 2, unhelpful: 0 })
    }
  }
]
