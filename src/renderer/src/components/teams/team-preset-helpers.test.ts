import { describe, expect, it } from 'vitest'
import { DEVELOPMENT_TEAM_PRESET, type TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import {
  conversationPresetAction,
  conversationPresetState,
  presetApplied,
  presetDisplayName,
  presetMembersHint,
  presetMode,
  presetSummary,
  presetTeam,
  settingsPresetPendingText,
  teamLeadKey
} from './team-preset-helpers'

const team = (patch: Partial<Team> = {}): Team => ({
  id: 'team-1',
  name: 'Launch crew',
  brief: 'Ship the page.',
  members: [
    { kind: 'opencode', id: 'plan', name: 'Plan' },
    { kind: 'agent', id: 'bot-1', name: 'Ada' }
  ],
  createdAt: 0,
  updatedAt: 0,
  ...patch
})

describe('shipped preset copy', () => {
  it('renders the development preset through its localized keys', () => {
    expect(presetDisplayName(DEVELOPMENT_TEAM_PRESET)).toBe('Development team')
    expect(presetSummary(DEVELOPMENT_TEAM_PRESET)).toBe(
      'Nine agents for development, design, review, testing and documentation.'
    )
    expect(presetMembersHint(DEVELOPMENT_TEAM_PRESET)).toBe(
      'Agents: Builder, Architect, Researcher, UI Designer, UI Builder, UI Critic, Reviewer, Tester, Documentation'
    )
  })

  it('falls back to preset data for an unknown preset id', () => {
    const unknown: TeamPreset = {
      id: 'other',
      name: 'Other team',
      brief: 'First sentence. Second sentence.',
      members: [{ key: 'one', name: 'One', roleID: 'r', description: '' }]
    }
    expect(presetDisplayName(unknown)).toBe('Other team')
    expect(presetSummary(unknown)).toBe('First sentence.')
    expect(presetMembersHint(unknown)).toBe('Agents: One')
  })
})

describe('preset selection helpers', () => {
  it('matches an installed team by preset tag, not by name', () => {
    const installed = team({ presetID: DEVELOPMENT_TEAM_PRESET.id })
    expect(presetTeam([team(), installed], DEVELOPMENT_TEAM_PRESET.id)?.id).toBe('team-1')
    expect(
      presetTeam([team({ id: 'renamed', name: 'Development team' })], 'development')
    ).toBeUndefined()
  })

  it('derives applied state and conversation states from stores', () => {
    const installed = team({ presetID: DEVELOPMENT_TEAM_PRESET.id })
    expect(presetApplied([installed], DEVELOPMENT_TEAM_PRESET.id)).toBe(true)
    expect(presetApplied([], DEVELOPMENT_TEAM_PRESET.id)).toBe(false)
    expect(
      conversationPresetState({ installed: false, applied: false, pending: 'installing' })
    ).toBe('installing')
    expect(conversationPresetState({ installed: true, applied: false, pending: 'adding' })).toBe(
      'adding'
    )
    expect(conversationPresetState({ installed: true, applied: true })).toBe('added')
    expect(conversationPresetState({ installed: true, applied: false })).toBe('add')
    expect(conversationPresetState({ installed: false, applied: false })).toBe('install')
  })

  it('maps each state and pending action to its label key', () => {
    expect(conversationPresetAction('install')).toBe('sessions.new.preset.installAdd')
    expect(conversationPresetAction('add')).toBe('sessions.new.preset.add')
    expect(conversationPresetAction('added')).toBe('sessions.new.preset.added')
    expect(conversationPresetAction('installing')).toBe('teams.preset.installing')
    expect(conversationPresetAction('adding')).toBe('sessions.new.preset.adding')
    expect(settingsPresetPendingText('mode')).toBe('teams.preset.saving')
    expect(settingsPresetPendingText('install')).toBe('teams.preset.installing')
    expect(settingsPresetPendingText('reinstall')).toBe('teams.preset.reinstalling')
    expect(settingsPresetPendingText(null)).toBeNull()
  })

  it('defaults a missing install mode to on-demand and finds the first app-agent lead', () => {
    expect(presetMode({}, 'development')).toBe('on-demand')
    expect(presetMode({ development: 'pre-installed' }, 'development')).toBe('pre-installed')
    expect(teamLeadKey(team())).toBe('agent:bot-1')
    expect(
      teamLeadKey(team({ members: [{ kind: 'opencode', id: 'plan', name: 'Plan' }] }))
    ).toBeNull()
  })
})
