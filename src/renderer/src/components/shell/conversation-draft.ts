import type { Dispatch, SetStateAction } from 'react'
import type { Project } from '../../../../shared/project-types'
import type { SpendMode } from '../../../../shared/spend'
import type { TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import type { AgentOption, Bot } from '../../../../shared/types'
import { combineTeamBriefs, teamMemberKeys } from '../../../../shared/team-merge'
import { chatCandidates, type ChatCandidate } from './chat-candidates'
import { teamLeadKey } from '@/components/teams/team-preset-helpers'

/** A preset that is currently installing or being added to the roster. */
export interface PresetPendingState {
  presetID: string
  phase: 'installing' | 'adding'
}

/** The last preset failure, shown below the conversation preset cards. */
export interface PresetErrorState {
  presetID: string
  kind: 'failed' | 'unavailable'
  detail?: string
}

/** The conversation draft's raw field state and setters. */
export interface DraftFields {
  picked: Set<string> | null
  setPicked: Dispatch<SetStateAction<Set<string> | null>>
  paid: Set<string>
  setPaid: Dispatch<SetStateAction<Set<string>>>
  pickedHost: string | null
  setPickedHost: Dispatch<SetStateAction<string | null>>
  teamIDs: string[]
  setTeamIDs: Dispatch<SetStateAction<string[]>>
  projectID: string | null
  setProjectID: Dispatch<SetStateAction<string | null>>
  projectTeamID: string | null
  setProjectTeamID: Dispatch<SetStateAction<string | null>>
  workspaceParent: string | null
  setWorkspaceParent: Dispatch<SetStateAction<string | null>>
}

/** Everything derived from the draft fields and the stores, without handlers. */
export interface ConversationDerived {
  candidates: ChatCandidate[]
  applied: Team[]
  brief: string
  project: Project | null
  projectTeams: Team[]
  projectTeam: Team | null
  selected: Set<string>
  chosen: ChatCandidate[]
  host: ChatCandidate | null
  missingMembers: number
  isChat: boolean
  spend: Set<string>
}

/** Draft roster, spend, host, project, and project-team edits. */
export interface SelectionActions {
  toggle: (key: string) => void
  togglePaid: (key: string) => void
  setHost: (key: string) => void
  setProject: (id: string | null) => void
  setTeam: (id: string | null) => void
}

/** Everything the new-conversation form reads and calls. */
export interface NewConversation extends SelectionActions {
  candidates: ChatCandidate[]
  selected: Set<string>
  teams: Team[]
  presets: TeamPreset[]
  projects: Project[]
  project: Project | null
  projectID: string | null
  projectTeams: Team[]
  projectTeam: Team | null
  teamID: string | null
  applied: Team[]
  brief: string
  missingMembers: number
  isChat: boolean
  /** Spend slots by roster key, from the project or the draft toggle. */
  paid: Set<string>
  /** The roster key of the host that will own the session, if any. */
  hostKey: string | null
  workspaceParent: string | null
  canStart: boolean
  busy: boolean
  presetPending: PresetPendingState | null
  presetError: PresetErrorState | null
  presetNotice: string | null
  applyTeam: (id: string) => void
  applyPreset: (preset: TeamPreset) => Promise<void>
  refresh: () => Promise<void>
  removeTeam: (id: string) => void
  clearTeams: () => void
  chooseWorkspaceParent: () => Promise<void>
  clearWorkspaceParent: () => void
  reset: () => void
  submit: () => Promise<void>
}

/** Project teams, their roster keys, and their paid spend slots. */
export function projectSelection(
  project: Project | null,
  teams: Team[],
  projectTeamID: string | null
): {
  projectTeams: Team[]
  projectTeam: Team | null
  projectKeys: Set<string>
  projectPaid: Set<string>
} {
  const projectTeams = (project?.teams ?? [])
    .map((ref) => teams.find((team) => team.id === ref.id))
    .filter((team): team is Team => Boolean(team))
  const projectTeam =
    projectTeams.find((team) => team.id === projectTeamID) ?? projectTeams[0] ?? null
  const projectKeys = new Set(
    project
      ? project.teams?.length
        ? (projectTeam?.members.map((member) => `${member.kind}:${member.id}`) ?? [])
        : project.participants.map((member) => `${member.kind}:${member.id}`)
      : []
  )
  const projectPaid = new Set(
    project
      ? project.participants
          .filter(
            (member) =>
              member.spendMode === 'paid' && projectKeys.has(`${member.kind}:${member.id}`)
          )
          .map((member) => `${member.kind}:${member.id}`)
      : []
  )
  return { projectTeams, projectTeam, projectKeys, projectPaid }
}

/** Derive the draft roster, applied teams, host, and spend slots from the stores. */
export function deriveConversation(input: {
  roster: { bots: Bot[]; agents: AgentOption[]; showOpenCodeAgents: boolean }
  activeBotID: string | null
  teams: Team[]
  projects: Project[]
  fields: Pick<
    DraftFields,
    'picked' | 'pickedHost' | 'paid' | 'teamIDs' | 'projectID' | 'projectTeamID'
  >
}): ConversationDerived {
  const { roster, activeBotID, teams, projects, fields } = input
  const candidates = chatCandidates(roster.bots, roster.agents, roster.showOpenCodeAgents)
  const applied = fields.teamIDs
    .map((id) => teams.find((item) => item.id === id))
    .filter((item): item is Team => Boolean(item))
  const brief = combineTeamBriefs(applied)
  const project = projects.find((item) => item.id === fields.projectID) ?? null
  const { projectTeams, projectTeam, projectKeys, projectPaid } = projectSelection(
    project,
    teams,
    fields.projectTeamID
  )
  const defaultHostKey = roster.bots.some((bot) => bot.id === activeBotID)
    ? `agent:${activeBotID}`
    : roster.bots[0]
      ? `agent:${roster.bots[0].id}`
      : null
  const initial = defaultHostKey ? new Set([defaultHostKey]) : new Set<string>()
  const selected = project
    ? projectKeys
    : (fields.picked ?? (applied.length ? teamMemberKeys(applied) : initial))
  const chosen = candidates.filter((candidate) => selected.has(candidate.key))
  const agentsInChat = chosen.filter((candidate) => candidate.kind === 'agent')
  const projectHost = project
    ? (agentsInChat.find((candidate) => candidate.kind === 'agent') ?? null)
    : null
  const derivedHost =
    projectHost ??
    agentsInChat.find((candidate) => candidate.id === activeBotID) ??
    agentsInChat[0] ??
    null
  const leadKey = applied[0] ? teamLeadKey(applied[0]) : null
  const pickedHostCandidate = agentsInChat.find((c) => c.key === fields.pickedHost) ?? null
  const teamHost = leadKey ? (agentsInChat.find((c) => c.key === leadKey) ?? null) : null
  const host = project
    ? projectHost
    : (pickedHostCandidate ?? (applied.length > 0 ? teamHost : derivedHost))
  const missingMembers = [...teamMemberKeys(applied)].filter(
    (key) => !candidates.some((candidate) => candidate.key === key)
  ).length
  return {
    candidates,
    applied,
    brief,
    project,
    projectTeams,
    projectTeam,
    selected,
    chosen,
    host,
    missingMembers,
    isChat: Boolean(project) || chosen.length > 1 || applied.length > 0,
    spend: project ? projectPaid : fields.paid
  }
}

/** Participant entries for a chat, host first, each with its spend slot. */
export function participantEntries(
  host: ChatCandidate,
  chosen: ChatCandidate[],
  modeOf: (candidate: ChatCandidate) => SpendMode
): Array<{ kind: 'agent' | 'opencode'; id: string; name: string; spendMode?: SpendMode }> {
  return [
    { kind: 'agent', id: host.id, name: host.name, spendMode: modeOf(host) },
    ...chosen
      .filter((candidate) => candidate.key !== host.key)
      .map((candidate) => ({
        kind: candidate.kind,
        id: candidate.id,
        name: candidate.name,
        spendMode: candidate.kind === 'agent' ? modeOf(candidate) : undefined
      }))
  ]
}
