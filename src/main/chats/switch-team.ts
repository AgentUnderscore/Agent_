import type { SwitchTeamInput } from '../../shared/chat-contracts'
import type { Chat, ChatTeamRef } from '../../shared/chat-types'
import type { Team, TeamMember } from '../../shared/team-types'
import type { Bot } from '../../shared/types'
import type { BotRegistry } from '../bots/registry'
import type { OpenCodePort } from '../opencode/port'
import { teamInstruction, writeProjectConfig } from '../projects/config'
import type { ProjectRegistry } from '../projects/registry'
import type { RoleRegistry } from '../roles/registry'
import type { SettingsService } from '../settings'
import type { TeamRegistry } from '../teams/registry'
import { resolveParticipants } from './participants'
import { loadProjectPool, teamParticipants } from './project-session'
import type { ResolvedParticipant } from './registry'
import type { ChatRegistry } from './registry'

/** Everything switching a session's team needs. */
export interface SwitchTeamDeps {
  bots: Pick<BotRegistry, 'list'>
  chats: ChatRegistry
  roles: RoleRegistry
  settings: Pick<SettingsService, 'read'>
  port: Pick<OpenCodePort, 'setAgent' | 'setInstruction' | 'moveSession'>
  teams: TeamRegistry
  projects?: ProjectRegistry
  chatParent?: (override?: string) => Promise<string>
}

/** First member of a team that is an existing app agent: the team's lead. */
function leadMember(team: Team, bots: Bot[]): TeamMember | undefined {
  return team.members.find(
    (member) => member.kind === 'agent' && bots.some((bot) => bot.id === member.id)
  )
}

/** The team members as participant entries, in team order. */
function entriesOf(team: Team): Array<{ kind: 'agent' | 'opencode'; id: string; name: string }> {
  return team.members.map((member) => ({ kind: member.kind, id: member.id, name: member.name }))
}

/** A team's provenance ref for the chat record. */
function teamRef(team: Team): ChatTeamRef {
  return { id: team.id, name: team.name }
}

/** Switch one non-project chat to a team: replace roster, brief and host. */
async function switchChatTeam(
  deps: SwitchTeamDeps,
  chat: Chat,
  team: Team
): Promise<Chat> {
  const bots = await deps.bots.list()
  const settings = await deps.settings.read()
  const entries = entriesOf(team)
  const lead = leadMember(team, bots)
  let custom = false
  if (!lead) {
    // A team with no app agent still needs a host: keep the chat's own.
    const host = bots.find((bot) => bot.id === chat.botID)
    if (!host) throw new Error('The host agent has to stay in the chat')
    entries.push({ kind: 'agent', id: host.id, name: host.name })
    custom = true
  }
  const resolved = await resolveParticipants(entries, settings, bots, deps.roles, chat.participants)
  const updated = await deps.chats.updateParticipants(chat.id, resolved, {
    botID: lead?.id ?? chat.botID,
    brief: team.brief,
    teams: [teamRef(team)],
    customRoster: custom
  })
  await deps.port.setAgent(chat.sessionID, 'build')
  return updated
}

/** Roster and host for a project team, falling back to the project's own agents. */
function projectRoster(
  team: Team,
  resolved: ResolvedParticipant[]
): { roster: ResolvedParticipant[]; host?: string; custom: boolean } {
  const inTeam = teamParticipants(team, resolved)
  if (inTeam.some((item) => item.participant.kind === 'agent')) {
    const host = inTeam.find((item) => item.participant.kind === 'agent')?.participant.id
    return { roster: inTeam, host, custom: false }
  }
  const roster = [
    ...inTeam,
    ...resolved.filter((item) => item.participant.kind === 'agent')
  ]
  const host = roster.find((item) => item.participant.kind === 'agent')?.participant.id
  return { roster, host, custom: true }
}

/**
 * Switch one project chat to a team, attaching that team to the project first
 * when it was not there yet. That makes a shipped team reachable from the
 * session picker without a separate visit to the project editor.
 */
async function switchProjectTeam(
  deps: SwitchTeamDeps,
  chat: Chat,
  team: Team
): Promise<Chat> {
  const projects = deps.projects
  if (!chat.projectID || !projects) throw new Error('Project not found')
  let project = await projects.get(chat.projectID)
  if (!project) throw new Error('Project not found')
  if (!project.teams?.some((ref) => ref.id === team.id)) {
    project = await projects.update(project.id, {
      teams: [...(project.teams ?? []), { id: team.id, name: team.name }]
    })
  }
  const { teams, resolved } = await loadProjectPool({
    project,
    bots: deps.bots,
    settings: deps.settings,
    roles: deps.roles,
    teams: deps.teams
  })
  const chosen = projectRoster(team, resolved)
  if (!chosen.host) throw new Error('This team has no app agent to host the session')
  const synced = await projects.setRoster(
    project.id,
    resolved.map((item) => item.participant)
  )
  await writeProjectConfig(synced, teams, resolved)
  const updated = await deps.chats.updateParticipants(chat.id, chosen.roster, {
    botID: chosen.host,
    projectTeamID: team.id,
    projectTeamName: team.name,
    customRoster: chosen.custom
  })
  await deps.port.setInstruction(
    chat.sessionID,
    'team',
    teamInstruction(team, updated.participants)
  )
  await deps.port.setAgent(chat.sessionID, 'build')
  return updated
}

/** Turn a plain session into a chat running the team, reusing the live session. */
async function applyToPlainSession(
  deps: SwitchTeamDeps,
  input: SwitchTeamInput,
  team: Team
): Promise<Chat> {
  const bots = await deps.bots.list()
  const settings = await deps.settings.read()
  const entries = entriesOf(team)
  const lead = leadMember(team, bots)
  if (!lead) {
    const host = input.botID ? bots.find((bot) => bot.id === input.botID) : undefined
    if (!host) throw new Error('An agent is needed to host this session')
    if (!entries.some((entry) => entry.kind === 'agent' && entry.id === host.id)) {
      entries.push({ kind: 'agent', id: host.id, name: host.name })
    }
  }
  const resolved = await resolveParticipants(entries, settings, bots, deps.roles)
  const parent = deps.chatParent ? await deps.chatParent(undefined) : undefined
  const chat = await deps.chats.create(
    input.title?.trim() || team.name,
    lead?.id ?? input.botID ?? '',
    resolved,
    team.brief,
    [teamRef(team)],
    parent
  )
  try {
    await deps.port.moveSession(input.sessionID, chat.workspace)
  } catch (error) {
    await deps.chats.remove(chat.id)
    throw error
  }
  const linked = await deps.chats.attachSession(chat.id, input.sessionID)
  await deps.port.setAgent(input.sessionID, 'build')
  return linked
}

/**
 * Switch a session to a team. A chat has its roster and brief replaced in
 * place; a plain session becomes a chat running the team. The chair returns to
 * OpenCode's raw `build` and the host moves to the team's lead app agent.
 */
export async function switchTeam(deps: SwitchTeamDeps, input: SwitchTeamInput): Promise<Chat> {
  const team = await deps.teams.get(input.teamID)
  if (!team) throw new Error('Team not found')
  const existing = (await deps.chats.list()).find((chat) => chat.sessionID === input.sessionID)
  if (!existing) return applyToPlainSession(deps, input, team)
  return existing.projectID
    ? switchProjectTeam(deps, existing, team)
    : switchChatTeam(deps, existing, team)
}
