import { create } from 'zustand'
import type { UpdateState } from '../../../shared/update'
import { useAppStore } from './app-store'
import { messageOf } from './store-utils'

/** One renderer-initiated update action; shared so toast and settings lock together. */
export type UpdateAction = 'check' | 'install' | 'dismiss'

interface UpdateStore {
  state: UpdateState | null
  action: UpdateAction | null
  error: string | null
  started: boolean
  loading: boolean
  load(): Promise<void>
  retryLoad(): Promise<void>
  apply(state: UpdateState): void
  check(): Promise<void>
  install(): Promise<void>
  dismiss(): Promise<void>
}

let unsubscribe: (() => void) | null = null

function isLocked(state: UpdateStore): boolean {
  return state.action !== null || useAppStore.getState().updatePreferencePending !== null
}

async function readInitialState(set: (partial: Partial<UpdateStore>) => void): Promise<void> {
  try {
    const state = await window.api.getUpdateState()
    set({ state, error: null })
  } catch (error) {
    set({ error: messageOf(error) })
  } finally {
    set({ loading: false })
  }
}

/** Live automatic-update state shared by the bottom-right toast and the Updates settings page. */
export const useUpdateStore = create<UpdateStore>()((set, get) => ({
  state: null,
  action: null,
  error: null,
  started: false,
  loading: false,

  async load() {
    if (get().started) return
    set({ started: true, loading: true })
    if (!unsubscribe) {
      unsubscribe = window.api.onUpdateState((state) => set({ state, error: null }))
    }
    await readInitialState(set)
  },

  async retryLoad() {
    if (get().loading) return
    set({ loading: true, error: null })
    await readInitialState(set)
  },

  apply(state) {
    set({ state })
  },

  async check() {
    if (isLocked(get())) return
    set({ action: 'check', error: null })
    try {
      const state = await window.api.checkForUpdates()
      set({ state })
    } catch (error) {
      set({ error: messageOf(error) })
    } finally {
      set({ action: null })
    }
  },

  async install() {
    if (isLocked(get())) return
    set({ action: 'install', error: null })
    try {
      await window.api.installUpdate()
    } catch (error) {
      set({ error: messageOf(error) })
    } finally {
      set({ action: null })
    }
  },

  async dismiss() {
    if (isLocked(get())) return
    set({ action: 'dismiss', error: null })
    try {
      const state = await window.api.dismissUpdate()
      set({ state })
    } catch (error) {
      set({ error: messageOf(error) })
    } finally {
      set({ action: null })
    }
  }
}))

/** Drop the state push subscription; used by tests that seed the store. */
export function stopUpdateStore(): void {
  unsubscribe?.()
  unsubscribe = null
}
