import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_GLOBAL_SCOPE_ID, type MemoryContext } from '../../shared/memory'
import { HostToolRegistry } from '../harness/host-tools'
import type { OpenCodePort } from '../opencode/port'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import { createSqliteMemoryReviewStore } from '../storage/sqlite/memory-review'
import { SqliteMemoryStore } from '../storage/sqlite/memory'
import { MemoryBridge, registerMemoryHostTools } from './bridge'
import { buildMemoryTools, type MemoryToolDeps } from './bridge-tools'
import { MemoryLearningService } from './learning'
import { MemoryError, MemoryService } from './service'

const NOW = 1_800_000_000_000
const databases: AppDatabase[] = []

function setup(): {
  service: MemoryService
  depsFor: (
    contexts: Record<string, MemoryContext>,
    patch?: Partial<MemoryToolDeps['memory']>
  ) => MemoryToolDeps
} {
  const db = openAppDatabase(':memory:')
  databases.push(db)
  const store = new SqliteMemoryStore(db.db)
  const review = createSqliteMemoryReviewStore(db.db)
  const service = new MemoryService({
    store,
    now: () => NOW,
    log: () => {}
  })
  const learning = new MemoryLearningService({ store, review, memory: service, now: () => NOW })
  const depsFor: ReturnType<typeof setup>['depsFor'] = (contexts, patch) => ({
    memory: {
      remember: (input, context) => service.remember(input, context),
      recall: (input) => service.recall(input),
      ...patch
    },
    learning: {
      propose: (input, context) => learning.propose(input, context),
      recordFeedback: (input, context) => learning.recordFeedback(input, context)
    },
    context: {
      resolveSession: async (sessionID) => {
        const context = contexts[sessionID]
        if (!context) throw new Error('Unknown session')
        return context
      }
    }
  })
  return { service, depsFor }
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
})

async function call(
  tools: ClientMcpTool[],
  name: string,
  args: Record<string, unknown>,
  ctx: { sessionID?: string } = { sessionID: 's1' }
): Promise<ClientMcpToolResult> {
  const tool = tools.find((entry) => entry.name === name)
  if (!tool) throw new Error(`Missing tool ${name}`)
  return tool.handler(args, ctx)
}

function payload(result: ClientMcpToolResult): Record<string, unknown> {
  const [part] = result.content
  if (!part || part.type !== 'text') throw new Error('Expected text content')
  return JSON.parse(part.text) as Record<string, unknown>
}

const ROOM: MemoryContext = {
  principal: { kind: 'agent', id: 'researcher' },
  sessionId: 'room-session',
  roomId: 'room-1',
  agentId: 'researcher',
  origin: 'room'
}

const CHAT: MemoryContext = {
  principal: { kind: 'agent', id: 'bot-1' },
  sessionId: 's1',
  agentId: 'bot-1',
  projectId: 'p1',
  origin: 'chat'
}

