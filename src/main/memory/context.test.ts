import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_GLOBAL_SCOPE_ID, type MemoryContext } from '../../shared/memory'
import {
  folderProjectMatcher,
  LOCAL_USER_MEMORY_ID,
  MemoryContextResolver,
  uiMemoryContext
} from './context'
import { MEMORY_SESSION_LINKS_MAX, MemorySessionLinks } from './session-links'

describe('MemorySessionLinks', () => {
  it('stores, refreshes and deletes one session link', () => {
    const links = new MemorySessionLinks()
    links.set('s1', { botID: 'bot-1' })
    expect(links.get('s1')).toEqual({ botID: 'bot-1' })
    links.set('s1', { botID: 'bot-2', projectID: 'p1' })
    expect(links.get('s1')).toEqual({ botID: 'bot-2', projectID: 'p1' })
    links.delete('s1')
    expect(links.get('s1')).toBeUndefined()
  })

  it('evicts the oldest link beyond its cap and prunes retired sessions', () => {
    const links = new MemorySessionLinks(2)
    links.set('s1', { botID: 'b1' })
    links.set('s2', { botID: 'b2' })
    links.set('s3', { botID: 'b3' })
    expect(links.get('s1')).toBeUndefined()
    expect(links.get('s2')).toEqual({ botID: 'b2' })
    expect(links.get('s3')).toEqual({ botID: 'b3' })
    links.prune(['s2', 'missing'])
    expect(links.get('s2')).toBeUndefined()
    expect(links.get('s3')).toEqual({ botID: 'b3' })
    links.clear()
    expect(links.get('s3')).toBeUndefined()
    expect(MEMORY_SESSION_LINKS_MAX).toBeGreaterThan(0)
  })
})

describe('MemoryContextResolver', () => {
  it('resolves a room participant with its matched project scope', async () => {
    const links = new MemorySessionLinks()
    links.set('room-session', { botID: 'ignored-bot' })
    const projectForFolder = vi.fn(async () => 'project-1')
    const resolver = new MemoryContextResolver({
      links,
      resolveParticipant: (sessionID) =>
        sessionID === 'room-session'
          ? { roomId: 'room-1', handle: 'researcher', projectFolder: '/work/project' }
          : null,
      projectForFolder
    })
    await expect(resolver.resolveSession('room-session')).resolves.toEqual({
      principal: { kind: 'agent', id: 'researcher' },
      sessionId: 'room-session',
      roomId: 'room-1',
      agentId: 'room:room-1:researcher',
      projectId: 'project-1',
      origin: 'room'
    } satisfies MemoryContext)
    expect(projectForFolder).toHaveBeenCalledWith('/work/project')
  })

  it('leaves project scope off a room without a matched folder and survives lookup failure', async () => {
    const resolver = new MemoryContextResolver({
      resolveParticipant: () => ({ roomId: 'room-2', handle: 'planner' }),
      projectForFolder: async () => {
        throw new Error('projects unavailable')
      }
    })
    const context = await resolver.resolveSession('s')
    expect(context).toMatchObject({ roomId: 'room-2', origin: 'room' })
    expect(context.projectId).toBeUndefined()
  })

  it('prefers a scheduler link over a durable chat link', async () => {
    const links = new MemorySessionLinks()
    links.set('scheduled-session', { botID: 'bot-schedule', projectID: 'project-2' })
    const chatForSession = vi.fn(async () => ({ botID: 'bot-chat', projectID: 'project-chat' }))
    const resolver = new MemoryContextResolver({ links, chatForSession })
    await expect(resolver.resolveSession('scheduled-session')).resolves.toEqual({
      principal: { kind: 'agent', id: 'bot-schedule' },
      sessionId: 'scheduled-session',
      agentId: 'bot-schedule',
      projectId: 'project-2',
      origin: 'schedule'
    } satisfies MemoryContext)
    expect(chatForSession).not.toHaveBeenCalled()
  })

  it('resolves a chat session with its bot and project, then falls back to plain sessions', async () => {
    const resolver = new MemoryContextResolver({
      chatForSession: async (id) =>
        id === 'chat-session' ? { botID: 'bot-chat', projectID: 'project-chat' } : null,
      agentForSession: async (id) => (id === 'plain-session' ? 'bot-plain' : null)
    })
    await expect(resolver.resolveSession('chat-session')).resolves.toEqual({
      principal: { kind: 'agent', id: 'bot-chat' },
      sessionId: 'chat-session',
      agentId: 'bot-chat',
      projectId: 'project-chat',
      origin: 'chat'
    } satisfies MemoryContext)
    await expect(resolver.resolveSession('plain-session')).resolves.toEqual({
      principal: { kind: 'agent', id: 'bot-plain' },
      sessionId: 'plain-session',
      agentId: 'bot-plain',
      origin: 'chat'
    } satisfies MemoryContext)
    await expect(resolver.resolveSession('unknown-session')).resolves.toEqual({
      principal: { kind: 'agent', id: 'unknown-session' },
      sessionId: 'unknown-session',
      origin: 'chat'
    } satisfies MemoryContext)
  })

  it('treats lookup failures as missing fallbacks instead of throwing', async () => {
    const resolver = new MemoryContextResolver({
      chatForSession: async () => {
        throw new Error('chats unavailable')
      },
      agentForSession: async () => {
        throw new Error('sessions unavailable')
      }
    })
    await expect(resolver.resolveSession('s1')).resolves.toEqual({
      principal: { kind: 'agent', id: 's1' },
      sessionId: 's1',
      origin: 'chat'
    } satisfies MemoryContext)
  })

  it('builds the UI user context and the folder project matcher', async () => {
    expect(uiMemoryContext()).toEqual({
      principal: { kind: 'user', id: LOCAL_USER_MEMORY_ID },
      globalScopeId: DEFAULT_GLOBAL_SCOPE_ID,
      origin: 'ui'
    })
    const folder = join(process.cwd(), 'project')
    const match = folderProjectMatcher({
      list: async () => [{ id: 'p1', folder: join(process.cwd(), '.', 'project') }]
    })
    await expect(match(folder)).resolves.toBe('p1')
    await expect(match(join(process.cwd(), 'other'))).resolves.toBeNull()
  })
})
