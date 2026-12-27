import { describe, expect, it } from 'vitest'
import type { UpdateChatParticipantsInput } from '../../shared/chat-contracts'
import type { Chat, ChatParticipant } from '../../shared/chat-types'
import type { Settings } from '../../shared/settings'
import type { Bot, ModelRef } from '../../shared/types'
import type { SessionInfo } from '../opencode/port'
import { PaidFallback, type PaidFallbackDeps } from './paid-fallback'

const freeA: ModelRef = { providerID: 'free', id: 'a' }
const freeB: ModelRef = { providerID: 'free', id: 'b' }
const paidP: ModelRef = { providerID: 'paid', id: 'p' }
const paidQ: ModelRef = { providerID: 'paid', id: 'q' }

function bot(id: string, name: string, free: ModelRef, paid?: ModelRef): Bot {
  return {
    id,
    name,
    color: '#000000',
    createdAt: 0,
    workspace: `/tmp/${id}`,
    profile: {
      roleID: 'coder',
      skillIDs: [],
      freeModel: free,
      ...(paid ? { paidModel: paid } : {})
    }
  }
}

function participant(
  id: string,
  name: string,
  handle: string,
  spendMode: 'free' | 'paid' = 'free',
  model?: ModelRef
): ChatParticipant {
  return {
    kind: 'agent',
    id,
    name,
    handle,
    description: `${name} works.`,
    spendMode,
    ...(model ? { model } : {})
  }
}

function chatOf(participants: ChatParticipant[], patch: Partial<Chat> = {}): Chat {
  return {
    id: 'chat-1',
    name: 'Test Project',
    workspace: '/tmp/project',
    sessionID: 'ses_main',
    botID: 'bot-1',
    participants,
    createdAt: 0,
    updatedAt: 0,
    ...patch
  }
}

function settingsOf(patch: Partial<Settings> = {}): Settings {
  return {
    version: 1,
    modules: {},
    showOpenCodeAgents: true,
    disabledAvatarPacks: [],
    defaultAvatarBackground: null,
    defaultSpendMode: 'free',
    autoPaidFallback: true,
    mcpServers: [],
    mcpDisabled: [],
    ...patch
  }
}

function harness(input: {
  chat?: Chat
  bots?: Bot[]
  settings?: Settings
  sessions?: Record<string, SessionInfo>
  projects?: PaidFallbackDeps['projects']
}): {
  fallback: PaidFallback
  updates: UpdateChatParticipantsInput[]
  models: Array<{ sessionID: string; model: ModelRef }>
  prompts: Array<{ sessionID: string; text: string }>
  notices: string[]
  changed: () => number
  chat: () => Chat | undefined
} {
  const updates: UpdateChatParticipantsInput[] = []
  const models: Array<{ sessionID: string; model: ModelRef }> = []
  const prompts: Array<{ sessionID: string; text: string }> = []
  const notices: string[] = []
  let changed = 0
  let chat = input.chat
  const sessions = input.sessions ?? {
    ses_main: { id: 'ses_main', agent: 'build', model: freeA, directory: '/tmp/project' }
  }
  const deps: PaidFallbackDeps = {
    bots: { list: async () => input.bots ?? [] },
    chats: { list: async () => (chat ? [chat] : []) },
    projects: input.projects,
    settings: { read: async () => input.settings ?? settingsOf() },
    port: {
      sessionInfo: async (id) => sessions[id] ?? null,
      setModel: async (sessionID, model) => {
        models.push({ sessionID, model })
      },
      prompt: async (sessionID, text) => {
        prompts.push({ sessionID, text })
      }
    },
    updateParticipants: async (update) => {
      updates.push(update)
      if (!chat) throw new Error('no chat')
      const byKey = new Map(
        update.participants.map((item) => [`${item.kind}:${item.id}`, item])
      )
      chat = {
        ...chat,
        participants: chat.participants.map((item) => {
          const next = byKey.get(`${item.kind}:${item.id}`)
          if (!next) return item
          const rest = { ...item }
          delete rest.model
          return next.spendMode === 'paid'
            ? { ...rest, spendMode: 'paid' as const }
            : { ...item, spendMode: next.spendMode ?? item.spendMode }
        })
      }
      return chat
    },
    notify: (message) => notices.push(message),
    changed: () => {
      changed += 1
    },
    settle: async () => undefined
  }
  return {
    fallback: new PaidFallback(deps),
    updates,
    models,
    prompts,
    notices,
    changed: () => changed,
    chat: () => chat
  }
}

