import type { AppState } from './app-state'
import { messageOf, type StoreGet, type StoreSet } from './store-utils'

/** Memory embedding settings reads and saves shared by the app store. */
export function createMemoryActions(
  set: StoreSet,
  get: StoreGet
): Pick<AppState, 'loadMemorySettings' | 'saveMemorySettings' | 'clearMemorySettingsSaveError'> {
  return {
    async loadMemorySettings() {
      if (get().memorySettingsLoading) return
      const revisionAtStart = get().memorySettingsRevision
      set({ memorySettingsLoading: true, memorySettingsLoadError: null })
      try {
        const memorySettings = await window.api.getMemorySettings()
        set((state) => ({
          memorySettingsLoading: false,
          memorySettingsLoadError: null,
          ...(state.memorySettingsRevision === revisionAtStart ? { memorySettings } : {})
        }))
      } catch (error) {
        set((state) => ({
          memorySettingsLoading: false,
          ...(state.memorySettingsRevision === revisionAtStart
            ? { memorySettingsLoadError: messageOf(error) }
            : {})
        }))
      }
    },

    async saveMemorySettings(input) {
      if (get().memorySettingsSaving) return { ok: false, error: null }
      set({ memorySettingsSaving: true, memorySettingsSaveError: null })
      try {
        const result = await window.api.saveMemorySettings(input)
        set((state) => ({
          memorySettingsSaving: false,
          memorySettingsSaveError: null,
          ...(result.saved
            ? {
                memorySettings: result.state,
                memorySettingsRevision: state.memorySettingsRevision + 1,
                memorySettingsLoadError: null
              }
            : {})
        }))
        return { ok: true, result }
      } catch (error) {
        const message = messageOf(error)
        set({ memorySettingsSaving: false, memorySettingsSaveError: message })
        return { ok: false, error: message }
      }
    },

    clearMemorySettingsSaveError() {
      set({ memorySettingsSaveError: null })
    }
  }
}
