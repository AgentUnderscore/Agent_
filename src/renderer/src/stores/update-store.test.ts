// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateState } from '../../../shared/update'
import { useAppStore } from './app-store'
import { stopUpdateStore, useUpdateStore } from './update-store'

const READY: UpdateState = {
  status: 'ready',
  supported: true,
  currentVersion: '0.1.0',
  version: '0.2.0',
  percent: 100,
  dismissed: false
}

interface FakeApi {
  api: {
    onUpdateState: ReturnType<typeof vi.fn>
    getUpdateState: ReturnType<typeof vi.fn>
    checkForUpdates: ReturnType<typeof vi.fn>
    installUpdate: ReturnType<typeof vi.fn>
    dismissUpdate: ReturnType<typeof vi.fn>
  }
  push: (state: UpdateState) => void
}

function installApi(): FakeApi {
  let listener: ((state: UpdateState) => void) | null = null
  const api = {
    onUpdateState: vi.fn((next: (state: UpdateState) => void) => {
      listener = next
      return vi.fn()
    }),
    getUpdateState: vi.fn(async () => READY),
    checkForUpdates: vi.fn(async () => ({ ...READY, status: 'checking' as const })),
    installUpdate: vi.fn(async () => undefined),
    dismissUpdate: vi.fn(async () => ({ ...READY, dismissed: true }))
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api, push: (state) => listener?.(state) }
}

beforeEach(() => {
  stopUpdateStore()
  useUpdateStore.setState({
    state: null,
    action: null,
    error: null,
    started: false,
    loading: false
  })
  useAppStore.setState({ updatePreferencePending: null })
})

afterEach(() => {
  useAppStore.setState({ updatePreferencePending: null })
})

describe('useUpdateStore', () => {
  it('loads the initial state, subscribes to pushes and ignores a second load', async () => {
    const { api, push } = installApi()
    await useUpdateStore.getState().load()
    await useUpdateStore.getState().load()

    expect(api.getUpdateState).toHaveBeenCalledTimes(1)
    expect(api.onUpdateState).toHaveBeenCalledTimes(1)
    expect(useUpdateStore.getState().state).toEqual(READY)

    push({ ...READY, status: 'downloading', percent: 40 })
    expect(useUpdateStore.getState().state).toMatchObject({ status: 'downloading', percent: 40 })
  })

  it('records a load failure without throwing and retries without a second subscription', async () => {
    const { api } = installApi()
    api.getUpdateState.mockRejectedValueOnce(new Error('bridge unavailable'))
    await useUpdateStore.getState().load()
    expect(useUpdateStore.getState().error).toBe('bridge unavailable')
    expect(useUpdateStore.getState().state).toBeNull()

    await useUpdateStore.getState().retryLoad()
    expect(api.getUpdateState).toHaveBeenCalledTimes(2)
    expect(api.onUpdateState).toHaveBeenCalledTimes(1)
    expect(useUpdateStore.getState().state).toEqual(READY)
    expect(useUpdateStore.getState().error).toBeNull()
    expect(useUpdateStore.getState().loading).toBe(false)
  })

  it('runs check, install and dismiss and stores their returned state', async () => {
    const { api } = installApi()
    await useUpdateStore.getState().load()

    await useUpdateStore.getState().check()
    expect(api.checkForUpdates).toHaveBeenCalledTimes(1)
    expect(useUpdateStore.getState().state?.status).toBe('checking')

    await useUpdateStore.getState().install()
    expect(api.installUpdate).toHaveBeenCalledTimes(1)

    await useUpdateStore.getState().dismiss()
    expect(api.dismissUpdate).toHaveBeenCalledTimes(1)
    expect(useUpdateStore.getState().state?.dismissed).toBe(true)
  })

  it('stores action errors instead of throwing', async () => {
    const { api } = installApi()
    await useUpdateStore.getState().load()
    api.installUpdate.mockRejectedValueOnce(new Error('install refused'))
    await useUpdateStore.getState().install()
    expect(useUpdateStore.getState().error).toBe('install refused')
    expect(useUpdateStore.getState().action).toBeNull()

    api.dismissUpdate.mockRejectedValueOnce(new Error('dismiss failed'))
    await useUpdateStore.getState().dismiss()
    expect(useUpdateStore.getState().error).toBe('dismiss failed')
  })

  it('refuses update actions while a preference write is pending', async () => {
    const { api } = installApi()
    await useUpdateStore.getState().load()
    useAppStore.setState({ updatePreferencePending: 'channel' })

    await useUpdateStore.getState().check()
    await useUpdateStore.getState().install()
    await useUpdateStore.getState().dismiss()

    expect(api.checkForUpdates).not.toHaveBeenCalled()
    expect(api.installUpdate).not.toHaveBeenCalled()
    expect(api.dismissUpdate).not.toHaveBeenCalled()
    expect(useUpdateStore.getState().action).toBeNull()
    expect(useUpdateStore.getState().state).toEqual(READY)
  })

  it('clears a stale error when a new state is pushed', async () => {
    const { api, push } = installApi()
    await useUpdateStore.getState().load()
    api.installUpdate.mockRejectedValueOnce(new Error('install refused'))
    await useUpdateStore.getState().install()
    expect(useUpdateStore.getState().error).toBe('install refused')

    push({ ...READY, status: 'downloading', percent: 25 })

    expect(useUpdateStore.getState().error).toBeNull()
    expect(useUpdateStore.getState().state).toMatchObject({
      status: 'downloading',
      percent: 25
    })
  })

  it('refuses update actions while a preference write is pending', async () => {
    const { api } = installApi()
    await useUpdateStore.getState().load()
    let release!: () => void
    api.installUpdate.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        })
    )

    const installing = useUpdateStore.getState().install()
    expect(useUpdateStore.getState().action).toBe('install')
    await useUpdateStore.getState().dismiss()
    await useUpdateStore.getState().check()
    expect(api.dismissUpdate).not.toHaveBeenCalled()
    expect(api.checkForUpdates).not.toHaveBeenCalled()
    expect(useUpdateStore.getState().action).toBe('install')

    release()
    await installing
    expect(useUpdateStore.getState().action).toBeNull()
  })
})
