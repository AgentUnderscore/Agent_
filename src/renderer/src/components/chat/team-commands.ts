import type { Chat } from '../../../../shared/chat-types'
import type { Project } from '../../../../shared/project-types'
import { TEAM_PRESETS, type TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'

/** What a session can switch to: existing teams and presets not installed yet. */
export interface TeamSwitchOptions {
  /** Teams offered to this session, in display order. */
  teams: Team[]
  /** Shipped presets offered when no team has been installed from them yet. */
  presets: TeamPreset[]
  /** True for project sessions, which only offer the project's attached teams. */
  project: boolean
}

/** Teams and presets a session may switch to. */
export function teamSwitchOptions(input: {
  teams: Team[]
  chat?: Chat
  project?: Project
  presets?: TeamPreset[]
}): TeamSwitchOptions {
  if (input.chat?.projectID) {
    const seen = new Set<string>()
    const attached: Team[] = []
    for (const ref of input.project?.teams ?? []) {
      const team = input.teams.find((item) => item.id === ref.id)
      if (!team || seen.has(team.id)) continue
      seen.add(team.id)
      attached.push(team)
    }
    return { teams: attached, presets: [], project: true }
  }
  const presets = (input.presets ?? TEAM_PRESETS).filter(
    (preset) => !input.teams.some((team) => team.presetID === preset.id)
  )
  return { teams: input.teams, presets, project: false }
}

/** How the session's current team reads: none, a team name, or a custom roster. */
export type SessionTeamState =
  | { kind: 'none' }
  | { kind: 'custom' }
  | { kind: 'team'; name: string }

/** The session's current team label state. */
export function chatTeamState(chat: Chat | undefined): SessionTeamState {
  if (!chat) return { kind: 'none' }
  if (chat.customRoster) return { kind: 'custom' }
  if (chat.projectID) {
    return chat.projectTeamName ? { kind: 'team', name: chat.projectTeamName } : { kind: 'none' }
  }
  const names = (chat.teams ?? []).map((team) => team.name).filter(Boolean)
  if (names.length === 0) return { kind: 'none' }
  return { kind: 'team', name: names.join(', ') }
}

/** What `/team <name>` resolves to: an existing team or a preset to install first. */
export type TeamCommandResolution =
  | { ok: true; team?: Team; preset?: TeamPreset }
  | { ok: false; reason: 'missing' | 'unknown'; name: string }

/** Resolve `/team` arguments by team id or name, then by preset id or name. */
export function resolveTeamCommand(args: string, options: TeamSwitchOptions): TeamCommandResolution {
  const trimmed = args.trim()
  if (!trimmed) return { ok: false, reason: 'missing', name: '' }
  const needle = trimmed.toLowerCase()
  const team = options.teams.find(
    (item) => item.id.toLowerCase() === needle || item.name.toLowerCase() === needle
  )
  if (team) return { ok: true, team }
  const preset = options.presets.find(
    (item) => item.id.toLowerCase() === needle || item.name.toLowerCase() === needle
  )
  if (preset) return { ok: true, preset }
  return { ok: false, reason: 'unknown', name: trimmed }
}