describe('buildMemoryTools', () => {
  it('exposes remember, propose, recall and feedback, with no agent forget tool', () => {
    const { depsFor } = setup()
    const tools = buildMemoryTools(depsFor({ [CHAT.sessionId!]: CHAT }))
    expect(tools.map((tool) => tool.name)).toEqual([
      'memory_remember',
      'memory_propose',
      'memory_recall',
      'memory_feedback'
    ])
    expect(tools.some((tool) => tool.name.includes('forget'))).toBe(false)
    const byName = new Map(tools.map((tool) => [tool.name, tool]))
    expect(byName.get('memory_remember')?.inputSchema).toMatchObject({ required: ['text'] })
    expect(byName.get('memory_propose')?.inputSchema).toMatchObject({ required: ['text'] })
    expect(byName.get('memory_recall')?.inputSchema).toMatchObject({ required: ['query'] })
    expect(byName.get('memory_feedback')?.inputSchema).toMatchObject({
      required: ['id', 'helpful']
    })
  })

  it('defaults remember scope to room inside a room and derives ids from context', async () => {
    const { service, depsFor } = setup()
    const tools = buildMemoryTools(depsFor({ 'room-session': ROOM }))
    const result = await call(
      tools,
      'memory_remember',
      { text: '  prefer concise notes  ', kind: 'preference', expiresAt: NOW + 1000 },
      { sessionID: 'room-session' }
    )
    expect(payload(result)).toMatchObject({
      scope: 'room',
      scopeId: 'room-1',
      kind: 'preference',
      text: 'prefer concise notes',
      status: 'active',
      author: { kind: 'agent', id: 'researcher' },
      source: { kind: 'room', id: 'room-1' },
      expiresAt: NOW + 1000
    })
    expect(await service.list('room', 'room-1')).toHaveLength(1)
    expect(await service.list('session', 'room-session')).toHaveLength(0)
  })

  it('defaults remember scope to session and supports agent and project scopes', async () => {
    const { service, depsFor } = setup()
    const tools = buildMemoryTools(depsFor({ s1: CHAT }))
    const sessionRecord = payload(await call(tools, 'memory_remember', { text: 'chat note' }))
    expect(sessionRecord).toMatchObject({
      scope: 'session',
      scopeId: 's1',
      kind: 'note',
      source: { kind: 'session', id: 's1' }
    })
    const projectRecord = payload(
      await call(tools, 'memory_remember', { text: 'project fact', kind: 'fact', scope: 'project' })
    )
    expect(projectRecord).toMatchObject({ scope: 'project', scopeId: 'p1' })
    const agentRecord = payload(
      await call(tools, 'memory_remember', { text: 'agent lesson', kind: 'lesson', scope: 'agent' })
    )
    expect(agentRecord).toMatchObject({ scope: 'agent', scopeId: 'bot-1' })
    expect(await service.list('project', 'p1')).toHaveLength(1)
    expect(await service.list('agent', 'bot-1')).toHaveLength(1)
  })

  it('refuses global and unavailable scopes without writing', async () => {
    const { service, depsFor } = setup()
    const chatTools = buildMemoryTools(depsFor({ s1: CHAT }))
    await expect(
      call(chatTools, 'memory_remember', { text: 'global', scope: 'global' })
    ).rejects.toThrow(/invalid_input: Global memory can only be written by the user/)
    await expect(
      call(chatTools, 'memory_remember', { text: 'room', scope: 'room' })
    ).rejects.toThrow(/invalid_input: Room memory is only available inside a room/)
    expect(await service.list('global', DEFAULT_GLOBAL_SCOPE_ID)).toHaveLength(0)

    const noProject: MemoryContext = {
      principal: { kind: 'agent', id: 'bot-2' },
      sessionId: 's2',
      agentId: 'bot-2',
      origin: 'chat'
    }
    const sessionTools = buildMemoryTools(depsFor({ s2: noProject }))
    await expect(
      call(
        sessionTools,
        'memory_remember',
        { text: 'project', scope: 'project' },
        { sessionID: 's2' }
      )
    ).rejects.toThrow(/invalid_input: Project memory is not available in this context/)

    const bare: MemoryContext = {
      principal: { kind: 'agent', id: 's3' },
      sessionId: 's3',
      origin: 'chat'
    }
    const bareTools = buildMemoryTools(depsFor({ s3: bare }))
    await expect(
      call(bareTools, 'memory_remember', { text: 'agent', scope: 'agent' }, { sessionID: 's3' })
    ).rejects.toThrow(/invalid_input/)
  })

  it('validates remember fields and the calling session', async () => {
    const { depsFor } = setup()
    const tools = buildMemoryTools(depsFor({ s1: CHAT }))
    await expect(call(tools, 'memory_remember', { text: 'x' }, {})).rejects.toThrow(/invalid_input/)
    await expect(call(tools, 'memory_remember', { text: '' })).rejects.toThrow(/invalid_input/)
    await expect(call(tools, 'memory_remember', { text: 'x', kind: 'bogus' })).rejects.toThrow(
      /invalid_input/
    )
    await expect(call(tools, 'memory_remember', { text: 'x', scope: 'bogus' })).rejects.toThrow(
      /invalid_input/
    )
    await expect(call(tools, 'memory_remember', { text: 'x', expiresAt: -1 })).rejects.toThrow(
      /invalid_input/
    )
    await expect(call(tools, 'memory_remember', { text: 'a'.repeat(50_001) })).rejects.toThrow(
      /invalid_input/
    )
    await expect(
      call(tools, 'memory_remember', { text: 'x' }, { sessionID: 'missing' })
    ).rejects.toThrow(/failed: Unknown session/)
  })

  it('recalls across available scopes and narrows to requested scopes and limit', async () => {
    const { service, depsFor } = setup()
    await service.remember({ scope: 'session', kind: 'note', text: 'alpha session note' }, CHAT)
    await service.remember({ scope: 'project', kind: 'fact', text: 'alpha project fact' }, CHAT)
    await service.remember({ scope: 'agent', kind: 'lesson', text: 'alpha agent lesson' }, CHAT)
    const tools = buildMemoryTools(depsFor({ s1: CHAT }))

    const all = payload(await call(tools, 'memory_recall', { query: 'alpha' }))
    const hits = all.hits as Array<{ record: { scope: string; scopeId: string } }>
    expect(new Set(hits.map((hit) => hit.record.scope))).toEqual(
      new Set(['session', 'project', 'agent'])
    )
    const narrowed = payload(
      await call(tools, 'memory_recall', { query: 'alpha', scopes: ['project'], limit: 1 })
    )
    const narrowHits = narrowed.hits as Array<{ record: { scope: string; scopeId: string } }>
    expect(narrowHits).toHaveLength(1)
    expect(narrowHits[0]?.record).toMatchObject({ scope: 'project', scopeId: 'p1' })

    await expect(
      call(tools, 'memory_recall', { query: 'alpha', scopes: ['room'] })
    ).rejects.toThrow(/invalid_input/)
    await expect(call(tools, 'memory_recall', { query: 'alpha', limit: 0 })).rejects.toThrow(
      /invalid_input/
    )
    await expect(call(tools, 'memory_recall', { query: 'alpha', limit: 51 })).rejects.toThrow(
      /invalid_input/
    )
    await expect(call(tools, 'memory_recall', { query: 'alpha', scopes: [] })).rejects.toThrow(
      /invalid_input/
    )
    await expect(
      call(tools, 'memory_recall', { query: 'alpha', scopes: ['bogus'] })
    ).rejects.toThrow(/invalid_input/)
    await expect(call(tools, 'memory_recall', { query: 'x'.repeat(2_001) })).rejects.toThrow(
      /invalid_input/
    )
    await expect(call(tools, 'memory_recall', { query: 'alpha' }, {})).rejects.toThrow(
      /invalid_input/
    )
  })

  it('caps recall output so many long records cannot flood the tool result', async () => {
    const { service, depsFor } = setup()
    for (let index = 0; index < 5; index += 1) {
      await service.remember(
        { scope: 'session', kind: 'artifact', text: `many ${index} ${'z'.repeat(20_000)}` },
        CHAT
      )
    }
    const tools = buildMemoryTools(depsFor({ s1: CHAT }))
    const result = await call(tools, 'memory_recall', { query: 'many', limit: 50 })
    const hits = payload(result).hits as Array<{ record: { text: string }; truncated?: boolean }>
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.length).toBeLessThan(5)
    for (const hit of hits) {
      expect(hit.truncated).toBe(true)
      expect(hit.record.text.length).toBeLessThanOrEqual(8_012)
    }
    const [part] = result.content
    expect(part?.type === 'text' ? part.text.length : 0).toBeLessThanOrEqual(32_000)
  })

  it('bounds the serialized response for quote and newline heavy records', async () => {
    const { service, depsFor } = setup()
    const escaped = `escapes ${'"\\\n\t'.repeat(3_000)}`
    await service.remember({ scope: 'session', kind: 'artifact', text: escaped }, CHAT)
    await service.remember(
      { scope: 'session', kind: 'artifact', text: `escapes second ${escaped}` },
      CHAT
    )
    const tools = buildMemoryTools(depsFor({ s1: CHAT }))
    const result = await call(tools, 'memory_recall', { query: 'escapes', limit: 50 })
    const [part] = result.content
    expect(part?.type).toBe('text')
    const raw = part?.type === 'text' ? part.text : ''
    expect(raw.length).toBeGreaterThan(0)
    expect(raw.length).toBeLessThanOrEqual(32_000)
    const hits = (JSON.parse(raw) as { hits: Array<{ record: { text: string } }> }).hits
    expect(hits.length).toBeGreaterThan(0)
    for (const hit of hits) expect(hit.record.text).toContain('escapes')
  })

  it('proposes candidates with context defaults and hides them from recall until promoted', async () => {
    const { service, depsFor } = setup()
    const tools = buildMemoryTools(depsFor({ 'room-session': ROOM, s1: CHAT }))
    const roomCandidate = payload(
      await call(
        tools,
        'memory_propose',
        { text: 'candidate lesson', kind: 'lesson', confidence: 0.7 },
        { sessionID: 'room-session' }
      )
    )
    expect(roomCandidate).toMatchObject({
      scope: 'room',
      scopeId: 'room-1',
      status: 'proposed',
      confidence: 0.7,
      source: { kind: 'room', id: 'room-1' }
    })
    const chatCandidate = payload(
      await call(tools, 'memory_propose', { text: 'chat candidate' }, { sessionID: 's1' })
    )
    expect(chatCandidate).toMatchObject({
      scope: 'session',
      scopeId: 's1',
      status: 'proposed',
      confidence: 0.5,
      source: { kind: 'session', id: 's1' }
    })
    expect(
      payload(
        await call(tools, 'memory_recall', { query: 'candidate' }, { sessionID: 'room-session' })
      ).hits
    ).toEqual([])
    await service.promote(String(roomCandidate.id), {
      principal: { kind: 'user', id: 'local' },
      origin: 'ui'
    })
    const hits = payload(
      await call(
        tools,
        'memory_recall',
        { query: 'candidate lesson' },
        { sessionID: 'room-session' }
      )
    ).hits as Array<{ record: { id: string } }>
    expect(hits.map((hit) => hit.record.id)).toEqual([roomCandidate.id])
  })

  it('refuses global proposals and validates candidate fields', async () => {
    const { service, depsFor } = setup()
    const tools = buildMemoryTools(depsFor({ s1: CHAT }))
    await expect(
      call(tools, 'memory_propose', { text: 'global', scope: 'global' })
    ).rejects.toThrow(/invalid_input: Global memory can only be written by the user/)
    await expect(call(tools, 'memory_propose', { text: 'x', confidence: 1.5 })).rejects.toThrow(
      /invalid_input/
    )
    await expect(call(tools, 'memory_propose', { text: 'x' }, {})).rejects.toThrow(/invalid_input/)
    await expect(
      call(tools, 'memory_propose', { text: 'x', supersedes: 'missing' })
    ).rejects.toThrow(/invalid_input: Superseded memory record not found/)
    expect(await service.list('session', 's1')).toEqual([])
  })

  it('records usefulness feedback for visible memory records', async () => {
    const { service, depsFor } = setup()
    const record = await service.remember(
      { scope: 'session', kind: 'note', text: 'useful fact' },
      CHAT
    )
    const tools = buildMemoryTools(depsFor({ s1: CHAT }))
    const updated = payload(await call(tools, 'memory_feedback', { id: record.id, helpful: true }))
    expect(updated.metadata).toEqual({
      feedback: { helpful: 1, unhelpful: 0, lastAt: NOW }
    })
    const candidate = await service.remember(
      { scope: 'session', kind: 'note', text: 'proposed fact', status: 'proposed' },
      CHAT
    )
    await expect(
      call(tools, 'memory_feedback', { id: candidate.id, helpful: true })
    ).rejects.toThrow(/invalid_input: Only active memory records can receive feedback/)
    await expect(call(tools, 'memory_feedback', { id: record.id })).rejects.toThrow(/invalid_input/)
    await expect(
      call(tools, 'memory_feedback', { id: record.id, helpful: true }, {})
    ).rejects.toThrow(/invalid_input/)
  })

  it('maps service validation failures to invalid_input and other faults to failed', async () => {
    const { depsFor } = setup()
    const validation = buildMemoryTools(
      depsFor(
        { s1: CHAT },
        {
          remember: async () => {
            throw new MemoryError('nope')
          }
        }
      )
    )
    await expect(call(validation, 'memory_remember', { text: 'x' })).rejects.toThrow(
      /invalid_input: nope/
    )
    const internal = buildMemoryTools(
      depsFor(
        { s1: CHAT },
        {
          recall: async () => {
            throw new Error('database locked')
          }
        }
      )
    )
    await expect(call(internal, 'memory_recall', { query: 'x' })).rejects.toThrow(
      /failed: database locked/
    )
  })
})

