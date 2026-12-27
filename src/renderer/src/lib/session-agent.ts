import type { AgentOption, ChatTurn, SessionSummary } from '../../../shared/types'

/** Where the last agent chosen for each session is remembered. */
export const AGENT_CHOICES_KEY = 'agent.session-agent'

/**
 * The OpenCode agent id the last assistant turn records, or nothing before the
 * first answer. An OpenCode agent id is the one identity a specialist turn can
 * be restored from: a participant's handle or a bot id proves nothing about what
 * the engine runs.
 */
export function lastTurnAgent(turns: ChatTurn[] | undefined): string | undefined {
  for (let index = (turns?.length ?? 0) - 1; index >= 0; index -= 1) {
    const turn = turns?.[index]
    if (turn?.role === 'assistant' && turn.agent) return turn.agent
  }
  return undefined
}

/** Chosen agent ids by session id, as saved on this machine. */
export function readAgentChoices(): Record<string, string> {
  try {
    const raw = typeof window === 'undefined' ? null : window.localStorage.getItem(AGENT_CHOICES_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const choices: Record<string, string> = {}
    for (const [sessionID, agent] of Object.entries(parsed)) {
      if (typeof agent === 'string' && agent) choices[sessionID] = agent
    }
    return choices
  } catch {
    return {}
  }
}

/** Persist the chosen agent ids; memory still holds them if storage refuses. */
export function writeAgentChoices(choices: Record<string, string>): void {
  try {
    window.localStorage.setItem(AGENT_CHOICES_KEY, JSON.stringify(choices))
  } catch {
    // The choice still applies for this run.
  }
}

/**
 * The agent the active session is on: an explicit switch first, remembered
 * across reloads, then the last reply's agent, then the catalogue default.
 */
export function currentAgentID(input: {
  session?: SessionSummary
  remembered?: string
  turns?: ChatTurn[]
  agents: AgentOption[]
}): string | undefined {
  return (
    input.session?.agent ||
    input.remembered ||
    lastTurnAgent(input.turns) ||
    input.agents[0]?.id ||
    undefined
  )
}

/** The agent's display name from the catalogue, falling back to its id. */
export function agentDisplayName(id: string | undefined, agents: AgentOption[]): string {
  if (!id) return ''
  const match = agents.find((agent) => agent.id.toLowerCase() === id.toLowerCase())
  return match?.name ?? id
}
