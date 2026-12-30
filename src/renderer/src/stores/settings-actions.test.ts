// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_UPDATE_SETTINGS, type UpdateSettings } from '../../../shared/update'
import { useAppStore } from './app-store'

const initialState = useAppStore.getState()

function installApi(): {
  setUpdates: ReturnType<typeof vi.fn>
} {
  const setUpdates = vi.fn(async (): Promise<{ updates: UpdateSettings }> => ({
    updates: DEFAULT_UPDATE_SETTINGS
  }))
  Object.defineProperty(window, 'api', { value: { setUpdates }, configurable: true })
  return { setUpdates }
}

let api: ReturnType<typeof installApi>

beforeEach(() => {
  useAppStore.setState({
    autoUpdateCheck: true,
    updateCheckMinutes: 30,
    updateChannel: 'stable',
    updatePreferencePending: null,
    updatePreferenceError: null,
    error: null
  })
  api = installApi()
})

afterEach(() => {
  useAppStore.setState(initialState, true)
  vi.restoreAllMocks()
})

describe('app store update preferences', () => {
  it('marks the field pending while the write runs and refuses concurrent writes', async () => {
    let finish!: (result: { updates: UpdateSettings }) => void
    api.setUpdates.mockImplementationOnce(
      () =>
        new Promise<{ updates: UpdateSettings }>((resolve) => {
          finish = resolve
        })
    )

    const first = useAppStore.getState().setUpdates('channel', { channel: 'prerelease' })
    expect(useAppStore.getState().updatePreferencePending).toBe('channel')
    expect(useAppStore.getState().updatePreferenceError).toBeNull()
    expect(api.setUpdates).toHaveBeenCalledTimes(1)
    expect(api.setUpdates).toHaveBeenCalledWith({ channel: 'prerelease' })

    const second = await useAppStore.getState().setUpdates('autoCheck', { autoCheck: false })
    expect(second).toBe(false)
    expect(api.setUpdates).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().updatePreferencePending).toBe('channel')
    expect(useAppStore.getState().updatePreferenceError).toBeNull()

    finish({
      updates: { autoCheck: true, intervalMinutes: 30, channel: 'prerelease' }
    })
    await expect(first).resolves.toBe(true)
    expect(useAppStore.getState().updatePreferencePending).toBeNull()
    expect(useAppStore.getState().updateChannel).toBe('prerelease')
  })

  it('stores the returned settings and clears pending on success', async () => {
    api.setUpdates.mockResolvedValueOnce({
      updates: { autoCheck: false, intervalMinutes: 60, channel: 'prerelease' }
    })

    const ok = await useAppStore.getState().setUpdates('interval', { intervalMinutes: 60 })
    expect(ok).toBe(true)
    expect(api.setUpdates).toHaveBeenCalledWith({ intervalMinutes: 60 })
    expect(useAppStore.getState()).toMatchObject({
      autoUpdateCheck: false,
      updateCheckMinutes: 60,
      updateChannel: 'prerelease',
      updatePreferencePending: null,
      updatePreferenceError: null
    })
  })

  it('records a failed field and error message without throwing', async () => {
    api.setUpdates.mockRejectedValueOnce(new Error('disk full'))

    const pending = useAppStore.getState().setUpdates('interval', { intervalMinutes: 45 })
    expect(useAppStore.getState().updatePreferencePending).toBe('interval')

    await expect(pending).resolves.toBe(false)
    expect(useAppStore.getState().updatePreferencePending).toBeNull()
    expect(useAppStore.getState().updatePreferenceError).toBe('interval')
    expect(useAppStore.getState().error).toBe('disk full')
    expect(useAppStore.getState().autoUpdateCheck).toBe(true)
    expect(useAppStore.getState().updateCheckMinutes).toBe(30)
    expect(useAppStore.getState().updateChannel).toBe('stable')
  })
})
