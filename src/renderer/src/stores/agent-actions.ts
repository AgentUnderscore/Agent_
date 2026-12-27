import { label } from '../../../shared/labels'
import type { AgentOption } from '../../../shared/types'
import { writeAgentChoices } from '../lib/session-agent'
import type { AppState } from './app-state'
import { messageOf } from './store-utils'

type SetState = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void
type GetState = () => AppState

/** How long OpenCode takes to pick up rewritten workspace agent files. */
const AGENT_SETTLE_MS = 1200
const settleTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** Read one session's workspace catalogue and store it. */
async function fetchAgents(set: SetState, id: string): Promise<void> {
  try {
    const agents: AgentOption[] = await window.api.sessionAgents(id)
    set((state) => ({ sessionAgents: { ...state.sessionAgents, [id]: agents } }))
  } catch (error) {
    set({ error: messageOf(error) })
  }
}

/** Drop a deleted session's pending catalogue refresh. */
export function forgetSessionAgents(id: string): void {
  const timer = settleTimers.get(id)
  if (timer) clearTimeout(timer)
  settleTimers.delete(id)
}

/** The active session's agent switch, its remembered choice and its catalogue. */
export function createAgentActions(
  set: SetState,
  get: GetState
): Pick<AppState, 'setAgent' | 'switchAgent' | 'recordAgent' | 'loadSessionAgents'> {
  return {
    async setAgent(agent) {
      const sessionID = get().activeSessionID
      if (!sessionID) return
      await get().switchAgent(sessionID, agent)
    },

    async switchAgent(sessionID, agent) {
      // A running turn keeps the agent it started on; switching waits for it.
      if (get().run[sessionID] === 'running') {
        set({ error: label('chat.agent.busy') })
        return false
      }
      try {
        await window.api.setAgent({ sessionID, agent })
        get().recordAgent(sessionID, agent)
        return true
      } catch (error) {
        set({ error: messageOf(error) })
        return false
      }
    },

    recordAgent(sessionID, agent) {
      const agentChoice = { ...get().agentChoice, [sessionID]: agent }
      writeAgentChoices(agentChoice)
      set((state) => ({
        agentChoice,
        error: null,
        sessions: state.sessions.map((session) =>
          session.id === sessionID ? { ...session, agent } : session
        )
      }))
    },

    async loadSessionAgents(sessionID) {
      const id = sessionID ?? get().activeSessionID
      if (!id) return
      await fetchAgents(set, id)
      // A team switch or roster edit rewrites the workspace agent files; the
      // first read can land before OpenCode notices them, so read once more.
      const previous = settleTimers.get(id)
      if (previous) clearTimeout(previous)
      settleTimers.set(
        id,
        setTimeout(() => {
          settleTimers.delete(id)
          void fetchAgents(set, id)
        }, AGENT_SETTLE_MS)
      )
    }
  }
}
