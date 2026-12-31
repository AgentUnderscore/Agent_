import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MemoryContext, RecallHit } from '../../shared/memory'
import {
  defaultMemorySettings,
  EMBEDDING_DEFAULTS,
  type MemorySettings,
  type MemorySettingsState
} from '../../shared/memory-settings'
import type { Settings } from '../../shared/settings'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import { SqliteMemoryEmbeddingStore, deleteEmbeddingJobsExcept } from '../storage/sqlite/memory-embeddings'
import { SqliteMemoryStore } from '../storage/sqlite/memory'
import { SqliteMemoryVectorIndex } from '../storage/sqlite/memory-vector'
import { loadSqliteVec } from '../storage/sqlite/vector-helpers'
import { EMBEDDING_SECRET_KEY, EmbeddingKeyResolver } from './embedding-key'
import { MemoryEmbeddingCoordinator } from './embedding-runtime'
import { embeddingFingerprint } from './embedding-provider'
import { fuseRecall } from './hybrid'
import { MemoryService } from './service'
import { MemorySettingsService } from './settings-service'
import { MemoryEmbeddingWorker } from './worker'

const NOW = 1_800_000_000_000
const databases: AppDatabase[] = []
const dirs: string[] = []

interface FetchCall {
  url: string
  authorization: string | null
  model: string
  input: string[]
  dimensions: number
}

type VectorValue = number[] | ((dimensions: number) => number[])

interface FakeFetch {
  fetchImpl: typeof fetch
  calls: FetchCall[]
  behavior: {
    fail: boolean | ((body: { model: string; dimensions: number }) => boolean)
    vectors: Record<string, VectorValue>
    gate?: (body: { model: string; dimensions: number; input: string[] }) => Promise<void> | void
  }
}

function hashVector(text: string, dimensions: number): number[] {
  const vector = new Array<number>(dimensions).fill(0)
  let hash = 0
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 997
  vector[hash % dimensions] = 1
  return vector
}

function createFakeFetch(initial: Partial<FakeFetch['behavior']> = {}): FakeFetch {
  const behavior: FakeFetch['behavior'] = {
    fail: initial.fail ?? false,
    vectors: { ...(initial.vectors ?? {}) }
  }
  const calls: FetchCall[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as {
      model: string
      input: string[]
      dimensions: number
    }
    calls.push({
      url: String(input),
      authorization: new Headers(init?.headers).get('authorization'),
      model: body.model,
      input: body.input,
      dimensions: body.dimensions
    })
    const fail = typeof behavior.fail === 'function' ? behavior.fail(body) : behavior.fail
    if (fail) return new Response('provider failure', { status: 500 })
    await behavior.gate?.(body)
    const data = body.input.map((text, index) => {
      const mapped = behavior.vectors[text]
      const embedding =
        typeof mapped === 'function'
          ? mapped(body.dimensions)
          : Array.isArray(mapped)
            ? mapped
            : hashVector(text, body.dimensions)
      return { index, embedding }
    })
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }) as typeof fetch
  return { fetchImpl, calls, behavior }
}

function tempDir(label = 'memory-vector-'): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), label)))
  dirs.push(dir)
  return dir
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

interface Harness {
  db: AppDatabase
  store: SqliteMemoryStore
  embeddingStore: SqliteMemoryEmbeddingStore
  vector: SqliteMemoryVectorIndex
  settings: { read(): Promise<Settings>; setPreference(patch: Partial<Settings>): Promise<Settings> }
  secrets: Map<string, string>
  keyResolver: EmbeddingKeyResolver
  runtime: MemoryEmbeddingCoordinator
  memory: MemoryService
  worker: MemoryEmbeddingWorker
  settingsService: MemorySettingsService
  fetch: FakeFetch
  now: () => number
  advance(ms: number): void
}

