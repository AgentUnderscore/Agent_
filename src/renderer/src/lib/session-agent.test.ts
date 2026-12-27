import { describe, expect, it } from 'vitest'
import type { AgentOption, ChatTurn, SessionSummary } from '../../../shared/types'
import { agentDisplayName, currentAgentID, lastTurnAgent } from './session-agent'

const agents: AgentOption[] = [
  { id: 'build', name: 'Build', mode: 'primary' },
  { id: 'plan', name: 'Plan', mode: 'primary' }
]

const session = (agent?: string): SessionSummary => ({
  id: 'ses_1',
  botID: 'bot_1',
  title: 'Chat',
  createdAt: 0,
  updatedAt: 0,
  agent
})

const assistant = (agent: string): ChatTurn => ({
  id: `m_${agent}`,
  role: 'assistant',
  createdAt: 0,
  parts: [],
  agent
})

describe('current session agent', () => {
  it('prefers the store override, then the remembered choice, then the last reply, then the default', () => {
    const turns = [assistant('plan')]
    expect(
      currentAgentID({ session: session('assistant'), remembered: 'plan', turns, agents })
    ).toBe('assistant')
    expect(currentAgentID({ session: session(), remembered: 'plan', turns, agents })).toBe('plan')
    expect(currentAgentID({ session: session(), turns, agents })).toBe('plan')
    expect(currentAgentID({ session: session(), agents })).toBe('build')
    expect(currentAgentID({ agents: [] })).toBeUndefined()
  })

  it('reads the last assistant turn that names an agent', () => {
    const turns: ChatTurn[] = [
      assistant('build'),
      { id: 'u', role: 'user', createdAt: 0, parts: [] },
      assistant('plan')
    ]
    expect(lastTurnAgent(turns)).toBe('plan')
    expect(lastTurnAgent([])).toBeUndefined()
  })

  it('names an agent from the catalogue, falling back to its id', () => {
    expect(agentDisplayName('PLAN', agents)).toBe('Plan')
    expect(agentDisplayName('architect', agents)).toBe('architect')
    expect(agentDisplayName(undefined, agents)).toBe('')
  })
})
