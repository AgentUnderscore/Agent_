// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MemorySettingsSaveResult, MemorySettingsState } from '../../../shared/memory-settings'
import { useAppStore } from './app-store'

const initialState = useAppStore.getState()

function state(patch: Partial<MemorySettingsState> = {}): MemorySettingsState {
  return {
    settings: {
      endpoint: 'https://example.test/v1/embeddings',
      model: 'embed-model',
      dimensions: 4,
      batchSize: 8,
      embeddingsEnabled: true
    },
    apiKeyConfigured: false,
    keySource: 'none',
    fingerprint: 'fp-1',
    activeIndex: null,
    rebuildPending: false,
    recordCount: 0,
    embeddingCount: 0,
    jobs: { pending: 0, failing: 0 },
    lexicalBackend: 'fts5',
    vectorBackend: 'sqlite-vec',
    status: 'degraded',
    degradedReason: 'no-credential',
    ...patch
  }
}

function installApi(): {
  getMemorySettings: ReturnType<typeof vi.fn>
  saveMemorySettings: ReturnType<typeof vi.fn>
} {
  const api = {
    getMemorySettings: vi.fn(async () => state()),
    saveMemorySettings: vi.fn(async (): Promise<MemorySettingsSaveResult> => ({
      saved: true,
      state: state()
    }))
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

let api: ReturnType<typeof installApi>

beforeEach(() => {
  useAppStore.setState(
    {
      memorySettings: null,
      memorySettingsLoading: false,
      memorySettingsLoadError: null,
      memorySettingsSaving: false,
      memorySettingsSaveError: null,
      memorySettingsRevision: 0
    },
    false
  )
  api = installApi()
})

afterEach(() => {
  useAppStore.setState(initialState, true)
  vi.restoreAllMocks()
})

describe('app store memory settings', () => {
  it('loads status once, records load failures and retries cleanly', async () => {
    const loaded = state({ status: 'ready', apiKeyConfigured: true })
    api.getMemorySettings.mockResolvedValueOnce(loaded)
    await useAppStore.getState().loadMemorySettings()
    expect(useAppStore.getState().memorySettings).toEqual(loaded)
    expect(useAppStore.getState().memorySettingsLoading).toBe(false)
    expect(useAppStore.getState().memorySettingsLoadError).toBeNull()
    expect(useAppStore.getState().memorySettingsRevision).toBe(0)

    api.getMemorySettings.mockRejectedValueOnce(new Error('db unavailable'))
    await useAppStore.getState().loadMemorySettings()
    expect(useAppStore.getState().memorySettingsLoadError).toBe('db unavailable')
    expect(useAppStore.getState().memorySettings).toEqual(loaded)

    api.getMemorySettings.mockResolvedValueOnce(state({ status: 'disabled' }))
    await useAppStore.getState().loadMemorySettings()
    expect(useAppStore.getState().memorySettingsLoadError).toBeNull()
    expect(useAppStore.getState().memorySettings?.status).toBe('disabled')
  })

  it('returns a consent prompt without replacing state and stores saved results', async () => {
    const consent: MemorySettingsSaveResult = {
      saved: false,
      consentRequired: true,
      rebuildCount: 3,
      oldFingerprint: 'old',
      newFingerprint: 'new'
    }
    api.saveMemorySettings.mockResolvedValueOnce(consent)
    const prompt = await useAppStore
      .getState()
      .saveMemorySettings({ settings: { ...state().settings, model: 'other' } })
    expect(prompt).toEqual({ ok: true, result: consent })
    expect(useAppStore.getState().memorySettings).toBeNull()
    expect(useAppStore.getState().memorySettingsSaving).toBe(false)
    expect(useAppStore.getState().memorySettingsRevision).toBe(0)

    const savedState = state({ status: 'ready', fingerprint: 'new' })
    api.saveMemorySettings.mockResolvedValueOnce({ saved: true, state: savedState })
    const saved = await useAppStore.getState().saveMemorySettings({ confirmRebuild: true })
    expect(saved).toEqual({ ok: true, result: { saved: true, state: savedState } })
    expect(useAppStore.getState().memorySettings).toEqual(savedState)
    expect(useAppStore.getState().memorySettingsRevision).toBe(1)
  })

  it('ignores an older in-flight load after a save has already updated the state', async () => {
    let finishLoad!: (value: MemorySettingsState) => void
    api.getMemorySettings.mockReturnValueOnce(
      new Promise<MemorySettingsState>((resolve) => {
        finishLoad = resolve
      })
    )
    const loading = useAppStore.getState().loadMemorySettings()
    const savedState = state({ status: 'ready', fingerprint: 'saved-after-load' })
    api.saveMemorySettings.mockResolvedValueOnce({ saved: true, state: savedState })
    await useAppStore.getState().saveMemorySettings({ apiKey: 'key' })
    expect(useAppStore.getState().memorySettingsRevision).toBe(1)

    finishLoad(state({ fingerprint: 'stale-load' }))
    await loading
    expect(useAppStore.getState().memorySettings).toEqual(savedState)
    expect(useAppStore.getState().memorySettingsLoading).toBe(false)
  })

  it('ignores an older in-flight load failure after a save has already updated the state', async () => {
    let failLoad!: (reason?: unknown) => void
    api.getMemorySettings.mockReturnValueOnce(
      new Promise<MemorySettingsState>((_resolve, reject) => {
        failLoad = reject
      })
    )
    const loading = useAppStore.getState().loadMemorySettings()
    const savedState = state({ status: 'ready', fingerprint: 'saved-before-failure' })
    api.saveMemorySettings.mockResolvedValueOnce({ saved: true, state: savedState })
    await useAppStore.getState().saveMemorySettings({ apiKey: 'key' })
    expect(useAppStore.getState().memorySettingsRevision).toBe(1)

    failLoad(new Error('stale load failed'))
    await loading
    expect(useAppStore.getState().memorySettingsLoadError).toBeNull()
    expect(useAppStore.getState().memorySettings).toEqual(savedState)
    expect(useAppStore.getState().memorySettingsLoading).toBe(false)
  })

  it('clears an earlier load error when a save succeeds', async () => {
    api.getMemorySettings.mockRejectedValueOnce(new Error('load down'))
    await useAppStore.getState().loadMemorySettings()
    expect(useAppStore.getState().memorySettingsLoadError).toBe('load down')
    const savedState = state({ status: 'ready', fingerprint: 'saved-after-error' })
    api.saveMemorySettings.mockResolvedValueOnce({ saved: true, state: savedState })
    await useAppStore.getState().saveMemorySettings({ apiKey: 'key' })
    expect(useAppStore.getState().memorySettingsLoadError).toBeNull()
    expect(useAppStore.getState().memorySettings).toEqual(savedState)
  })

  it('records save failures, blocks concurrent saves and keeps the error across remounts', async () => {
    let finish!: (result: MemorySettingsSaveResult) => void
    api.saveMemorySettings.mockImplementationOnce(
      () =>
        new Promise<MemorySettingsSaveResult>((resolve) => {
          finish = resolve
        })
    )
    const first = useAppStore.getState().saveMemorySettings({ apiKey: 'key' })
    expect(useAppStore.getState().memorySettingsSaving).toBe(true)
    expect(await useAppStore.getState().saveMemorySettings({ apiKey: 'other' })).toEqual({
      ok: false,
      error: null
    })
    finish({ saved: true, state: state({ apiKeyConfigured: true }) })
    await first
    expect(api.saveMemorySettings).toHaveBeenCalledTimes(1)

    api.saveMemorySettings.mockRejectedValueOnce(new Error('save rejected'))
    const failed = await useAppStore.getState().saveMemorySettings({ apiKey: 'key' })
    expect(failed).toEqual({ ok: false, error: 'save rejected' })
    expect(useAppStore.getState().memorySettingsSaveError).toBe('save rejected')
    expect(useAppStore.getState().memorySettingsSaving).toBe(false)
    useAppStore.getState().clearMemorySettingsSaveError()
    expect(useAppStore.getState().memorySettingsSaveError).toBeNull()
  })
})
