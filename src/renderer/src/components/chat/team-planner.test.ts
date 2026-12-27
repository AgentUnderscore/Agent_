import { describe, expect, it } from 'vitest'
import type { Chat } from '../../../../shared/chat-types'
import type { Bot } from '../../../../shared/types'
import { DEVELOPMENT_PRESET_ID, botPresetID } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import { teamPlanner } from './team-planner'

const bot = (id: string, name: string, presetKey: string): Bot => ({
  id,
  name,
  color: '#111111',
  createdAt: 0,
  workspace: `/work/${id}`,
  presetID: botPresetID(DEVELOPMENT_PRESET_ID, presetKey),
  profile: { roleID: `dev-${presetKey}`, skillIDs: [] }
})

const bots = [bot('bot-builder', 'Builder', 'builder'), bot('bot-architect', 'Architect', 'architect')]

const chat = (patch: Partial<Chat> = {}): Chat => ({
  id: 'chat-1',
  name: 'Test Project',
  workspace: '/work/project',
  sessionID: 'ses_1',
  botID: 'bot-builder',
  participants: [
    { kind: 'agent', id: 'bot-builder', name: 'Builder', handle: 'builder', description: '' },
    { kind: 'agent', id: 'bot-architect', name: 'Architect', handle: 'architect', description: '' }
  ],
  createdAt: 0,
  updatedAt: 0,
  ...patch
})

const team = (patch: Partial<Team> = {}): Team => ({
  id: 'team-dev',
  name: 'Development team',
  brief: '',
  presetID: DEVELOPMENT_PRESET_ID,
  members: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch
})

describe('teamPlanner', () => {
  it('finds the preset planner for a project team chat', () => {
    const planner = teamPlanner({
      chat: chat({ projectTeamID: 'team-dev' }),
      teams: [team()],
      bots
    })
    expect(planner?.handle).toBe('architect')
  })

  it('finds the planner when the chat is scoped through its team list', () => {
    const planner = teamPlanner({
      chat: chat({ teams: [{ id: 'team-dev', name: 'Development team' }] }),
      teams: [team()],
      bots
    })
    expect(planner?.id).toBe('bot-architect')
  })

  it('returns nothing for a non-preset team or a chat with no team', () => {
    expect(
      teamPlanner({
        chat: chat({ projectTeamID: 'team-custom' }),
        teams: [team({ id: 'team-custom', presetID: undefined })],
        bots
      })
    ).toBeUndefined()
    expect(teamPlanner({ chat: chat(), teams: [team()], bots })).toBeUndefined()
  })

  it('returns nothing when the planner left the roster or the bot is gone', () => {
    expect(
      teamPlanner({
        chat: chat({ projectTeamID: 'team-dev', participants: chat().participants.slice(0, 1) }),
        teams: [team()],
        bots
      })
    ).toBeUndefined()
    expect(
      teamPlanner({
        chat: chat({ projectTeamID: 'team-dev' }),
        teams: [team()],
        bots: bots.slice(0, 1)
      })
    ).toBeUndefined()
  })
})
