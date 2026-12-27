import { describe, expect, it } from 'vitest'
import type { ChatParticipant } from '../../../../shared/chat-types'
import type { AgentOption } from '../../../../shared/types'
import {
  agentNameToken,
  applyAgentName,
  applyMention,
  applyToken,
  inlineToken,
  matchAgents,
  matchMentions,
  matchSessions,
  mentionToken
} from './mention'
import type { SessionCandidate } from './session-candidates'

const ADA: ChatParticipant = {
  kind: 'agent',
  id: 'bot-1',
  name: 'Ada Lovelace',
  handle: 'ada-lovelace',
  description: ''
}

const PLAN: ChatParticipant = {
  kind: 'opencode',
  id: 'plan',
  name: 'Plan',
  handle: 'plan',
  description: ''
}

describe('agent name completion after /agent', () => {
  const AGENTS: AgentOption[] = [
    { id: 'build', name: 'Build', mode: 'primary' },
    { id: 'ui-designer', name: 'UI Designer', mode: 'all' },
    { id: 'architect', name: 'Architect', mode: 'all' }
  ]

  it('finds the name token only after a leading /agent', () => {
    expect(agentNameToken('/agent bui', 10)).toEqual({ start: 7, end: 10, query: 'bui' })
    expect(agentNameToken('/agent ', 7)).toEqual({ start: 7, end: 7, query: '' })
    expect(agentNameToken('/agent', 6)).toBeNull()
    expect(agentNameToken('/agent build do it', 18)).toBeNull()
    expect(agentNameToken('hi /agent bui', 14)).toBeNull()
    expect(agentNameToken('/agent bui plan', 10)).toEqual({ start: 7, end: 10, query: 'bui' })
  })

  it('replaces the name token with the agent id and one trailing space', () => {
    const token = { start: 7, end: 10, query: 'bui' }
    expect(applyAgentName('/agent bui plan it', token, 'build')).toEqual({
      text: '/agent build plan it',
      caret: 13
    })
    expect(applyAgentName('/agent bui', token, 'build')).toEqual({
      text: '/agent build ',
      caret: 13
    })
  })

  it('matches agents by id prefix first, then name', () => {
    expect(matchAgents(AGENTS, 'bui').map((agent) => agent.id)).toEqual(['build'])
    expect(matchAgents(AGENTS, 'design').map((agent) => agent.id)).toEqual(['ui-designer'])
    expect(matchAgents(AGENTS, '').map((agent) => agent.id)).toEqual([
      'build',
      'ui-designer',
      'architect'
    ])
  })
})

describe('mention completion', () => {
  it('finds a token only when @ opens the word', () => {
    expect(mentionToken('hello @as', 9)).toEqual({
      sigil: '@',
      start: 6,
      end: 9,
      query: 'as'
    })
    expect(mentionToken('hello @', 7)).toEqual({ sigil: '@', start: 6, end: 7, query: '' })
    expect(mentionToken('@ada', 4)).toEqual({ sigil: '@', start: 0, end: 4, query: 'ada' })
    expect(mentionToken('mail me@example', 15)).toBeNull()
    expect(mentionToken('hello @ada,', 11)).toBeNull()
    expect(mentionToken('hello @ada', 0)).toBeNull()
  })

  it('ends the token at the next whitespace so a pick replaces the whole word', () => {
    expect(mentionToken('hi @ada there', 6)).toEqual({
      sigil: '@',
      start: 3,
      end: 7,
      query: 'ad'
    })
  })

  it('replaces the token and leaves one trailing space', () => {
    const token = { sigil: '@' as const, start: 3, end: 6, query: 'ad' }
    expect(applyMention('hi @ad there', token, 'ada')).toEqual({
      text: 'hi @ada there',
      caret: 8
    })
    expect(applyMention('hi @ad', token, 'ada')).toEqual({ text: 'hi @ada ', caret: 8 })
  })

  it('matches handles first, then names, case-insensitively', () => {
    const all = [ADA, PLAN]
    expect(matchMentions(all, 'ada').map((item) => item.handle)).toEqual(['ada-lovelace'])
    expect(matchMentions(all, 'love').map((item) => item.handle)).toEqual(['ada-lovelace'])
    expect(matchMentions(all, '').map((item) => item.handle)).toEqual(['ada-lovelace', 'plan'])
  })
})

const SESSIONS: SessionCandidate[] = [
  {
    key: 'session:1',
    id: 'ses_1',
    title: 'Anti-slop maintainer',
    handle: 'anti-slop-maintainer',
    project: 'kit'
  },
  { key: 'session:2', id: 'ses_2', title: 'Agent_', handle: 'agent', project: 'app' }
]

describe('session completion', () => {
  it('finds a # token only when the sigil opens the word', () => {
    expect(inlineToken('hi #ant', 7)).toEqual({ sigil: '#', start: 3, end: 7, query: 'ant' })
    expect(inlineToken('hi #', 4)).toEqual({ sigil: '#', start: 3, end: 4, query: '' })
    expect(inlineToken('issue #41', 9)).toEqual({ sigil: '#', start: 6, end: 9, query: '41' })
    expect(inlineToken('foo#bar', 7)).toBeNull()
  })

  it('only completes the sigils it is asked for', () => {
    expect(inlineToken('hi #ant', 7, ['@'])).toBeNull()
    expect(inlineToken('hi @ada', 7, ['#'])).toBeNull()
  })

  it('finds a / token for a command', () => {
    expect(inlineToken('/te', 3)).toEqual({ sigil: '/', start: 0, end: 3, query: 'te' })
    expect(applyToken('/te', { sigil: '/', start: 0, end: 3, query: 'te' }, 'tell')).toEqual({
      text: '/tell ',
      caret: 6
    })
  })

  it('inserts the matching sigil', () => {
    const token = { sigil: '#' as const, start: 3, end: 7, query: 'ant' }
    expect(applyToken('hi #ant there', token, 'anti-slop')).toEqual({
      text: 'hi #anti-slop there',
      caret: 14
    })
    expect(applyToken('hi #ant', token, 'anti-slop')).toEqual({
      text: 'hi #anti-slop ',
      caret: 14
    })
  })

  it('lists every session on an empty query, and nothing when the query misses', () => {
    expect(matchSessions(SESSIONS, 'anti').map((item) => item.handle)).toEqual([
      'anti-slop-maintainer'
    ])
    expect(matchSessions(SESSIONS, 'maintainer').map((item) => item.handle)).toEqual([
      'anti-slop-maintainer'
    ])
    expect(matchSessions(SESSIONS, '').map((item) => item.handle)).toEqual([
      'anti-slop-maintainer',
      'agent'
    ])
    expect(matchSessions(SESSIONS, 'zzz')).toEqual([])
  })
})
