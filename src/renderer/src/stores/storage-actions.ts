import type { AppState, StorageActionResult } from './app-state'
import { messageOf, type StoreGet, type StoreSet } from './store-utils'

/** Re-read storage info after a rejected mutation so an elsewhere pending move or override is seen. */
async function refreshStorage(set: StoreSet): Promise<void> {
  try {
    const storageInfo = await window.api.storageInfo()
    set({ storageInfo })
  } catch {
    // Keep the last known info; the original mutation error is the one to show.
  }
}

function rejected(error: unknown): StorageActionResult {
  return { ok: false, error: messageOf(error) }
}

/** Storage settings reads and mutations shared by the app store. */
export function createStorageActions(
  set: StoreSet,
  get: StoreGet
): Pick<AppState, 'loadStorage' | 'requestStorageMove' | 'cancelStorageMove' | 'restartApp'> {
  return {
    async loadStorage() {
      if (get().storageLoading || get().storageOperation !== null) return
      set({ storageLoading: true, storageLoadError: null })
      try {
        const storageInfo = await window.api.storageInfo()
        set({ storageInfo, storageLoading: false, storageLoadError: null })
      } catch (error) {
        set({ storageLoading: false, storageLoadError: messageOf(error) })
      }
    },

    async requestStorageMove(input) {
      if (get().storageOperation !== null) return { ok: false, error: null }
      set({ storageOperation: 'request' })
      try {
        const storageInfo = await window.api.requestStorageMove(input)
        set({ storageInfo, storageOperation: null })
        return { ok: true }
      } catch (error) {
        await refreshStorage(set)
        set({ storageOperation: null })
        return rejected(error)
      }
    },

    async cancelStorageMove() {
      if (get().storageOperation !== null) return { ok: false, error: null }
      set({ storageOperation: 'cancel' })
      try {
        const storageInfo = await window.api.cancelStorageMove()
        set({ storageInfo, storageOperation: null })
        return { ok: true }
      } catch (error) {
        await refreshStorage(set)
        set({ storageOperation: null })
        return rejected(error)
      }
    },

    async restartApp() {
      if (get().storageOperation !== null) return { ok: false, error: null }
      set({ storageOperation: 'restart' })
      try {
        await window.api.restartApp()
        // Keep the lock while the app shuts down; only a rejection releases it.
        return { ok: true }
      } catch (error) {
        set({ storageOperation: null })
        return rejected(error)
      }
    }
  }
}
