import { describe, expect, it } from 'vitest'
import type { Chat } from '../../shared/chat-types'
import type { AgentOption, Bot } from '../../shared/types'
import { applyAgentNames, sessionAgentNames } from './agent-names'

const assistantID = '5d2fbb91-62ee-4f06-a684-d8ad96e13e0d'

const bots = [{ id: assistantID, name: 'Assistant' }] as unknown as Bot[]

const projectChat = {
  sessionID: 'ses_1',
  botID: assistantID,
  projectID: 'project-1',
  participants: [
    {
      kind: 'agent',
      id: assistantID,
      name: 'Assistant',
      handle: assistantID,
      description: 'Personal assistant.'
    },
    {
      kind: 'opencode',
      id: 'plan',
      name: 'Plan',
      handle: 'plan',
      description: 'Reads code.'
    }
  ]
} as unknown as Chat

const catalogue: AgentOption[] = [
  { id: 'build', name: 'build', mode: 'primary' },
  { id: 'plan', name: 'plan', mode: 'primary' },
  { id: assistantID, name: assistantID, description: 'Personal assistant.', mode: 'all' }
]

describe('session agent names', () => {
  const sources = {
    bots: { list: async () => bots },
    chats: { list: async () => [projectChat] },
    projects: {
      get: async (id: string) =>
        id === 'project-1'
          ? {
              id,
              participants: [
                ...projectChat.participants,
                {
                  kind: 'agent' as const,
                  id: 'bot-2',
                  name: 'Builder',
                  handle: 'builder',
                  description: 'Builds.'
                }
              ]
            }
          : undefined
    }
  } as unknown as Parameters<typeof sessionAgentNames>[0]

  it('maps a legacy GUID handle to the bot name and keeps built-ins', async () => {
    const names = await sessionAgentNames(sources, 'ses_1')
    const named = applyAgentNames(catalogue, names)
    expect(named.map((agent) => agent.name)).toEqual(['build', 'Plan', 'Assistant'])
    expect(named[2].id).toBe(assistantID)
  })

  it('maps a project team handle and an installed bot id', async () => {
    const names = await sessionAgentNames(sources, 'ses_1')
    expect(names.get('builder')).toBe('Builder')
    expect(names.get('bot-2')).toBe('Builder')
  })

  it('falls back to bot names when the session has no chat record', async () => {
    const names = await sessionAgentNames(sources, 'ses_unknown')
    expect(names.get(assistantID)).toBe('Assistant')
  })
})
