import { describe, expect, it } from 'vitest'
import type { Team } from '../../shared/team-types'
import type { Bot } from '../../shared/types'
import { resolveExposure, type ExposureDirectories } from './exposures'

function bot(id: string, name: string, extra: Partial<Bot> = {}): Bot {
  return {
    id,
    name,
    color: '#22d3ee',
    createdAt: 1,
    workspace: `/tmp/${id}`,
    profile: { roleID: 'analyst', skillIDs: [] },
    ...extra
  }
}

function directories(bots: Bot[], teams: Team[]): ExposureDirectories {
  return {
    bots: {
      list: async () => bots,
      get: async (id) => bots.find((item) => item.id === id)
    },
    teams: {
      list: async () => teams,
      get: async (id) => teams.find((item) => item.id === id)
    }
  }
}

describe('A2A exposure resolution', () => {
  it('resolves an agent to one opencode participant with bot metadata and model', async () => {
    const researcher = bot('bot-1', 'Researcher', {
      model: { providerID: 'openai', id: 'gpt-5' },
      profile: {
        roleID: 'analyst',
        skillIDs: [],
        description: 'Finds evidence'
      }
    })
    const resolved = await resolveExposure(directories([researcher], []), {
      id: 'researcher',
      kind: 'agent',
      targetId: 'bot-1'
    })
    expect(resolved).toMatchObject({
      id: 'researcher',
      kind: 'agent',
      name: 'Researcher',
      description: 'Finds evidence'
    })
    expect(resolved.participants).toEqual([
      {
        name: 'Researcher',
        adapterId: 'opencode',
        model: 'openai/gpt-5',
        metadata: { botID: 'bot-1', title: 'Researcher', model: 'openai/gpt-5' }
      }
    ])
  })

  it('falls back to the bot name when no description is set', async () => {
    const resolved = await resolveExposure(directories([bot('bot-1', 'Researcher')], []), {
      id: 'researcher',
      kind: 'agent',
      targetId: 'bot-1'
    })
    expect(resolved.description).toBe('Researcher')
    expect(resolved.participants[0]?.metadata).toEqual({
      botID: 'bot-1',
      title: 'Researcher'
    })
  })

  it('resolves a team with ordered agent/opencode members and the first as coordinator', async () => {
    const team: Team = {
      id: 'team-1',
      name: 'Launch Team',
      brief: 'Writes launch copy',
      members: [
        { kind: 'opencode', id: 'writer', name: 'Writer' },
        { kind: 'agent', id: 'bot-1', name: 'Researcher' }
      ],
      createdAt: 1,
      updatedAt: 1
    }
    const resolved = await resolveExposure(
      directories([bot('bot-1', 'Researcher')], [team]),
      { id: 'launch', kind: 'team', targetId: 'team-1' }
    )
    expect(resolved.name).toBe('Launch Team')
    expect(resolved.description).toBe('Writes launch copy')
    expect(resolved.participants).toEqual([
      {
        name: 'Writer',
        adapterId: 'opencode',
        metadata: { agent: 'writer' }
      },
      {
        name: 'Researcher',
        adapterId: 'opencode',
        metadata: { botID: 'bot-1' }
      }
    ])
    expect(resolved.participants[0]?.name).toBe('Writer')
  })

  it('falls back to the team name when the brief is empty', async () => {
    const team: Team = {
      id: 'team-1',
      name: 'Launch Team',
      brief: '   ',
      members: [{ kind: 'opencode', id: 'writer', name: 'Writer' }],
      createdAt: 1,
      updatedAt: 1
    }
    const resolved = await resolveExposure(directories([], [team]), {
      id: 'launch',
      kind: 'team',
      targetId: 'team-1'
    })
    expect(resolved.description).toBe('Launch Team')
  })

  it('reports clear errors for missing agents, missing teams, empty teams and missing members', async () => {
    const emptyTeam: Team = {
      id: 'empty',
      name: 'Empty',
      brief: '',
      members: [],
      createdAt: 1,
      updatedAt: 1
    }
    const missingMember: Team = {
      id: 'broken',
      name: 'Broken',
      brief: '',
      members: [{ kind: 'agent', id: 'missing-bot', name: 'Missing' }],
      createdAt: 1,
      updatedAt: 1
    }
    const dirs = directories([], [emptyTeam, missingMember])
    await expect(
      resolveExposure(dirs, { id: 'a', kind: 'agent', targetId: 'missing-bot' })
    ).rejects.toThrow('Agent not found: missing-bot')
    await expect(
      resolveExposure(dirs, { id: 't', kind: 'team', targetId: 'missing-team' })
    ).rejects.toThrow('Team not found: missing-team')
    await expect(
      resolveExposure(dirs, { id: 'e', kind: 'team', targetId: 'empty' })
    ).rejects.toThrow('Team has no members')
    await expect(
      resolveExposure(dirs, { id: 'b', kind: 'team', targetId: 'broken' })
    ).rejects.toThrow('Agent not found: missing-bot')
  })
})