describe('MemoryBridge and host tools', () => {
  it('registers remember/recall under the memory client-MCP name', async () => {
    const { depsFor } = setup()
    const close = vi.fn(async () => {})
    const clientMcp = vi.fn(async () => ({ close }))
    const port = { clientMcp } as unknown as OpenCodePort
    const bridge = new MemoryBridge(port, depsFor({ [CHAT.sessionId!]: CHAT }))
    await bridge.ensure('/workspace/chat')
    const [name, tools] = clientMcp.mock.calls[0] as unknown as [string, ClientMcpTool[]]
    expect(name).toBe('memory')
    expect(tools.map((tool) => tool.name)).toEqual([
      'memory_remember',
      'memory_propose',
      'memory_recall',
      'memory_feedback'
    ])
    await bridge.close()
    expect(close).toHaveBeenCalled()
  })

  it('registers the memory source with the host tool registry for Claude/ACP rooms', () => {
    const { depsFor } = setup()
    const registry = new HostToolRegistry()
    registerMemoryHostTools(registry, depsFor({ s1: CHAT }))
    expect(registry.has('memory')).toBe(true)
    expect(registry.list().map((source) => source.name)).toContain('memory')
    expect(
      registry
        .list()
        .find((source) => source.name === 'memory')
        ?.tools.map((tool) => tool.name)
    ).toEqual(['memory_remember', 'memory_propose', 'memory_recall', 'memory_feedback'])
  })
})
