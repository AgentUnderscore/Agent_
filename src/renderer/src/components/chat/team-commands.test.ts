import { describe, expect, it } from 'vitest'
import type { Chat } from '../../../../shared/chat-types'
import type { Project } from '../../../../shared/project-types'
import { DEVELOPMENT_TEAM_PRESET } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import { chatTeamState, resolveTeamCommand, teamSwitchOptions } from './team-commands'

const teamA: Team = {
  id: 'team-a',
  name: 'Launch crew',
  brief: 'Ship the page.',
  members: [{ kind: 'agent', id: 'bot-1', name: 'Ada' }],
  createdAt: 0,
  updatedAt: 0
}

const teamB: Team = {
  id: 'team-b',
  name: 'Review crew',
  brief: 'Check accessibility.',
  members: [{ kind: 'opencode', id: 'plan', name: 'Plan' }],
  createdAt: 0,
  updatedAt: 0
}

const chat = (patch: Partial<Chat> = {}): Chat => ({
  id: 'chat-1',
  name: 'Chat',
  workspace: '/tmp/chat',
  sessionID: 'ses_1',
  botID: 'bot-1',
  participants: [],
  createdAt: 0,
  updatedAt: 0,
  ...patch
})

const project = (teams: Project['teams']): Project => ({
  id: 'project-1',
  name: 'Site',
  folder: '/tmp/site',
  brief: '',
  participants: [],
  teams,
  createdAt: 0,
  updatedAt: 0
})

describe('team switch options', () => {
  it('offers installed teams and uninstalled presets to a plain session', () => {
    const options = teamSwitchOptions({
      teams: [teamA],
      presets: [DEVELOPMENT_TEAM_PRESET]
    })
    expect(options.project).toBe(false)
    expect(options.teams.map((team) => team.id)).toEqual(['team-a'])
    expect(options.presets.map((preset) => preset.id)).toEqual([DEVELOPMENT_TEAM_PRESET.id])
  })

  it('hides a preset once a team was installed from it', () => {
    const installed: Team = { ...teamA, presetID: DEVELOPMENT_TEAM_PRESET.id }
    const options = teamSwitchOptions({
      teams: [installed],
      presets: [DEVELOPMENT_TEAM_PRESET]
    })
    expect(options.presets).toEqual([])
    expect(options.teams.map((team) => team.id)).toEqual(['team-a'])
  })

  it('offers a project session attached teams first, then other teams and presets', () => {
    const options = teamSwitchOptions({
      teams: [teamA, teamB],
      chat: chat({ projectID: 'project-1' }),
      project: project([{ id: 'team-b', name: 'Review crew' }]),
      presets: [DEVELOPMENT_TEAM_PRESET]
    })
    expect(options.project).toBe(true)
    expect(options.teams.map((team) => team.id)).toEqual(['team-b', 'team-a'])
    expect(options.unattachedIDs).toEqual(['team-a'])
    expect(options.presets.map((preset) => preset.id)).toEqual([DEVELOPMENT_TEAM_PRESET.id])
  })

  it('hides a preset installed as an unattached team, keeping the team to attach', () => {
    const installed: Team = { ...teamA, presetID: DEVELOPMENT_TEAM_PRESET.id }
    const options = teamSwitchOptions({
      teams: [installed],
      chat: chat({ projectID: 'project-1' }),
      project: project(undefined),
      presets: [DEVELOPMENT_TEAM_PRESET]
    })
    expect(options.teams.map((team) => team.id)).toEqual(['team-a'])
    expect(options.unattachedIDs).toEqual(['team-a'])
    expect(options.presets).toEqual([])
  })

  it('skips attached teams that no longer exist', () => {
    const options = teamSwitchOptions({
      teams: [teamA],
      chat: chat({ projectID: 'project-1' }),
      project: project([
        { id: 'gone', name: 'Gone' },
        { id: 'team-a', name: 'Launch crew' }
      ])
    })
    expect(options.teams.map((team) => team.id)).toEqual(['team-a'])
    expect(options.unattachedIDs).toEqual([])
  })

  it('offers nothing while the session project is missing', () => {
    const options = teamSwitchOptions({
      teams: [teamA],
      chat: chat({ projectID: 'project-1' }),
      presets: [DEVELOPMENT_TEAM_PRESET]
    })
    expect(options).toEqual({ teams: [], presets: [], project: true, unattachedIDs: [] })
  })
})

describe('session team state', () => {
  it('reads none, custom, a team name, and a project team name', () => {
    expect(chatTeamState(undefined)).toEqual({ kind: 'none' })
    expect(chatTeamState(chat())).toEqual({ kind: 'none' })
    expect(chatTeamState(chat({ customRoster: true, teams: [{ id: 't', name: 'Crew' }] }))).toEqual({
      kind: 'custom'
    })
    expect(chatTeamState(chat({ teams: [{ id: 't', name: 'Crew' }] }))).toEqual({
      kind: 'team',
      name: 'Crew'
    })
    expect(
      chatTeamState(chat({ projectID: 'project-1', projectTeamName: 'Launch crew', teams: [] }))
    ).toEqual({ kind: 'team', name: 'Launch crew' })
    expect(chatTeamState(chat({ projectID: 'project-1' }))).toEqual({ kind: 'none' })
  })
})

describe('resolveTeamCommand', () => {
  const options = teamSwitchOptions({
    teams: [teamA],
    presets: [DEVELOPMENT_TEAM_PRESET]
  })

  it('matches a team by id or name, case-insensitively', () => {
    expect(resolveTeamCommand('team-a', options)).toEqual({ ok: true, team: teamA })
    expect(resolveTeamCommand('  launch CREW ', options)).toEqual({ ok: true, team: teamA })
  })

  it('falls back to an uninstalled preset by id or name', () => {
    expect(resolveTeamCommand('development', options)).toEqual({
      ok: true,
      preset: DEVELOPMENT_TEAM_PRESET
    })
    expect(resolveTeamCommand('Development Team', options)).toEqual({
      ok: true,
      preset: DEVELOPMENT_TEAM_PRESET
    })
  })

  it('reports a missing name and an unknown name', () => {
    expect(resolveTeamCommand('   ', options)).toEqual({ ok: false, reason: 'missing', name: '' })
    expect(resolveTeamCommand('nope', options)).toEqual({ ok: false, reason: 'unknown', name: 'nope' })
  })
})
