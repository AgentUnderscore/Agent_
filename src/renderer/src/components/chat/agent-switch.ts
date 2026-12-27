import { label } from '../../../../shared/labels'
import { useAppStore } from '@/stores/app-store'
import { serialise, sessionQueues } from './send-queue'

/**
 * Switch one session's agent behind any queued switch or send, refusing while a
 * run is live so a pill or picker click cannot interleave with a slash switch.
 */
export function switchSessionAgent(sessionID: string, agentID: string): Promise<boolean> {
  return serialise(sessionQueues, sessionID, async () => {
    const state = useAppStore.getState()
    if (state.run[sessionID] === 'running') {
      state.fail(label('chat.agent.busy'))
      return false
    }
    return useAppStore.getState().switchAgent(sessionID, agentID)
  })
}
