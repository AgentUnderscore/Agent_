import type { AgentOption, ChatTurn, SessionSummary } from '../../../shared/types'
import { currentAgentID } from '@/lib/session-agent'
import { useAppStore } from '@/stores/app-store'

const NO_TURNS: ChatTurn[] = []
const NO_AGENTS: AgentOption[] = []

/** The session the app is currently showing, if any. */
export function useActiveSession(): SessionSummary | undefined {
  const sessions = useAppStore((state) => state.sessions)
  const activeSessionID = useAppStore((state) => state.activeSessionID)
  return sessions.find((session) => session.id === activeSessionID)
}

/** The active session's chat turns, empty when nothing is open. */
export function useActiveTurns(): ChatTurn[] {
  const turns = useAppStore((state) =>
    state.activeSessionID ? state.turns[state.activeSessionID] : undefined
  )
  return turns ?? NO_TURNS
}

/** True while the active session's run is in flight. */
export function useActiveRun(): boolean {
  return useAppStore((state) =>
    state.activeSessionID ? state.run[state.activeSessionID] === 'running' : false
  )
}

/** The active session's workspace agent catalogue, falling back when it is empty. */
export function useSessionAgents(fallback: AgentOption[] = NO_AGENTS): AgentOption[] {
  const agents = useAppStore((state) =>
    state.activeSessionID ? state.sessionAgents[state.activeSessionID] : undefined
  )
  return agents && agents.length > 0 ? agents : fallback
}

/** The active session, its running flag, and the agent it is on. */
export function useCurrentSessionAgent(agents: AgentOption[]): {
  session: SessionSummary | undefined
  running: boolean
  current: string | undefined
} {
  const session = useActiveSession()
  const turns = useActiveTurns()
  const running = useActiveRun()
  const remembered = useAppStore((state) =>
    state.activeSessionID ? state.agentChoice[state.activeSessionID] : undefined
  )
  const current = currentAgentID({ session, remembered, turns, agents })
  return { session, running, current }
}