function setup(
  options: {
    file?: string
    backend?: 'sqlite-vec' | 'cosine'
    memory?: Partial<MemorySettings>
    envKey?: string | null
    fetch?: FakeFetch
  } = {}
): Harness {
  const db = openAppDatabase(options.file ?? ':memory:')
  databases.push(db)
  let time = NOW
  const now = (): number => time
  const vector = new SqliteMemoryVectorIndex(db.db, {
    loadVec: options.backend === 'cosine' ? () => false : loadSqliteVec
  })
  const embeddingStore = new SqliteMemoryEmbeddingStore(db.db)
  const store = new SqliteMemoryStore(db.db, vector)
  const settingsValue: Settings = {
    version: 1,
    modules: {},
    showOpenCodeAgents: true,
    disabledAvatarPacks: [],
    defaultAvatarBackground: null,
    defaultSpendMode: 'free',
    mcpServers: [],
    mcpDisabled: [],
    memory: { ...defaultMemorySettings(), dimensions: 4, ...(options.memory ?? {}) }
  }
  let current = settingsValue
  const settings = {
    read: async () => current,
    setPreference: async (patch: Partial<Settings>) => {
      current = { ...current, ...patch }
      return current
    }
  }
  const secrets = new Map<string, string>()
  const secretStore = {
    get: async (key: string) => secrets.get(key) ?? null,
    set: async (key: string, value: string) => {
      secrets.set(key, value)
    },
    delete: async (key: string) => {
      secrets.delete(key)
    }
  }
  const env: Record<string, string | undefined> =
    options.envKey === null ? {} : { OPENCODE_API_KEY: options.envKey ?? 'test-key' }
  const keyResolver = new EmbeddingKeyResolver({
    secrets: secretStore,
    env,
    readSessionKey: async () => undefined
  })
  const fakeFetch = options.fetch ?? createFakeFetch()
  const runtime = new MemoryEmbeddingCoordinator({
    settings,
    embeddings: embeddingStore,
    vector,
    keyResolver,
    fetchImpl: fakeFetch.fetchImpl
  })
  const memory = new MemoryService({ store, embeddings: runtime, now, log: () => {} })
  const worker = new MemoryEmbeddingWorker({
    store: embeddingStore,
    vector,
    runtime,
    now,
    log: () => {}
  })
  const settingsService = new MemorySettingsService({
    settings,
    secrets: secretStore,
    embeddings: embeddingStore,
    vector,
    store,
    runtime,
    keyResolver,
    now,
    clearJobsExcept: async (fingerprint) => {
      deleteEmbeddingJobsExcept(db.db, fingerprint)
    }
  })
  return {
    db,
    store,
    embeddingStore,
    vector,
    settings,
    secrets,
    keyResolver,
    runtime,
    memory,
    worker,
    settingsService,
    fetch: fakeFetch,
    now,
    advance(ms: number) {
      time += ms
    }
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  for (const database of databases.splice(0)) database.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('embedding worker flow', () => {
  it('queues a job on remember, embeds in the worker and enables vector recall', async () => {
    const harness = setup()
    harness.fetch.behavior.vectors['alpha fact'] = [1, 0, 0, 0]
    harness.fetch.behavior.vectors['semantic needle'] = [1, 0, 0, 0]
    const record = await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'alpha fact' },
      agentContext()
    )
    expect(await harness.embeddingStore.jobsSummary()).toEqual({ pending: 1, failing: 0 })
    expect(
      await harness.memory.recall({ query: 'semantic needle', context: agentContext() })
    ).toEqual([])

    const result = await harness.worker.runOnce(NOW)
    expect(result).toEqual({ processed: 1, failed: 0 })
    expect(await harness.embeddingStore.jobsSummary()).toEqual({ pending: 0, failing: 0 })
    expect((await harness.embeddingStore.snapshot()).meta).toMatchObject({
      model: 'qwen3-embedding-8b',
      dim: 4
    })
    expect((await harness.embeddingStore.snapshot()).embeddings).toBe(1)
    if (harness.vector.backend === 'sqlite-vec') {
      const count = harness.db.db.prepare('SELECT COUNT(*) AS count FROM memory_vec').get() as {
        count: number
      }
      expect(count.count).toBe(1)
    }
    const hits = await harness.memory.recall({
      query: 'semantic needle',
      context: agentContext()
    })
    expect(hits.map((hit) => hit.record.id)).toEqual([record.id])
  })

  it('stop waits for an in-flight pass before letting the database close', async () => {
    const harness = setup()
    harness.fetch.behavior.vectors['stop fact'] = [1, 0, 0, 0]
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'stop fact' },
      agentContext()
    )
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    harness.fetch.behavior.gate = async (body) => {
      if (body.input.includes('stop fact')) {
        entered()
        await gate
      }
    }
    const worker = new MemoryEmbeddingWorker({
      store: harness.embeddingStore,
      vector: harness.vector,
      runtime: harness.runtime,
      now: harness.now,
      intervalMs: 60_000,
      log: () => {}
    })
    worker.start()
    await started
    let stopped = false
    const stopping = worker.stop().then(() => {
      stopped = true
    })
    await new Promise<void>((resolve) => setTimeout(resolve, 5))
    expect(stopped).toBe(false)
    release()
    await stopping
    expect(stopped).toBe(true)
    expect(await harness.embeddingStore.jobsSummary()).toEqual({ pending: 0, failing: 0 })
  })

  it('leaves jobs untouched when the provider credential is missing', async () => {
    const harness = setup({ envKey: null })
    harness.fetch.behavior.vectors['lexical fact'] = [1, 0, 0, 0]
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'lexical fact' },
      agentContext()
    )
    expect(await harness.worker.runOnce(NOW)).toEqual({
      processed: 0,
      failed: 0,
      skipped: 'no-provider'
    })
    expect(await harness.embeddingStore.jobsSummary()).toEqual({ pending: 1, failing: 0 })
    const job = harness.db.db
      .prepare('SELECT attempts, last_error FROM memory_embedding_jobs')
      .get() as { attempts: number; last_error: string | null }
    expect(job).toEqual({ attempts: 0, last_error: null })
    expect(harness.fetch.calls).toEqual([])
    const hits = await harness.memory.recall({ query: 'lexical', context: agentContext() })
    expect(hits).toHaveLength(1)
    const state = await harness.settingsService.getSettings()
    expect(state.status).toBe('degraded')
    expect(state.apiKeyConfigured).toBe(false)
    expect(state.degradedReason).toBe('no-credential')

    harness.secrets.set(EMBEDDING_SECRET_KEY, 'stored-key')
    harness.keyResolver.invalidate()
    expect(await harness.worker.runOnce(NOW)).toEqual({ processed: 1, failed: 0 })
    expect(harness.fetch.calls[0].authorization).toBe('Bearer stored-key')
  })

  it('skips worker and query embeddings while embeddingsEnabled is false', async () => {
    const harness = setup({ memory: { embeddingsEnabled: false } })
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'paused fact' },
      agentContext()
    )
    expect(await harness.worker.runOnce(NOW)).toEqual({
      processed: 0,
      failed: 0,
      skipped: 'disabled'
    })
    expect(await harness.embeddingStore.jobsSummary()).toEqual({ pending: 1, failing: 0 })
    const job = harness.db.db
      .prepare('SELECT attempts FROM memory_embedding_jobs')
      .get() as { attempts: number }
    expect(job.attempts).toBe(0)
    expect(
      await harness.memory.recall({ query: 'paused fact', context: agentContext() })
    ).toHaveLength(1)
    expect(harness.fetch.calls).toEqual([])

    const state = await harness.settingsService.getSettings()
    expect(state.status).toBe('disabled')
    expect(state.fingerprint).toBe(
      embeddingFingerprint({
        endpoint: state.settings.endpoint,
        model: state.settings.model,
        dimensions: state.settings.dimensions
      })
    )
    const saved = await harness.settingsService.saveSettings({
      settings: { ...state.settings, embeddingsEnabled: true }
    })
    expect(saved.saved).toBe(true)
    if (!saved.saved) return
    expect(saved.state.fingerprint).toBe(state.fingerprint)
    expect(saved.state.rebuildPending).toBe(false)
    expect(saved.state.jobs.pending).toBe(1)
  })

  it('backs off failed jobs, keeps FTS usable and retries after the delay', async () => {
    const harness = setup()
    harness.fetch.behavior.fail = true
    harness.fetch.behavior.vectors['retry fact'] = [1, 0, 0, 0]
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'retry fact' },
      agentContext()
    )
    expect(await harness.worker.runOnce(NOW)).toEqual({ processed: 0, failed: 1 })
    const failed = harness.db.db
      .prepare('SELECT attempts, next_attempt_at, last_error FROM memory_embedding_jobs')
      .get() as { attempts: number; next_attempt_at: number; last_error: string }
    expect(failed.attempts).toBe(1)
    expect(failed.next_attempt_at).toBe(NOW + 5_000)
    expect(failed.last_error).toContain('HTTP 500')
    expect(await harness.memory.recall({ query: 'retry', context: agentContext() })).toHaveLength(1)
    expect(await harness.worker.runOnce(NOW + 1_000)).toEqual({ processed: 0, failed: 0 })
    expect(harness.fetch.calls).toHaveLength(1)

    harness.fetch.behavior.fail = false
    harness.advance(5_000)
    expect(await harness.worker.runOnce(NOW + 5_000)).toEqual({ processed: 1, failed: 0 })
    expect(await harness.embeddingStore.jobsSummary()).toEqual({ pending: 0, failing: 0 })
    const state = await harness.settingsService.getSettings()
    expect(state.status).toBe('ready')
  })

  it('removes vec rows on forget and keeps rows stable across VACUUM', async () => {
    const file = join(tempDir('memory-vacuum-'), 'app.db')
    const harness = setup({ file })
    harness.fetch.behavior.vectors['vacuum alpha'] = [1, 0, 0, 0]
    harness.fetch.behavior.vectors['vacuum beta'] = [0, 1, 0, 0]
    harness.fetch.behavior.vectors['vacuum alpha query'] = [1, 0, 0, 0]
    const alpha = await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'vacuum alpha' },
      agentContext()
    )
    const beta = await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'vacuum beta' },
      agentContext()
    )
    await harness.worker.runOnce(NOW)
    expect(harness.vector.backend).toBe('sqlite-vec')
    expect((harness.db.db.prepare('SELECT COUNT(*) AS count FROM memory_vec').get() as { count: number }).count).toBe(2)
    const before = await harness.memory.recall({
      query: 'vacuum alpha query',
      context: agentContext()
    })
    expect(before.map((hit) => hit.record.id)).toContain(alpha.id)

    harness.db.db.exec('VACUUM')
    const ftsLinks = harness.db.db
      .prepare('SELECT rowid, seq FROM memory_fts ORDER BY rowid')
      .all() as unknown as Array<{ rowid: number; seq: number }>
    expect(ftsLinks).toEqual([
      { rowid: alpha.seq, seq: alpha.seq },
      { rowid: beta.seq, seq: beta.seq }
    ])
    expect(
      harness.db.db.prepare('SELECT rowid FROM memory_vec ORDER BY rowid').all()
    ).toEqual([{ rowid: alpha.seq }, { rowid: beta.seq }])
    const after = await harness.memory.recall({
      query: 'vacuum alpha query',
      context: agentContext()
    })
    expect(after[0].record.id).toBe(alpha.id)

    expect(await harness.memory.forget(alpha.id, userContext())).toBe(true)
    expect(
      harness.db.db.prepare('SELECT rowid FROM memory_vec ORDER BY rowid').all()
    ).toEqual([{ rowid: beta.seq }])
    expect((await harness.memory.recall({ query: 'vacuum alpha query', context: agentContext() })).map((hit) => hit.record.id)).not.toContain(alpha.id)
    harness.db.db.exec('VACUUM')
    expect(
      (await harness.memory.recall({ query: 'vacuum beta', context: agentContext() })).map(
        (hit) => hit.record.id
      )
    ).toEqual([beta.id])
  })
})

