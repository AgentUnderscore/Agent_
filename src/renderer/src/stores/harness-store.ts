import { create } from 'zustand'
import type { HarnessSnapshot } from '../../../shared/harness'
import { messageOf } from './store-utils'

/** One renderer-initiated harness probe or upgrade action. */
export type HarnessAction = 'refresh' | 'upgrade'

/** Which harness operation produced the current store error. */
export type HarnessErrorSource = HarnessAction | 'load'

interface HarnessStore {
  snapshot: HarnessSnapshot | null
  error: string | null
  errorSource: HarnessErrorSource | null
  action: HarnessAction | null
  started: boolean
  loading: boolean
  load(): Promise<void>
  retryLoad(): Promise<void>
  refresh(): Promise<void>
  upgrade(): Promise<void>
}

let unsubscribe: (() => void) | null = null

async function readInitialState(set: (partial: Partial<HarnessStore>) => void): Promise<void> {
  try {
    const snapshot = await window.api.getHarnessState()
    set({ snapshot, error: null, errorSource: null })
  } catch (error) {
    set({ error: messageOf(error), errorSource: 'load' })
  } finally {
    set({ loading: false })
  }
}

/** Live harness version and update state shared by settings and the app notice. */
export const useHarnessStore = create<HarnessStore>()((set, get) => ({
  snapshot: null,
  error: null,
  errorSource: null,
  action: null,
  started: false,
  loading: false,

  async load() {
    if (get().started) return
    set({ started: true, loading: true })
    if (!unsubscribe) {
      unsubscribe = window.api.onHarnessState((snapshot) =>
        set({ snapshot, error: null, errorSource: null })
      )
    }
    await readInitialState(set)
  },

  async retryLoad() {
    if (get().loading) return
    set({ loading: true, error: null, errorSource: null })
    await readInitialState(set)
  },

  async refresh() {
    if (get().action !== null) return
    set({ action: 'refresh', error: null, errorSource: null })
    try {
      const snapshot = await window.api.refreshHarness()
      set({ snapshot })
    } catch (error) {
      set({ error: messageOf(error), errorSource: 'refresh' })
    } finally {
      set({ action: null })
    }
  },

  async upgrade() {
    if (get().action !== null) return
    set({ action: 'upgrade', error: null, errorSource: null })
    try {
      const snapshot = await window.api.upgradeHarness()
      set({ snapshot })
    } catch (error) {
      set({ error: messageOf(error), errorSource: 'upgrade' })
    } finally {
      set({ action: null })
    }
  }
}))

/** Drop the state push subscription; used by tests that seed the store. */
export function stopHarnessStore(): void {
  unsubscribe?.()
  unsubscribe = null
}
