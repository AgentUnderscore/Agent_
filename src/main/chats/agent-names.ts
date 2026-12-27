import type { AgentOption } from '../../shared/types'
import type { ChatParticipant } from '../../shared/chat-types'
import type { BotRegistry } from '../bots/registry'
import type { ProjectRegistry } from '../projects/registry'
import type { ChatRegistry } from './registry'

/** Lookups that turn a workspace agent id into the name people know it by. */
export interface AgentNameSources {
  bots: Pick<BotRegistry, 'list'>
  chats: Pick<ChatRegistry, 'list'>
  projects?: Pick<ProjectRegistry, 'get'>
}

function addName(names: Map<string, string>, id: string, name: string): void {
  const key = id.trim().toLowerCase()
  const value = name.trim()
  if (key && value) names.set(key, value)
}

function addParticipants(names: Map<string, string>, participants: ChatParticipant[] = []): void {
  for (const participant of participants) {
    addName(names, participant.handle, participant.name)
    addName(names, participant.id, participant.name)
  }
}

/**
 * Friendly names for one session's workspace agents, keyed by agent id:
 * chat and project participants by handle and id, then every bot by id.
 * Legacy project participants used the bot id as their handle, so a workspace
 * agent file named after that handle still reads as the bot, not a raw GUID.
 */
export async function sessionAgentNames(
  sources: AgentNameSources,
  sessionID: string
): Promise<Map<string, string>> {
  const [bots, chats] = await Promise.all([sources.bots.list(), sources.chats.list()])
  const names = new Map<string, string>()
  for (const bot of bots) addName(names, bot.id, bot.name)
  const chat = chats.find((item) => item.sessionID === sessionID)
  if (!chat) return names
  const project =
    chat.projectID && sources.projects ? await sources.projects.get(chat.projectID) : undefined
  addParticipants(names, project?.participants)
  addParticipants(names, chat.participants)
  return names
}

/** Replace catalogue names that only repeat an agent id with their friendly name. */
export function applyAgentNames(
  agents: AgentOption[],
  names: Map<string, string>
): AgentOption[] {
  return agents.map((agent) => {
    const name = names.get(agent.id.trim().toLowerCase())
    return name && name !== agent.name ? { ...agent, name } : agent
  })
}
