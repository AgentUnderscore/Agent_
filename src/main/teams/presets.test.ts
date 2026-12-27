import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEVELOPMENT_PRESET_ID, DEVELOPMENT_TEAM_PRESET, botPresetID } from '../../shared/team-presets'
import { BotRegistry } from '../bots/registry'
import { RoleRegistry } from '../roles/registry'
import { SettingsService } from '../settings'
import { setPresetTeamMode } from './preset-settings'
import { ensurePresetTeam, installPreinstalledPresets, type PresetTeamDeps } from './presets'
import { TeamRegistry } from './registry'

let root: string
let deps: PresetTeamDeps

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bot-factory-presets-'))
  deps = {
    bots: new BotRegistry(root),
    teams: new TeamRegistry(join(root, 'teams.json')),
    roles: new RoleRegistry(join(root, 'roles.json')),
    settings: new SettingsService(join(root, 'settings.json'))
  }
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('team presets', () => {
  it('creates the development team and its nine tagged agents on first use', async () => {
    const team = await ensurePresetTeam(deps, DEVELOPMENT_PRESET_ID)

    expect(team.name).toBe(DEVELOPMENT_TEAM_PRESET.name)
    expect(team.presetID).toBe(DEVELOPMENT_PRESET_ID)
    expect(team.brief).toBe(DEVELOPMENT_TEAM_PRESET.brief)
    expect(team.brief).toContain('In Plan mode (`/plan`)')
    expect(team.brief).toContain('@architect')
    expect(team.brief).toContain('@tester writes tests')
    expect(team.brief).toContain('@reviewer reviews the diff')
    expect(team.brief).toContain('@documentation updates README')
    expect(team.members).toHaveLength(9)
    expect(team.members.every((member) => member.kind === 'agent')).toBe(true)

    const bots = await deps.bots.list()
    expect(bots).toHaveLength(9)
    expect(bots.map((bot) => bot.name)).toEqual(DEVELOPMENT_TEAM_PRESET.members.map((m) => m.name))
    const lead = team.members[0]
    const builder = bots.find((bot) => bot.id === lead.id)
    expect(builder?.name).toBe('Builder')
    expect(builder?.profile.roleID).toBe('dev-builder')
    expect(builder?.presetID).toBe(botPresetID(DEVELOPMENT_PRESET_ID, 'builder'))
    const researcher = bots.find((bot) => bot.name === 'Researcher')
    expect(researcher?.profile.steps).toBe(40)
    expect(bots.map((bot) => bot.profile.roleID)).toEqual(
      DEVELOPMENT_TEAM_PRESET.members.map((member) => member.roleID)
    )

    const settings = await deps.settings.read()
    expect(settings.installedPresets).toContain(DEVELOPMENT_PRESET_ID)
  })

  it('returns the installed team without creating anything on a repeat call', async () => {
    const first = await ensurePresetTeam(deps, DEVELOPMENT_PRESET_ID)
    const second = await ensurePresetTeam(deps, DEVELOPMENT_PRESET_ID)

    expect(second.id).toBe(first.id)
    expect(await deps.teams.list()).toHaveLength(1)
    expect(await deps.bots.list()).toHaveLength(9)
  })

  it('reuses existing tagged agents when the team was deleted', async () => {
    const first = await ensurePresetTeam(deps, DEVELOPMENT_PRESET_ID)
    await deps.teams.remove(first.id)

    const again = await ensurePresetTeam(deps, DEVELOPMENT_PRESET_ID)
    expect(again.id).not.toBe(first.id)
    expect(again.members.map((member) => member.id)).toEqual(
      first.members.map((member) => member.id)
    )
    expect(await deps.bots.list()).toHaveLength(9)
  })

  it('rejects an unknown preset', async () => {
    await expect(ensurePresetTeam(deps, 'missing')).rejects.toThrow('Unknown team preset')
  })

  it('installs at startup only when chosen, and never recreates a deleted team', async () => {
    await installPreinstalledPresets(deps)
    expect(await deps.teams.list()).toHaveLength(0)
    expect(await deps.bots.list()).toHaveLength(0)

    await setPresetTeamMode(deps.settings, DEVELOPMENT_PRESET_ID, 'pre-installed')
    await installPreinstalledPresets(deps)
    const installed = await deps.teams.list()
    expect(installed).toHaveLength(1)
    expect(installed[0].presetID).toBe(DEVELOPMENT_PRESET_ID)

    await deps.teams.remove(installed[0].id)
    await installPreinstalledPresets(deps)
    expect(await deps.teams.list()).toHaveLength(0)
    expect(await deps.bots.list()).toHaveLength(9)
  })

  it('turning the startup mode off never deletes an installed team', async () => {
    const team = await ensurePresetTeam(deps, DEVELOPMENT_PRESET_ID)
    await setPresetTeamMode(deps.settings, DEVELOPMENT_PRESET_ID, 'pre-installed')
    await setPresetTeamMode(deps.settings, DEVELOPMENT_PRESET_ID, 'on-demand')

    expect((await deps.settings.read()).presetTeamMode?.[DEVELOPMENT_PRESET_ID]).toBe('on-demand')
    expect((await deps.teams.list()).map((item) => item.id)).toEqual([team.id])
  })
})