describe('PaidFallback', () => {
  const builder = bot('bot-1', 'Builder', freeA, paidP)
  const tester = bot('bot-2', 'Tester', freeA, paidP)
  const reviewer = bot('bot-3', 'Reviewer', freeB, paidQ)
  const chat = chatOf([
    participant('bot-1', 'Builder', 'builder'),
    participant('bot-2', 'Tester', 'tester'),
    participant('bot-3', 'Reviewer', 'reviewer')
  ])

  it('switches free agents sharing the failed model, updates the session model and retries', async () => {
    const h = harness({ chat, bots: [builder, tester, reviewer] })

    const recovered = await h.fallback.recover('ses_main')

    expect(recovered).toBe(true)
    expect(h.updates).toHaveLength(1)
    const entries = h.updates[0].participants
    expect(entries.map((item) => [item.name, item.spendMode])).toEqual([
      ['Builder', 'paid'],
      ['Tester', 'paid'],
      ['Reviewer', 'free']
    ])
    expect(entries[0].model).toBeUndefined()
    expect(h.models).toEqual([{ sessionID: 'ses_main', model: paidP }])
    expect(h.prompts).toHaveLength(1)
    expect(h.prompts[0].sessionID).toBe('ses_main')
    expect(h.prompts[0].text).toContain('paid models')
    expect(h.notices[0]).toContain('Builder, Tester')
    expect(h.changed()).toBe(1)
    expect(h.chat()?.participants.map((item) => item.spendMode)).toEqual(['paid', 'paid', 'free'])
  })

  it('does nothing while the opt-in setting is off', async () => {
    const h = harness({
      chat,
      bots: [builder, tester, reviewer],
      settings: settingsOf({ autoPaidFallback: false })
    })

    expect(await h.fallback.recover('ses_main')).toBe(false)
    expect(h.updates).toEqual([])
    expect(h.models).toEqual([])
    expect(h.prompts).toEqual([])
  })

  it('does nothing when no paid model is configured', async () => {
    const noPaid = bot('bot-1', 'Builder', freeA)
    const solo = chatOf([participant('bot-1', 'Builder', 'builder')])
    const h = harness({ chat: solo, bots: [noPaid], settings: settingsOf({ defaultPaidModel: freeA }) })

    expect(await h.fallback.recover('ses_main')).toBe(false)
    expect(h.updates).toEqual([])
    expect(h.models).toEqual([])
  })

  it('switches a participant named by the failed session agent', async () => {
    const h = harness({
      chat,
      bots: [builder, tester, reviewer],
      sessions: {
        ses_main: { id: 'ses_main', agent: 'reviewer', model: freeB, directory: '/tmp/project' }
      }
    })

    expect(await h.fallback.recover('ses_main')).toBe(true)
    expect(h.updates[0].participants.map((item) => [item.name, item.spendMode])).toEqual([
      ['Builder', 'free'],
      ['Tester', 'free'],
      ['Reviewer', 'paid']
    ])
    expect(h.models).toEqual([{ sessionID: 'ses_main', model: paidQ }])
  })

  it('waits for the running parent before continuing after a team member fails', async () => {
    const h = harness({
      chat,
      bots: [builder, tester, reviewer],
      sessions: {
        ses_main: { id: 'ses_main', agent: 'build', model: freeA, directory: '/tmp/project' },
        ses_child: {
          id: 'ses_child',
          parentID: 'ses_main',
          agent: 'tester',
          model: freeA,
          directory: '/tmp/project'
        }
      }
    })
    h.fallback.observe({ type: 'run.status', sessionID: 'ses_main', status: 'running' })

    expect(await h.fallback.recover('ses_child')).toBe(true)
    expect(h.prompts).toEqual([])
    expect(h.updates[0].participants.map((item) => item.spendMode)).toEqual(['paid', 'paid', 'free'])
    expect(h.models).toEqual([{ sessionID: 'ses_main', model: paidP }])

    h.fallback.observe({ type: 'run.status', sessionID: 'ses_main', status: 'succeeded' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(h.prompts).toHaveLength(1)
    expect(h.prompts[0].sessionID).toBe('ses_main')
  })

  it('does not switch the parent session model for an unrelated child failure', async () => {
    const paidHost = chatOf([
      participant('bot-1', 'Builder', 'builder', 'paid', paidP),
      participant('bot-2', 'Tester', 'tester')
    ])
    const h = harness({
      chat: paidHost,
      bots: [builder, tester, reviewer],
      sessions: {
        ses_main: { id: 'ses_main', agent: 'build', model: paidP, directory: '/tmp/project' },
        ses_child: {
          id: 'ses_child',
          parentID: 'ses_main',
          agent: 'tester',
          model: freeB,
          directory: '/tmp/project'
        }
      }
    })

    expect(await h.fallback.recover('ses_child')).toBe(true)
    expect(h.updates[0].participants.map((item) => [item.name, item.spendMode])).toEqual([
      ['Builder', 'paid'],
      ['Tester', 'paid']
    ])
    expect(h.models).toEqual([])
  })

  it('treats free agents with no configured free model as sharing the default', async () => {
    const defaultOnly = { ...builder, profile: { ...builder.profile, freeModel: undefined } }
    const second = { ...tester, profile: { ...tester.profile, freeModel: undefined } }
    const h = harness({
      chat: chatOf([
        participant('bot-1', 'Builder', 'builder'),
        participant('bot-2', 'Tester', 'tester')
      ]),
      bots: [defaultOnly, second],
      sessions: {
        ses_main: { id: 'ses_main', agent: 'build', model: freeA, directory: '/tmp/project' }
      }
    })

    expect(await h.fallback.recover('ses_main')).toBe(true)
    expect(h.updates[0].participants.map((item) => [item.name, item.spendMode])).toEqual([
      ['Builder', 'paid'],
      ['Tester', 'paid']
    ])
  })

  it('switches a plain session model to paid and continues', async () => {
    const h = harness({
      bots: [{ ...builder, workspace: '/tmp/plain' }],
      sessions: {
        ses_plain: { id: 'ses_plain', model: freeA, directory: '/tmp/plain' }
      }
    })

    expect(await h.fallback.recover('ses_plain')).toBe(true)
    expect(h.models).toEqual([{ sessionID: 'ses_plain', model: paidP }])
    expect(h.prompts[0].sessionID).toBe('ses_plain')
    expect(h.notices[0]).toContain('Builder')
  })

  it('records the paid switch on the project roster', async () => {
    let roster: ChatParticipant[] = [
      participant('bot-1', 'Builder', 'builder'),
      participant('bot-2', 'Tester', 'tester')
    ]
    const projectChat = chatOf(
      [participant('bot-1', 'Builder', 'builder'), participant('bot-2', 'Tester', 'tester')],
      { projectID: 'project-1' }
    )
    const h = harness({
      chat: projectChat,
      bots: [builder, tester],
      projects: {
        get: async () => ({
          id: 'project-1',
          name: 'Site',
          folder: '/tmp/project',
          brief: '',
          participants: roster,
          createdAt: 0,
          updatedAt: 0
        }),
        setRoster: async (_id, participants) => {
          roster = participants
          return {
            id: 'project-1',
            name: 'Site',
            folder: '/tmp/project',
            brief: '',
            participants: roster,
            createdAt: 0,
            updatedAt: 0
          }
        }
      }
    })

    expect(await h.fallback.recover('ses_main')).toBe(true)
    expect(roster.map((item) => [item.name, item.spendMode])).toEqual([
      ['Builder', 'paid'],
      ['Tester', 'paid']
    ])
  })
})
