import type { ContextLoad, LiveCompaction } from '../../../shared/context-types'
import type { ChatTurn } from '../../../shared/types'
import { visibleLiveCompaction } from '../lib/compaction'
import type { AppState } from './app-state'
import { messageOf, type StoreGet, type StoreSet } from './store-utils'

type SetState = StoreSet
type GetState = StoreGet

/** A trailing refresh keeps rapid usage events to one context read per window. */
const REFRESH_DELAY_MS = 300

const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>()
const requestSeq = new Map<string, number>()

/** The store slices context actions patch. */
export interface ContextStoreState {
  contextUsage: Record<string, ContextLoad | undefined>
  compaction: Record<string, LiveCompaction>
}

/** State patch replacing one session's context-usage read state. */
export function contextUsagePatch(
  state: ContextStoreState,
  sessionID: string,
  load: ContextLoad
): Pick<AppState, 'contextUsage'> {
  return { contextUsage: { ...state.contextUsage, [sessionID]: load } }
}

/**
 * When to use: drop a finished live compaction once reloaded turns contain its
 * persisted transcript entry, so the transcript never shows both.
 */
export function settledCompactionPatch(
  state: ContextStoreState & { turns: Record<string, ChatTurn[]> },
  sessionID: string,
  turns: ChatTurn[]
): Partial<Pick<AppState, 'compaction'>> {
  const live = state.compaction[sessionID]
  if (!live || live.status === 'running') return {}
  if (visibleLiveCompaction(turns, live)) return {}
  const compaction = { ...state.compaction }
  delete compaction[sessionID]
  return { compaction }
}

/** State patch dropping one removed session's context state. */
export function dropContextSession(
  state: ContextStoreState,
  sessionID: string
): Pick<AppState, 'contextUsage' | 'compaction'> {
  const contextUsage = { ...state.contextUsage }
  delete contextUsage[sessionID]
  const compaction = { ...state.compaction }
  delete compaction[sessionID]
  return { contextUsage, compaction }
}

/**
 * When to use: schedule one coalesced context-usage refresh for a session,
 * typically after a usage event or the end of a compaction.
 */
export function refreshContextSoon(get: GetState, sessionID: string): void {
  const pending = refreshTimers.get(sessionID)
  if (pending) clearTimeout(pending)
  refreshTimers.set(
    sessionID,
    setTimeout(() => {
      refreshTimers.delete(sessionID)
      void get().loadContextUsage(sessionID)
    }, REFRESH_DELAY_MS)
  )
}

/** Context-usage reads and the manual compaction action. */
export function createContextActions(
  set: SetState,
  get: GetState
): Pick<AppState, 'loadContextUsage' | 'compactSession'> {
  return {
    async loadContextUsage(sessionID) {
      const seq = (requestSeq.get(sessionID) ?? 0) + 1
      requestSeq.set(sessionID, seq)
      const previous = get().contextUsage[sessionID]?.usage
      set((state) =>
        contextUsagePatch(state, sessionID, {
          status: 'loading',
          ...(previous ? { usage: previous } : {})
        })
      )
      try {
        const usage = await window.api.sessionContextUsage(sessionID)
        if (requestSeq.get(sessionID) !== seq) return
        set((state) =>
          contextUsagePatch(
            state,
            sessionID,
            usage ? { status: 'ready', usage } : { status: 'unavailable' }
          )
        )
      } catch (error) {
        if (requestSeq.get(sessionID) !== seq) return
        set((state) =>
          contextUsagePatch(state, sessionID, {
            status: 'error',
            ...(previous ? { usage: previous } : {}),
            error: messageOf(error)
          })
        )
      }
    },

    async compactSession(sessionID) {
      return window.api.compactSession(sessionID)
    }
  }
}