describe('vector index backends', () => {
  it('falls back to cosine over memory_embeddings when sqlite-vec loading fails', async () => {
    const harness = setup({ backend: 'cosine' })
    expect(harness.vector.backend).toBe('cosine')
    harness.fetch.behavior.vectors['cosine fact'] = [1, 0, 0, 0]
    harness.fetch.behavior.vectors['cosine query'] = [1, 0, 0, 0]
    const record = await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'cosine fact' },
      agentContext()
    )
    await harness.worker.runOnce(NOW)
    expect((await harness.embeddingStore.snapshot()).embeddings).toBe(1)
    const table = harness.db.db
      .prepare("SELECT name FROM sqlite_master WHERE name = 'memory_vec'")
      .get()
    expect(table).toBeUndefined()
    const hits = await harness.memory.recall({
      query: 'cosine query',
      context: agentContext()
    })
    expect(hits.map((hit) => hit.record.id)).toEqual([record.id])
    const state = await harness.settingsService.getSettings()
    expect(state.vectorBackend).toBe('cosine')
  })

  it('expands vec0 KNN when nearer vectors belong to disallowed scopes', async () => {
    const harness = setup()
    expect(harness.vector.backend).toBe('sqlite-vec')
    harness.fetch.behavior.vectors['needle'] = [1, 0, 0, 0]
    const roomContext = agentContext({ roomId: 'r1' })
    for (let index = 0; index < 24; index += 1) {
      harness.fetch.behavior.vectors[`room noise ${index}`] = [1, 0, 0, 0]
      await harness.memory.remember(
        { scope: 'room', kind: 'fact', text: `room noise ${index}` },
        roomContext
      )
    }
    harness.fetch.behavior.vectors['allowed target'] = [0, 1, 0, 0]
    const allowed = await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'allowed target' },
      agentContext()
    )
    await harness.worker.runOnce(NOW)
    expect((harness.db.db.prepare('SELECT COUNT(*) AS count FROM memory_vec').get() as { count: number }).count).toBe(25)
    const hits = await harness.memory.recall({
      query: 'needle',
      context: agentContext(),
      limit: 1
    })
    expect(hits.map((hit) => hit.record.id)).toEqual([allowed.id])
  })

  it('returns the same vector result shape from sqlite-vec and cosine', async () => {
    for (const backend of ['sqlite-vec', 'cosine'] as const) {
      const harness = setup({ backend })
      harness.fetch.behavior.vectors['target'] = [1, 0, 0, 0]
      harness.fetch.behavior.vectors['other'] = [0, 1, 0, 0]
      harness.fetch.behavior.vectors['query vec'] = [1, 0, 0, 0]
      const target = await harness.memory.remember(
        { scope: 'session', kind: 'fact', text: 'target' },
        agentContext()
      )
      await harness.memory.remember(
        { scope: 'session', kind: 'fact', text: 'other' },
        agentContext()
      )
      await harness.worker.runOnce(NOW)
      const hits = await harness.memory.recall({
        query: 'query vec',
        context: agentContext(),
        limit: 1
      })
      expect(hits.map((hit) => hit.record.id)).toEqual([target.id])
    }
  })
})

