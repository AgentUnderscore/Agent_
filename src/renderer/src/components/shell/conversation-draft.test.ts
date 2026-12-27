import { describe, expect, it } from 'vitest'
import type { Project } from '../../../../shared/project-types'
import type { Team } from '../../../../shared/team-types'
import type { ChatCandidate } from './chat-candidates'
import { participantEntries, projectSelection } from './conversation-draft'

const team: Team = {
  id: 'team-a',
  name: 'Launch crew',
  brief: 'Ship the page.',
  members: [
    { kind: 'agent', id: 'bot-1', name: 'Ada' },
    { kind: 'opencode', id: 'plan', name: 'Plan' }
  ],
  createdAt: 0,
  updatedAt: 0
}

const project: Project = {
  id: 'project-1',
  name: 'Site',
  folder: '/tmp/site',
  brief: '',
  participants: [
    {
      kind: 'agent',
      id: 'bot-1',
      name: 'Ada',
      handle: 'ada',
      description: 'Builds.',
      spendMode: 'paid'
    },
    {
      kind: 'opencode',
      id: 'plan',
      name: 'Plan',
      handle: 'plan',
      description: 'Plans.'
    }
  ],
  teams: [{ id: 'team-a', name: 'Launch crew' }],
  createdAt: 0,
  updatedAt: 0
}

const candidate = (key: string, kind: ChatCandidate['kind'], id: string): ChatCandidate => ({
  key,
  kind,
  id,
  name: id,
  color: '#fff'
})

describe('new-conversation draft helpers', () => {
  it('derives the project team keys and paid slots from the selected team', () => {
    const selection = projectSelection(project, [team], null)
    expect(selection.projectTeams.map((item) => item.id)).toEqual(['team-a'])
    expect(selection.projectTeam?.id).toBe('team-a')
    expect([...selection.projectKeys]).toEqual(['agent:bot-1', 'opencode:plan'])
    expect([...selection.projectPaid]).toEqual(['agent:bot-1'])
  })

  it('falls back to no team and the legacy project participants', () => {
    const legacy = { ...project, teams: undefined }
    const selection = projectSelection(legacy, [team], null)
    expect(selection.projectTeams).toEqual([])
    expect(selection.projectTeam).toBeNull()
    expect([...selection.projectKeys]).toEqual(['agent:bot-1', 'opencode:plan'])
  })

  it('lists the host first and keeps the spend slot for app agents only', () => {
    const host = candidate('agent:bot-1', 'agent', 'bot-1')
    const chosen = [host, candidate('opencode:plan', 'opencode', 'plan')]
    const entries = participantEntries(host, chosen, () => 'free')
    expect(entries).toEqual([
      { kind: 'agent', id: 'bot-1', name: 'bot-1', spendMode: 'free' },
      { kind: 'opencode', id: 'plan', name: 'plan', spendMode: undefined }
    ])
  })
})
