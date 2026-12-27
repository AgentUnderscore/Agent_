import type { Chat, ChatParticipant } from '../../../../shared/chat-types'
import type { Bot } from '../../../../shared/types'
import { botPresetID, teamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'

/** The team a chat is scoped to, when it still exists. */
function chatTeam(chat: Chat, teams: Team[]): Team | undefined {
  const teamID = chat.projectTeamID ?? chat.teams?.[0]?.id
  return teamID ? teams.find((item) => item.id === teamID) : undefined
}

/**
 * The participant that owns planning for a chat's team, when the team came
 * from a preset that names a planner member and that member is in the roster.
 */
export function teamPlanner(input: {
  chat?: Chat
  teams: Team[]
  bots: Bot[]
}): ChatParticipant | undefined {
  const { chat, teams, bots } = input
  if (!chat) return undefined
  const team = chatTeam(chat, teams)
  const preset = team?.presetID ? teamPreset(team.presetID) : undefined
  if (!preset?.planner) return undefined
  const bot = bots.find((item) => item.presetID === botPresetID(preset.id, preset.planner ?? ''))
  if (!bot) return undefined
  return chat.participants.find((item) => item.kind === 'agent' && item.id === bot.id)
}