describe('hybrid ranking', () => {
  it('fuses lexical and vector ranks with reciprocal rank fusion and tie-breaks', () => {
    const record = (seq: number, updatedAt: number, id: string): RecallHit['record'] => ({
      seq,
      id,
      scope: 'session',
      scopeId: 's1',
      kind: 'fact',
      text: id,
      author: { kind: 'user', id: 'u' },
      status: 'active',
      contentHash: 'hash',
      createdAt: updatedAt,
      updatedAt
    })
    const records = [record(1, 10, 'lex'), record(2, 20, 'vec'), record(3, 30, 'both')]
    const lexical: Array<{ record: RecallHit['record']; rank: number }> = [
      { record: records[0], rank: 5 },
      { record: records[2], rank: 3 }
    ]
    const vector = [records[1], records[2]]
    const fused = fuseRecall(lexical, vector, 10)
    expect(fused.map((hit) => hit.record.id)).toEqual(['both', 'vec', 'lex'])
    expect(fused[0].rank).toBeGreaterThan(fused[1].rank)
  })

  it('ranks a record matched by both lexical and vector lists above single-list hits', async () => {
    const harness = setup()
    harness.fetch.behavior.vectors['alpha'] = [0, 1, 0, 0]
    harness.fetch.behavior.vectors['alpha beta'] = [1, 0, 0, 0]
    harness.fetch.behavior.vectors['vector only'] = [0.6, 0.8, 0, 0]
    harness.fetch.behavior.vectors['alpha query'] = [1, 0, 0, 0]
    await harness.memory.remember({ scope: 'session', kind: 'fact', text: 'alpha' }, agentContext())
    const both = await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'alpha beta' },
      agentContext()
    )
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'vector only' },
      agentContext()
    )
    await harness.worker.runOnce(NOW)
    const hits = await harness.memory.recall({
      query: 'alpha query',
      context: agentContext()
    })
    expect(hits[0].record.id).toBe(both.id)
    expect(hits).toHaveLength(3)
  })
})

