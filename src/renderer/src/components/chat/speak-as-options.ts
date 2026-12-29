import type { Chat, ChatParticipant } from '../../../../shared/chat-types'
import type { AgentOption } from '../../../../shared/types'
import type { ChatCandidate } from '@/components/shell/chat-candidates'
/** When to use: find the agent that answered the most recent turn in a session. */
export { lastTurnAgent } from '@/lib/session-agent'

/** The option that leaves the session on the agent it already has. */
export const LEAD = 'lead'

/** The value prefix for a persistent OpenCode session mode such as Plan. */
export const MODE_PREFIX = 'mode:'

/** The colour a participant falls back to when its agent left the catalogue. */
const NEUTRAL_COLOR = '#71717a'

/** One agent the next message can be answered by, or a session mode to switch to. */
export interface SpeakAsOption {
  /** `LEAD` for the host, a `MODE_PREFIX` value for a session mode, otherwise the handle. */
  value: string
  /** The agent's full name, in the menu and in the trigger's accessible name. */
  name: string
  /** The handle the coordinator calls it with, without the @. */
  handle: string
  /** Avatar identity, resolved from the roster so nothing is invented. */
  color: string
  src?: string
  background?: string | null
  badge?: string
  /** Set when picking the option switches the session's OpenCode agent persistently. */
  agentID?: string
}

/** The chat's host: the app agent that owns the session. */
export function chatHost(chat: Chat | undefined): ChatParticipant | undefined {
  if (!chat) return undefined
  return chat.participants.find((item) => item.kind === 'agent' && item.id === chat.botID)
}

/**
 * One participant as a choice, carrying the identity of the matching candidate.
 * An agent that left the catalogue keeps its name and handle on the neutral
 * avatar treatment rather than borrowing another agent's.
 */
function speakAsOption(
  participant: ChatParticipant,
  candidates: ChatCandidate[],
  value = participant.handle
): SpeakAsOption {
  const match = candidates.find(
    (candidate) => candidate.kind === participant.kind && candidate.id === participant.id
  )
  return {
    value,
    name: participant.name,
    handle: participant.handle,
    color: match?.color ?? NEUTRAL_COLOR,
    src: match?.src,
    background: match?.background,
    badge: match?.badge
  }
}

/** Whether the roster already names this OpenCode agent. */
function onRoster(chat: Chat, agentID: string): boolean {
  const needle = agentID.toLowerCase()
  return chat.participants.some(
    (item) =>
      item.kind === 'opencode' &&
      (item.id.toLowerCase() === needle || item.handle.toLowerCase() === needle)
  )
}

/** A persistent OpenCode mode, such as Plan, as a selector choice. */
function modeOption(agent: AgentOption, candidates: ChatCandidate[]): SpeakAsOption {
  const match = candidates.find(
    (candidate) => candidate.kind === 'opencode' && candidate.id === agent.id
  )
  return {
    value: `${MODE_PREFIX}${agent.id}`,
    name: agent.name,
    handle: agent.id,
    color: match?.color ?? NEUTRAL_COLOR,
    badge: match?.badge ?? 'OC',
    agentID: agent.id
  }
}

/**
 * The choices the selector offers: the lead, then OpenCode's Plan mode when the
 * workspace has it and the roster does not, then the other participants in
 * roster order. Empty when there is no host to fall back to or nothing to pick.
 */
export function speakAsOptions(
  chat: Chat | undefined,
  candidates: ChatCandidate[] = [],
  agents: AgentOption[] = []
): SpeakAsOption[] {
  const host = chatHost(chat)
  if (!chat || !host) return []
  const others = chat.participants.filter(
    (item) => item.handle !== host.handle && item.handle !== LEAD
  )
  const plan = agents.find(
    (agent) => agent.id.toLowerCase() === 'plan' && !onRoster(chat, agent.id)
  )
  const mode = plan ? modeOption(plan, candidates) : undefined
  if (others.length === 0 && !mode) return []
  const lead = speakAsOption(host, candidates, LEAD)
  return [lead, ...(mode ? [mode] : []), ...others.map((item) => speakAsOption(item, candidates))]
}


