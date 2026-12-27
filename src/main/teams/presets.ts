import { resolveInstructions } from '../../shared/agent-config'
import { TEAM_PRESETS, botPresetID, teamPreset } from '../../shared/team-presets'
import type { Team, TeamMember } from '../../shared/team-types'
import type { BotRegistry } from '../bots/registry'
import type { RoleRegistry } from '../roles/registry'
import type { SettingsService } from '../settings'
import { markPresetInstalled } from './preset-settings'
import type { TeamRegistry } from './registry'

/** What installing a shipped team preset needs. */
export interface PresetTeamDeps {
  bots: BotRegistry
  teams: TeamRegistry
  roles: RoleRegistry
  settings: SettingsService
}

/** Find or create the preset's agents, keeping the ones already tagged with its keys. */
async function presetMembers(deps: PresetTeamDeps, presetID: string): Promise<TeamMember[]> {
  const preset = teamPreset(presetID)
  if (!preset) throw new Error(`Unknown team preset: ${presetID}`)
  const existing = await deps.bots.list()
  const members: TeamMember[] = []
  for (const member of preset.members) {
    const tag = botPresetID(preset.id, member.key)
    let bot = existing.find((item) => item.presetID === tag)
    if (!bot) {
      bot = await deps.bots.create(member.name, undefined, {
        roleID: member.roleID,
        description: member.description,
        steps: member.steps,
        presetID: tag
      })
      const role = await deps.roles.get(member.roleID)
      await deps.bots.writeAgents(bot, resolveInstructions(role, [], bot.profile))
    }
    members.push({ kind: 'agent', id: bot.id, name: bot.name })
  }
  return members
}

/**
 * Install a shipped team preset on first use, or return the team already made
 * from it. Existing preset agents are reused, never duplicated.
 */
export async function ensurePresetTeam(deps: PresetTeamDeps, presetID: string): Promise<Team> {
  const preset = teamPreset(presetID)
  if (!preset) throw new Error(`Unknown team preset: ${presetID}`)
  const installed = (await deps.teams.list()).find((team) => team.presetID === preset.id)
  const team =
    installed ??
    (await deps.teams.create({
      name: preset.name,
      brief: preset.brief,
      members: await presetMembers(deps, preset.id),
      presetID: preset.id
    }))
  await markPresetInstalled(deps.settings, preset.id)
  return team
}

/**
 * Install the presets set to install at startup. The installed marker keeps a
 * team the user deleted from being recreated on the next launch.
 */
export async function installPreinstalledPresets(deps: PresetTeamDeps): Promise<void> {
  const settings = await deps.settings.read()
  for (const preset of TEAM_PRESETS) {
    if (settings.presetTeamMode?.[preset.id] !== 'pre-installed') continue
    if (settings.installedPresets?.includes(preset.id)) continue
    await ensurePresetTeam(deps, preset.id)
  }
}