describe('embedding settings, consent and rebuild', () => {
  async function seedEmbedded(harness: Harness): Promise<void> {
    for (const text of ['one fact', 'two fact', 'three fact']) {
      harness.fetch.behavior.vectors[text] = [1, 0, 0, 0]
      await harness.memory.remember({ scope: 'session', kind: 'fact', text }, agentContext())
    }
    await harness.worker.runOnce(NOW)
  }

  it('requires consent for a vector-space change with existing embeddings and changes nothing on cancel', async () => {
    const harness = setup()
    await seedEmbedded(harness)
    const before = await harness.settingsService.getSettings()
    expect(before.embeddingCount).toBe(3)
    expect(before.status).toBe('ready')
    const proposed: MemorySettings = {
      ...before.settings,
      model: 'other-embed-model',
      dimensions: 8
    }
    const prompt = await harness.settingsService.saveSettings({ settings: proposed })
    expect(prompt).toEqual({
      saved: false,
      consentRequired: true,
      rebuildCount: 3,
      oldFingerprint: before.fingerprint,
      newFingerprint: embeddingFingerprint({
        endpoint: proposed.endpoint,
        model: proposed.model,
        dimensions: proposed.dimensions
      })
    })
    const after = await harness.settingsService.getSettings()
    expect(after.settings).toEqual(before.settings)
    expect(after.fingerprint).toBe(before.fingerprint)
    expect(after.activeIndex).toEqual(before.activeIndex)
    expect(after.embeddingCount).toBe(3)
  })

  it('rebuilds in the background on confirm, preserves the old index meanwhile and swaps on completion', async () => {
    const harness = setup()
    await seedEmbedded(harness)
    const before = await harness.settingsService.getSettings()
    const proposed: MemorySettings = {
      ...before.settings,
      model: 'other-embed-model',
      dimensions: 8
    }
    const newFingerprint = embeddingFingerprint({
      endpoint: proposed.endpoint,
      model: proposed.model,
      dimensions: proposed.dimensions
    })
    harness.fetch.behavior.vectors['one fact'] = (dimensions) =>
      Array.from({ length: dimensions }, (_value, index) => (index === 1 ? 1 : 0))
    harness.fetch.behavior.vectors['two fact'] = (dimensions) =>
      Array.from({ length: dimensions }, (_value, index) => (index === 2 ? 1 : 0))
    harness.fetch.behavior.vectors['three fact'] = (dimensions) =>
      Array.from({ length: dimensions }, (_value, index) => (index === 3 ? 1 : 0))
    harness.fetch.behavior.vectors['query after'] = (dimensions) =>
      Array.from({ length: dimensions }, (_value, index) => (index === 1 ? 1 : 0))
    const saved = await harness.settingsService.saveSettings({
      settings: proposed,
      confirmRebuild: true
    })
    expect(saved.saved).toBe(true)
    if (!saved.saved) return
    expect(saved.state.rebuildPending).toBe(true)
    expect(saved.state.status).toBe('rebuilding')
    expect(saved.state.jobs.pending).toBe(3)
    expect(saved.state.activeIndex?.fingerprint).toBe(before.fingerprint)
    expect(saved.state.embeddingCount).toBe(3)
    const callsBeforeRecall = harness.fetch.calls.length
    const duringRebuild = await harness.memory.recall({
      query: 'one fact',
      context: agentContext()
    })
    expect(duringRebuild.map((hit) => hit.record.text)).toContain('one fact')
    expect(harness.fetch.calls.length).toBe(callsBeforeRecall)

    expect(await harness.worker.runOnce(NOW)).toEqual({ processed: 3, failed: 0 })
    const after = await harness.settingsService.getSettings()
    expect(after.activeIndex).toMatchObject({
      fingerprint: newFingerprint,
      model: 'other-embed-model',
      dim: 8
    })
    expect(after.rebuildPending).toBe(false)
    expect(after.embeddingCount).toBe(3)
    expect(after.jobs).toEqual({ pending: 0, failing: 0 })
    expect(
      harness.db.db
        .prepare('SELECT DISTINCT model, dim FROM memory_embeddings')
        .all()
    ).toEqual([{ model: 'other-embed-model', dim: 8 }])
    if (harness.vector.backend === 'sqlite-vec') {
      expect(
        (harness.db.db.prepare('SELECT COUNT(*) AS count FROM memory_vec').get() as { count: number }).count
      ).toBe(3)
    }
    const hits = await harness.memory.recall({
      query: 'query after',
      context: agentContext()
    })
    expect(hits[0].record.text).toBe('one fact')
  })

  it('applies key rotation immediately without consent and never changes the fingerprint', async () => {
    const harness = setup()
    await seedEmbedded(harness)
    const before = await harness.settingsService.getSettings()
    harness.fetch.behavior.vectors['key query'] = [1, 0, 0, 0]
    const saved = await harness.settingsService.saveSettings({ apiKey: 'rotated-key' })
    expect(saved.saved).toBe(true)
    if (!saved.saved) return
    expect(saved.state.fingerprint).toBe(before.fingerprint)
    expect(saved.state.keySource).toBe('stored')
    expect(saved.state.apiKeyConfigured).toBe(true)
    expect(saved.state.activeIndex).toEqual(before.activeIndex)
    expect(saved.state.embeddingCount).toBe(3)
    await harness.memory.recall({ query: 'key query', context: agentContext() })
    expect(harness.fetch.calls.at(-1)?.authorization).toBe('Bearer rotated-key')
  })

  it('keeps old embeddings on a failed rebuild and restores vector recall when reverted', async () => {
    const harness = setup()
    await seedEmbedded(harness)
    const before = await harness.settingsService.getSettings()
    const oldFingerprint = before.fingerprint
    const proposed: MemorySettings = { ...before.settings, model: 'broken-model' }
    harness.fetch.behavior.fail = (body) => body.model === 'broken-model'
    const saved = await harness.settingsService.saveSettings({
      settings: proposed,
      confirmRebuild: true
    })
    expect(saved.saved).toBe(true)
    expect(await harness.worker.runOnce(NOW)).toEqual({ processed: 0, failed: 3 })
    const failedState = await harness.settingsService.getSettings()
    expect(failedState.status).toBe('degraded')
    expect(failedState.activeIndex?.fingerprint).toBe(oldFingerprint)
    expect(failedState.embeddingCount).toBe(3)
    expect(failedState.jobs.failing).toBe(3)
    expect(failedState.degradedReason).toBe('jobs-failing')
    expect(
      harness.db.db
        .prepare('SELECT DISTINCT model FROM memory_embeddings')
        .all()
    ).toEqual([{ model: 'qwen3-embedding-8b' }])
    expect(
      (await harness.memory.recall({ query: 'one fact', context: agentContext() })).length
    ).toBeGreaterThan(0)

    harness.fetch.behavior.fail = false
    const reverted = await harness.settingsService.saveSettings({
      settings: {
        ...before.settings,
        endpoint: EMBEDDING_DEFAULTS.endpoint,
        model: EMBEDDING_DEFAULTS.model,
        dimensions: 4
      },
      confirmRebuild: true
    })
    expect(reverted.saved).toBe(true)
    if (!reverted.saved) return
    expect(reverted.state.fingerprint).toBe(oldFingerprint)
    expect(reverted.state.activeIndex?.fingerprint).toBe(oldFingerprint)
    expect(reverted.state.jobs).toEqual({ pending: 0, failing: 0 })
    expect(reverted.state.status).toBe('ready')
    harness.fetch.behavior.vectors['revert query'] = [1, 0, 0, 0]
    const hits = await harness.memory.recall({
      query: 'revert query',
      context: agentContext()
    })
    expect(hits.length).toBeGreaterThan(0)
  })

  it('needs no consent on first-time setup when no embeddings exist yet and clears stale jobs', async () => {
    const harness = setup({ envKey: null })
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'pending fact' },
      agentContext()
    )
    const state = await harness.settingsService.getSettings()
    expect(state.embeddingCount).toBe(0)
    expect(state.recordCount).toBe(1)
    expect(state.jobs.pending).toBe(1)
    const proposed: MemorySettings = {
      ...state.settings,
      endpoint: 'https://other.test/v1/embeddings',
      model: 'first-model',
      dimensions: 6
    }
    const saved = await harness.settingsService.saveSettings({
      settings: proposed,
      apiKey: 'first-key'
    })
    expect(saved.saved).toBe(true)
    if (!saved.saved) return
    expect(saved.state.settings.endpoint).toBe('https://other.test/v1/embeddings')
    expect(saved.state.keySource).toBe('stored')
    expect(saved.state.jobs.pending).toBe(1)
    const job = harness.db.db
      .prepare('SELECT fingerprint FROM memory_embedding_jobs')
      .get() as { fingerprint: string }
    expect(job.fingerprint).toBe(saved.state.fingerprint)
  })

  it('discards an in-flight embedding batch when the provider fingerprint changes', async () => {
    const harness = setup()
    await seedEmbedded(harness)
    const before = await harness.settingsService.getSettings()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    harness.fetch.behavior.gate = async (body) => {
      if (body.model === 'qwen3-embedding-8b' && body.input.includes('race fact')) {
        entered()
        await gate
      }
    }
    harness.fetch.behavior.vectors['race fact'] = [0, 0, 0, 1]
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'race fact' },
      agentContext()
    )
    const pending = harness.worker.runOnce(NOW)
    await started
    const proposed: MemorySettings = {
      ...before.settings,
      model: 'other-embed-model',
      dimensions: 8
    }
    const saved = await harness.settingsService.saveSettings({
      settings: proposed,
      confirmRebuild: true
    })
    expect(saved.saved).toBe(true)
    release()
    expect(await pending).toEqual({ processed: 0, failed: 0 })
    const state = await harness.settingsService.getSettings()
    expect(state.activeIndex?.fingerprint).toBe(before.fingerprint)
    expect(state.embeddingCount).toBe(3)
    expect(state.jobs.pending).toBe(4)
    harness.fetch.behavior.gate = undefined
    for (const [index, text] of ['one fact', 'two fact', 'three fact', 'race fact'].entries()) {
      harness.fetch.behavior.vectors[text] = (dimensions) =>
        Array.from({ length: dimensions }, (_value, at) => (at === index ? 1 : 0))
    }
    expect(await harness.worker.runOnce(NOW)).toEqual({ processed: 4, failed: 0 })
    const after = await harness.settingsService.getSettings()
    expect(after.activeIndex).toMatchObject({
      model: 'other-embed-model',
      dim: 8
    })
    expect(after.embeddingCount).toBe(4)
    expect(after.jobs).toEqual({ pending: 0, failing: 0 })
  })

  it('reconciles the active vector index after restart and clears stale vectors', async () => {
    const harness = setup()
    await expect(harness.settingsService.reconcile()).resolves.toBeUndefined()
    await seedEmbedded(harness)
    if (harness.vector.backend === 'sqlite-vec') {
      const count = (): number =>
        (
          harness.db.db.prepare('SELECT COUNT(*) AS count FROM memory_vec').get() as {
            count: number
          }
        ).count
      harness.db.db.exec('DELETE FROM memory_vec')
      expect(count()).toBe(0)
      await harness.settingsService.reconcile()
      expect(count()).toBe(3)
      harness.fetch.behavior.vectors['reconcile query'] = [1, 0, 0, 0]
      const hits = await harness.memory.recall({
        query: 'reconcile query',
        context: agentContext()
      })
      expect(hits.length).toBeGreaterThan(0)
      harness.db.db.exec('DELETE FROM memory_embeddings')
      expect(count()).toBe(3)
      await harness.settingsService.reconcile()
      expect(
        harness.db.db
          .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'memory_vec'")
          .get()
      ).toBeUndefined()
    }
  })

  it('returns allowlisted degraded codes and never leaks provider errors or credentials', async () => {
    const harness = setup()
    await harness.memory.remember(
      { scope: 'session', kind: 'fact', text: 'secret fact' },
      agentContext()
    )
    harness.db.db
      .prepare('UPDATE memory_embedding_jobs SET attempts = 1, last_error = ?')
      .run('parser error quoted super-secret-key-abc')
    const state = await harness.settingsService.getSettings()
    expect(state.status).toBe('degraded')
    expect(state.degradedReason).toBe('jobs-failing')
    expect(JSON.stringify(state)).not.toContain('super-secret-key-abc')
    const saved = await harness.settingsService.saveSettings({ apiKey: 'new-secret-key-xyz' })
    expect(saved.saved).toBe(true)
    expect(JSON.stringify(saved)).not.toContain('new-secret-key-xyz')
    expect(JSON.stringify(saved)).not.toContain('super-secret-key-abc')
    if (saved.saved) expect(saved.state.degradedReason).toBe('jobs-failing')
  })

  it('reports disabled/degraded/ready status and validates saving input', async () => {
    const harness = setup({ envKey: null })
    let state: MemorySettingsState = await harness.settingsService.getSettings()
    expect(state.status).toBe('degraded')
    expect(state.degradedReason).toBe('no-credential')
    await expect(
      harness.settingsService.saveSettings({ apiKey: 'x', clearApiKey: true })
    ).rejects.toThrow(/cannot be used together/)
    await expect(
      harness.settingsService.saveSettings({ settings: { ...state.settings, dimensions: 0 } })
    ).rejects.toThrow()
    harness.secrets.set(EMBEDDING_SECRET_KEY, 'stored')
    harness.keyResolver.invalidate()
    state = await harness.settingsService.getSettings()
    expect(state.status).toBe('ready')
    expect(state.keySource).toBe('stored')
    const cleared = await harness.settingsService.saveSettings({ clearApiKey: true })
    expect(cleared.saved).toBe(true)
    if (cleared.saved) expect(cleared.state.apiKeyConfigured).toBe(false)
    const disabled = await harness.settingsService.saveSettings({
      settings: { ...state.settings, embeddingsEnabled: false }
    })
    expect(disabled.saved).toBe(true)
    if (disabled.saved) expect(disabled.state.status).toBe('disabled')
  })
})
