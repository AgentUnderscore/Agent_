import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../../shared/a2ui-channel'
import type { AppEvent } from '../../../shared/events'
import type { ChatTurn } from '../../../shared/types'
import type { AppState } from './app-state'
import { settledCompactionPatch } from './context-actions'
import { messageOf } from './store-utils'

type SetState = (partial: Partial<AppState> | ((state: AppState) => Partial<AppState>)) => void

/** A2UI feed slices owned by the app store, keyed by session id. */
export interface A2uiFeedState {
  a2uiSurfaces: Record<string, A2uiSurfaceRecord[]>
  a2uiActions: Record<string, A2uiActionRecord[]>
}

/** One session's turns plus its persisted A2UI surfaces and actions. */
export interface SessionTurnsFeed {
  turns: ChatTurn[]
  surfaces: A2uiSurfaceRecord[]
  actions: A2uiActionRecord[]
}

/**
 * When to use: load a session's transcript together with its persisted A2UI
 * surfaces and actions, so one reload restores turns and feed cards.
 */
export async function loadTurnsFeed(sessionID: string): Promise<SessionTurnsFeed> {
  const [turns, surfaces, actions] = await Promise.all([
    window.api.messages(sessionID),
    window.api.a2uiSurfaces(sessionID),
    window.api.a2uiActions(sessionID)
  ])
  return { turns, surfaces, actions }
}

/** State patch that replaces a session's turns and merges its A2UI feed. */
export function turnsFeedPatch(
  sessionID: string,
  loaded: SessionTurnsFeed,
  state: A2uiFeedState & { turns: Record<string, ChatTurn[]> }
): Pick<AppState, 'turns' | 'a2uiSurfaces' | 'a2uiActions'> {
  return {
    turns: { ...state.turns, [sessionID]: loaded.turns },
    a2uiSurfaces: {
      ...state.a2uiSurfaces,
      [sessionID]: mergeFeedRecords(state.a2uiSurfaces[sessionID], loaded.surfaces)
    },
    a2uiActions: {
      ...state.a2uiActions,
      [sessionID]: mergeFeedRecords(state.a2uiActions[sessionID], loaded.actions)
    }
  }
}

/** State patch that drops one removed session's A2UI feed records. */
export function dropA2uiSession(
  state: A2uiFeedState,
  sessionID: string
): Pick<AppState, 'a2uiSurfaces' | 'a2uiActions'> {
  const a2uiSurfaces = { ...state.a2uiSurfaces }
  delete a2uiSurfaces[sessionID]
  const a2uiActions = { ...state.a2uiActions }
  delete a2uiActions[sessionID]
  return { a2uiSurfaces, a2uiActions }
}

/** Merge server-loaded records with live ones by id, oldest first. */
export function mergeFeedRecords<T extends { id: string; createdAt: number }>(
  current: readonly T[] = [],
  loaded: readonly T[] = []
): T[] {
  const byID = new Map<string, T>()
  for (const item of loaded) byID.set(item.id, item)
  for (const item of current) if (!byID.has(item.id)) byID.set(item.id, item)
  return [...byID.values()].sort((left, right) => left.createdAt - right.createdAt)
}

/**
 * When to use: fold one main-process A2UI feed event into the renderer store so
 * rendered surfaces and structured actions appear live for their session.
 */
export function applyA2uiEvent(state: A2uiFeedState, event: AppEvent): A2uiFeedState | null {
  if (event.type === 'a2ui.surface') {
    const list = state.a2uiSurfaces[event.sessionID] ?? []
    if (list.some((item) => item.id === event.surface.id)) return state
    return {
      ...state,
      a2uiSurfaces: {
        ...state.a2uiSurfaces,
        [event.sessionID]: [...list, event.surface].sort(
          (left, right) => left.createdAt - right.createdAt
        )
      }
    }
  }
  if (event.type === 'a2ui.action') {
    const list = state.a2uiActions[event.sessionID] ?? []
    const index = list.findIndex((item) => item.id === event.action.id)
    const next =
      index === -1
        ? [...list, event.action]
        : list.map((item, position) => (position === index ? event.action : item))
    return {
      ...state,
      a2uiActions: { ...state.a2uiActions, [event.sessionID]: next }
    }
  }
  return null
}

/** Load a session's persisted A2UI feed and fold it into the store. */
export function createA2uiFeedActions(
  set: SetState
): Pick<AppState, 'loadA2ui' | 'retryA2uiAction' | 'reloadTurns'> {
  return {
    async reloadTurns(sessionID) {
      try {
        const loaded = await loadTurnsFeed(sessionID)
        set((state) => ({
          ...turnsFeedPatch(sessionID, loaded, state),
          ...settledCompactionPatch(state, sessionID, loaded.turns)
        }))
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async loadA2ui(sessionID) {
      try {
        const [surfaces, actions] = await Promise.all([
          window.api.a2uiSurfaces(sessionID),
          window.api.a2uiActions(sessionID)
        ])
        set((state) => ({
          a2uiSurfaces: {
            ...state.a2uiSurfaces,
            [sessionID]: mergeFeedRecords(state.a2uiSurfaces[sessionID], surfaces)
          },
          a2uiActions: {
            ...state.a2uiActions,
            [sessionID]: mergeFeedRecords(state.a2uiActions[sessionID], actions)
          }
        }))
      } catch (error) {
        set({ error: messageOf(error) })
      }
    },

    async retryA2uiAction(sessionID, actionID) {
      try {
        const record = await window.api.a2uiRetryAction({ sessionID, actionID })
        set((state) => {
          const list = state.a2uiActions[sessionID] ?? []
          const next = list.some((item) => item.id === record.id)
            ? list.map((item) => (item.id === record.id ? record : item))
            : [...list, record]
          return { a2uiActions: { ...state.a2uiActions, [sessionID]: next } }
        })
      } catch (error) {
        set({ error: messageOf(error) })
      }
    }
  }
}
