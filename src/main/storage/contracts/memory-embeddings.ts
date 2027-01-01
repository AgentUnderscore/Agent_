import { expect } from 'vitest'
import type { MemoryRecallFilter } from '../memory-store'
import type { StorageContractCase } from './context'
import { bytesToFloat32, float32Bytes, memoryRecord } from './memory-fixtures'

/**
 * When to use: SQLite and Postgres embedding stores plus vector indexes must
 * agree on outbox jobs, vector round-trips and filtered vector recall.
 */
export const MEMORY_EMBEDDING_CONTRACT_CASES: StorageContractCase[] = [
  {
    name: 'memory embedding outbox tracks pending and failing jobs',
    async run(ctx) {
      const first = await ctx.memory.insert(memoryRecord('embed-one'))
      const second = await ctx.memory.insert(memoryRecord('embed-two'))
      expect(await ctx.memoryEmbeddings.snapshot()).toEqual({
        meta: null,
        records: 2,
        embeddings: 0
      })
      expect(await ctx.memoryEmbeddings.enqueueAll('fingerprint-a', 1000)).toBe(2)
      expect(await ctx.memoryEmbeddings.jobsSummary()).toEqual({ pending: 2, failing: 0 })
      const dueAtStart = await ctx.memoryEmbeddings.dueJobs('fingerprint-a', 1000, 10)
      expect(dueAtStart.map((job) => job.seq)).toEqual([first.seq, second.seq])
      await ctx.memoryEmbeddings.failJob({
        seq: first.seq,
        fingerprint: 'fingerprint-a',
        attempts: 2,
        nextAttemptAt: 2000,
        error: 'provider down',
        updatedAt: 1100
      })
      expect(await ctx.memoryEmbeddings.jobsSummary('fingerprint-a')).toEqual({
        pending: 2,
        failing: 1
      })
      const dueLater = await ctx.memoryEmbeddings.dueJobs('fingerprint-a', 1500, 10)
      expect(dueLater.map((job) => job.seq)).toEqual([second.seq])
      expect(await ctx.memoryEmbeddings.dueJobs('fingerprint-a', 2000, 10)).toHaveLength(2)
    }
  },
  {
    name: 'memory embeddings store vectors and swap the active index metadata',
    async run(ctx) {
      const first = await ctx.memory.insert(memoryRecord('embed-one'))
      const second = await ctx.memory.insert(memoryRecord('embed-two'))
      await ctx.memoryEmbeddings.enqueueAll('fingerprint-a', 1000)
      await ctx.memoryEmbeddings.saveEmbedding({
        seq: first.seq,
        fingerprint: 'fingerprint-a',
        model: 'model-a',
        dim: 2,
        vector: float32Bytes([1, 0]),
        updatedAt: 1200
      })
      expect(
        (await ctx.memoryEmbeddings.dueJobs('fingerprint-a', 2000, 10)).map((job) => job.seq)
      ).toEqual([second.seq])
      await ctx.memoryEmbeddings.activateIndex({
        fingerprint: 'fingerprint-a',
        endpoint: 'https://embeddings.test',
        model: 'model-a',
        dim: 2,
        updatedAt: 1300
      })
      await ctx.memoryEmbeddings.saveEmbedding({
        seq: second.seq,
        fingerprint: 'fingerprint-b',
        model: 'model-b',
        dim: 2,
        vector: float32Bytes([0, 1]),
        updatedAt: 1400
      })
      await ctx.memoryEmbeddings.activateIndex({
        fingerprint: 'fingerprint-b',
        endpoint: 'https://embeddings.test',
        model: 'model-b',
        dim: 2,
        updatedAt: 1500
      })
      expect(await ctx.memoryEmbeddings.snapshot()).toEqual({
        meta: {
          fingerprint: 'fingerprint-b',
          endpoint: 'https://embeddings.test',
          model: 'model-b',
          dim: 2,
          updatedAt: 1500
        },
        records: 2,
        embeddings: 1
      })
      const stored = await ctx.memoryEmbeddings.embeddingsFor('fingerprint-b')
      expect(stored.map((item) => item.seq)).toEqual([second.seq])
      expect(Array.from(bytesToFloat32(stored[0].vector))).toEqual([0, 1])
      expect(await ctx.memoryEmbeddings.embeddingsFor('fingerprint-a')).toEqual([])
      expect(await ctx.memoryEmbeddings.jobsSummary('fingerprint-a')).toEqual({
        pending: 0,
        failing: 0
      })
    }
  },
  {
    name: 'memory vector search filters scopes/status/expiry and orders best-first',
    async run(ctx) {
      const near = await ctx.memory.insert(memoryRecord('near-one', { text: 'apple fruit' }))
      const far = await ctx.memory.insert(memoryRecord('far-one', { text: 'banana fruit' }))
      const otherScope = await ctx.memory.insert(
        memoryRecord('other-scope', { text: 'apple elsewhere', scopeId: 'session-two' })
      )
      const proposed = await ctx.memory.insert(
        memoryRecord('proposed-one', { text: 'apple proposed', status: 'proposed' })
      )
      const expired = await ctx.memory.insert(
        memoryRecord('expired-one', { text: 'apple expired', expiresAt: 5000 })
      )
      const vectors: Array<[number, number[]]> = [
        [near.seq, [0.99, 0.14]],
        [far.seq, [0.2, 0.98]],
        [otherScope.seq, [1, 0]],
        [proposed.seq, [1, 0]],
        [expired.seq, [1, 0]]
      ]
      for (const [seq, values] of vectors) {
        await ctx.memoryEmbeddings.saveEmbedding({
          seq,
          fingerprint: 'vector-fingerprint',
          model: 'model-a',
          dim: 2,
          vector: float32Bytes(values),
          updatedAt: 100
        })
      }
      const hits = await ctx.memoryVector.search({
        query: new Float32Array([1, 0]),
        filter: {
          scopes: [{ scope: 'session', scopeId: 'session-one' }],
          includeProposed: false,
          now: 10_000
        },
        limit: 10,
        fingerprint: 'vector-fingerprint'
      })
      expect(hits.map((hit) => hit.record.id)).toEqual(['near-one', 'far-one'])
      expect(hits[0].score).toBeGreaterThan(hits[1].score)
    }
  },
  {
    name: 'memory vector search includes proposed candidates on request and honors limits',
    async run(ctx) {
      const near = await ctx.memory.insert(memoryRecord('near-one', { text: 'apple fruit' }))
      const proposed = await ctx.memory.insert(
        memoryRecord('proposed-one', { text: 'apple proposed', status: 'proposed' })
      )
      for (const [seq, values] of [
        [near.seq, [0.99, 0.14]],
        [proposed.seq, [1, 0]]
      ] as Array<[number, number[]]>) {
        await ctx.memoryEmbeddings.saveEmbedding({
          seq,
          fingerprint: 'vector-fingerprint',
          model: 'model-a',
          dim: 2,
          vector: float32Bytes(values),
          updatedAt: 100
        })
      }
      const filter: MemoryRecallFilter = {
        scopes: [{ scope: 'session', scopeId: 'session-one' }],
        includeProposed: true,
        now: 10_000
      }
      const limited = await ctx.memoryVector.search({
        query: new Float32Array([1, 0]),
        filter,
        limit: 2,
        fingerprint: 'vector-fingerprint'
      })
      expect(limited.map((hit) => hit.record.id)).toEqual(['proposed-one', 'near-one'])
      const empty = await ctx.memoryVector.search({
        query: new Float32Array([1, 0]),
        filter: { ...filter, includeProposed: false },
        limit: 0,
        fingerprint: 'vector-fingerprint'
      })
      expect(empty).toEqual([])
    }
  }
]
