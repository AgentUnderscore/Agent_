import type { AppEvent } from '../../../shared/events'
import { applyA2uiEvent } from './a2ui-feed'
import type { AppState } from './app-state'
import { refreshContextSoon } from './context-actions'
import { applyEvent } from './event-reducer'
import { useReadStore } from './read-store'
import { useChatStore } from './chat-store'

type SetState = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void
type GetState = () => AppState

/** How long after a compaction or run end the context usage read waits. */
const SETTLE_MS = 300
/** Tool content is persisted slightly after the execution event. */
const TURNS_RELOAD_MS = 500

let sessionRefreshTimer: ReturnType<typeof setTimeout> | null = null

/** Refresh the session list a beat after session lifecycle events. */
function scheduleSessionsRefresh(get: GetState): void {
  if (sessionRefreshTimer) clearTimeout(sessionRefreshTimer)
  sessionRefreshTimer = setTimeout(() => {
    void get().refreshSessions()
    // A scheduled or project run links a new chat record; reload chats so
    // the project grouping and subtitles see the session that just started.
    void useChatStore.getState().load()
  }, 250)
}

/**
 * When to use: fold one streamed app event into the renderer store. Turns,
 * runs, approvals, inbox and compaction go through the pure reducer; session
 * list, notifications and context-window reads are store concerns handled here.
 */
export function createApply(set: SetState, get: GetState): AppState['apply'] {
  return (event: AppEvent) => {
    if (event.type === 'server.status') {
      set({ status: event.status })
      if (event.status.status === 'connected' && get().models.length === 0) {
        void get().refresh()
      }
      return
    }
    if (event.type === 'sessions.changed') {
      scheduleSessionsRefresh(get)
      return
    }
    if (event.type === 'error') {
      set({ error: event.message })
      return
    }
    if (event.type === 'notice') {
      get().notify(event.message)
      return
    }
    const feed = applyA2uiEvent(get(), event)
    if (feed) {
      set(feed)
      return
    }
    if (event.type === 'usage.updated') {
      if (get().activeSessionID === event.sessionID) refreshContextSoon(get, event.sessionID)
      return
    }
    const session =
      'sessionID' in event ? get().sessions.find((item) => item.id === event.sessionID) : undefined
    const next = applyEvent(
      {
        turns: get().turns,
        run: get().run,
        approvals: get().approvals,
        inbox: get().inbox,
        compaction: get().compaction
      },
      event,
      { agent: session?.agent }
    )
    if (!next) return
    set({
      turns: next.turns,
      run: next.run,
      approvals: next.approvals,
      inbox: next.inbox,
      compaction: next.compaction
    })
    if (event.type === 'compaction.ended' || event.type === 'compaction.failed') {
      const sessionID = event.sessionID
      setTimeout(() => {
        void get().reloadTurns(sessionID)
        void get().loadContextUsage(sessionID)
      }, SETTLE_MS)
      return
    }
    if (event.type === 'run.status' && event.status !== 'running') {
      const sessionID = event.sessionID
      useReadStore.getState().finish(sessionID)
      if (get().activeSessionID === sessionID) useReadStore.getState().markRead(sessionID)
      set((state) => {
        const approvals = { ...state.approvals }
        for (const [id, approval] of Object.entries(approvals)) {
          if (approval.sessionID === sessionID) delete approvals[id]
        }
        return { approvals }
      })
      // Tool content is persisted slightly after the execution event; re-hydrate
      // once the write has settled so completed tools keep their output.
      setTimeout(() => {
        void get().reloadTurns(sessionID)
        void get().loadInbox(sessionID)
        void get().loadContextUsage(sessionID)
      }, TURNS_RELOAD_MS)
    }
  }
}
