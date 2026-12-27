import type { SwitchTeamInput } from '../../../../shared/chat-contracts'
import type { Chat } from '../../../../shared/chat-types'
import { TEAM_PRESETS, type TeamPreset } from '../../../../shared/team-presets'
import type { Team } from '../../../../shared/team-types'
import { useAppStore } from '@/stores/app-store'
import { useChatStore } from '@/stores/chat-store'
import { useProjectStore } from '@/stores/project-store'
import { useTeamStore } from '@/stores/team-store'
import { teamSwitchOptions, type TeamSwitchOptions } from './team-commands'

/** The teams and presets one session may switch to, revalidated from the latest stores. */
export function sessionTeamOptions(sessionID: string | null | undefined): TeamSwitchOptions {
  const chat = useChatStore.getState().chats.find((item) => item.sessionID === sessionID)
  const project = chat?.projectID
    ? useProjectStore.getState().projects.find((item) => item.id === chat.projectID)
    : undefined
  return teamSwitchOptions({
    teams: useTeamStore.getState().teams,
    chat,
    project,
    presets: TEAM_PRESETS
  })
}

/** Install a shipped team preset and refresh the agent list it created. */
export async function installTeamPreset(presetID: string): Promise<Team | undefined> {
  const team = await useTeamStore.getState().installPreset(presetID)
  if (!team) return undefined
  await useAppStore.getState().refresh()
  return team
}

/** Switch the session to a team and bring the app stores in step with it. */
export async function switchSessionTeam(input: SwitchTeamInput): Promise<Chat | undefined> {
  const chat = await useChatStore.getState().switchTeam(input)
  if (!chat) return undefined
  const app = useAppStore.getState()
  await app.refreshSessions()
  if (chat.projectID) await useProjectStore.getState().load()
  app.recordAgent(input.sessionID, 'build')
  await app.loadSessionAgents(input.sessionID)
  return chat
}

/** Install a preset when needed, then switch the session to its team. */
export async function applyTeamChoice(input: {
  sessionID: string
  botID?: string
  title?: string
  team?: Team
  preset?: TeamPreset
}): Promise<Chat | undefined> {
  const team = input.team ?? (input.preset ? await installTeamPreset(input.preset.id) : undefined)
  if (!team) return undefined
  return switchSessionTeam({
    sessionID: input.sessionID,
    teamID: team.id,
    botID: input.botID,
    title: input.title
  })
}
