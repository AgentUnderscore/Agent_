// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import type { UpdateState } from '../../../../shared/update'
import { useAppStore } from '@/stores/app-store'
import { stopUpdateStore, useUpdateStore } from '@/stores/update-store'
import { UpdateToast } from './update-toast'

const initialAppState = useAppStore.getState()

const BASE_STATE: UpdateState = {
  status: 'idle',
  supported: true,
  currentVersion: '1.0.0'
}

function updateState(patch: Partial<UpdateState>): UpdateState {
  return { ...BASE_STATE, ...patch }
}

function installApi(): {
  onUpdateState: ReturnType<typeof vi.fn>
  getUpdateState: ReturnType<typeof vi.fn>
  checkForUpdates: ReturnType<typeof vi.fn>
  installUpdate: ReturnType<typeof vi.fn>
  dismissUpdate: ReturnType<typeof vi.fn>
} {
  const api = {
    onUpdateState: vi.fn(() => () => {}),
    getUpdateState: vi.fn(async () => BASE_STATE),
    checkForUpdates: vi.fn(async () => updateState({ status: 'checking' })),
    installUpdate: vi.fn(async () => undefined),
    dismissUpdate: vi.fn(async () => updateState({ status: 'ready', dismissed: true }))
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

function resetStore(): void {
  stopUpdateStore()
  useUpdateStore.setState({
    state: null,
    action: null,
    error: null,
    started: false,
    loading: false
  })
}

beforeEach(() => {
  resetStore()
  installApi()
  useAppStore.setState({ updatePreferencePending: null })
})

afterEach(() => {
  cleanup()
  resetStore()
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function toast(): HTMLElement {
  return screen.getByRole('complementary', { name: label('updates.toast.label') })
}

function button(nameKey: 'updates.toast.later' | 'updates.toast.restartNow'): HTMLButtonElement {
  return screen.getByRole('button', { name: label(nameKey) }) as HTMLButtonElement
}

function renderToastWithShell(): HTMLElement {
  render(
    <>
      <div id="app-shell" tabIndex={-1} />
      <UpdateToast />
    </>
  )
  return document.getElementById('app-shell') as HTMLElement
}

describe('UpdateToast', () => {
  it.each<[string, UpdateState | null]>([
    ['no state', null],
    ['an unsupported build', updateState({ supported: false, status: 'ready', version: '0.2.0' })],
    ['a dismissed update', updateState({ status: 'ready', version: '0.2.0', dismissed: true })],
    ['idle', updateState({ status: 'idle' })],
    ['checking', updateState({ status: 'checking' })],
    ['up to date', updateState({ status: 'up-to-date' })],
    ['an error', updateState({ status: 'error', message: 'Offline' })]
  ])('stays hidden with an empty live region for %s', (_name, state) => {
    useUpdateStore.setState({ state })
    render(<UpdateToast />)
    expect(screen.queryByRole('complementary', { name: label('updates.toast.label') })).toBeNull()
    const live = screen.getByRole('status')
    expect(live.textContent).toBe('')
    expect(live.getAttribute('aria-live')).toBe('polite')
    expect(live.getAttribute('aria-atomic')).toBe('true')
  })

  it('shows download progress and Later, without Restart now, while downloading', () => {
    useUpdateStore.setState({
      state: updateState({ status: 'downloading', version: '0.2.0', percent: 46 })
    })
    render(<UpdateToast />)

    expect(toast()).toBeTruthy()
    expect(
      within(toast()).getByText(label('updates.toast.downloadingPercent', { percent: 46 }), {
        selector: 'p'
      })
    ).toBeTruthy()
    expect(
      within(toast()).getByText(label('updates.toast.version', { version: '0.2.0' }))
    ).toBeTruthy()
    const status = screen.getByRole('status')
    expect(status.textContent).toBe(label('updates.toast.downloading'))
    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(status.getAttribute('aria-atomic')).toBe('true')

    const progress = within(toast()).getByRole('progressbar', {
      name: label('updates.toast.progress')
    })
    expect(progress.getAttribute('aria-valuemin')).toBe('0')
    expect(progress.getAttribute('aria-valuemax')).toBe('100')
    expect(progress.getAttribute('aria-valuenow')).toBe('46')
    expect(button('updates.toast.later')).toBeTruthy()
    expect(screen.queryByRole('button', { name: label('updates.toast.restartNow') })).toBeNull()
  })

  it('renders an indeterminate progress bar when the percent is missing', () => {
    useUpdateStore.setState({ state: updateState({ status: 'downloading', version: '0.2.0' }) })
    render(<UpdateToast />)

    expect(
      within(toast()).getByText(label('updates.toast.downloading'), { selector: 'p' })
    ).toBeTruthy()
    const progress = within(toast()).getByRole('progressbar', {
      name: label('updates.toast.progress')
    })
    expect(progress.getAttribute('aria-valuenow')).toBeNull()
    expect(screen.queryByRole('button', { name: label('updates.toast.restartNow') })).toBeNull()
  })

  it('shows the ready version and installs when Restart now is clicked', async () => {
    const api = installApi()
    useUpdateStore.setState({
      state: updateState({ status: 'ready', version: '0.2.0', percent: 100 })
    })
    render(<UpdateToast />)

    expect(toast()).toBeTruthy()
    expect(within(toast()).getByText(label('updates.toast.ready'), { selector: 'p' })).toBeTruthy()
    expect(
      within(toast()).getByText(label('updates.toast.version', { version: '0.2.0' }))
    ).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(label('updates.toast.ready'))
    expect(within(toast()).queryByRole('progressbar')).toBeNull()
    expect(button('updates.toast.later')).toBeTruthy()

    fireEvent.click(button('updates.toast.restartNow'))
    await waitFor(() => expect(api.installUpdate).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(button('updates.toast.restartNow').disabled).toBe(false))
  })

  it('dismisses when Later is clicked and hides once the dismissed state arrives', async () => {
    const api = installApi()
    const ready = updateState({ status: 'ready', version: '0.2.0' })
    useUpdateStore.setState({ state: ready })
    api.dismissUpdate.mockResolvedValueOnce({ ...ready, dismissed: true })
    render(<UpdateToast />)

    expect(screen.getByRole('status').textContent).toBe(label('updates.toast.ready'))

    fireEvent.click(button('updates.toast.later'))
    await waitFor(() => expect(api.dismissUpdate).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(useUpdateStore.getState().state?.dismissed).toBe(true))
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull())
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('clears the live announcement when a ready state is pushed as dismissed', () => {
    useUpdateStore.setState({ state: updateState({ status: 'ready', version: '0.2.0' }) })
    render(<UpdateToast />)
    expect(screen.getByRole('status').textContent).toBe(label('updates.toast.ready'))

    act(() => {
      useUpdateStore.setState({
        state: updateState({ status: 'ready', version: '0.2.0', dismissed: true })
      })
    })

    expect(screen.queryByRole('complementary')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('disables a ready toast while an update preference is saving and enables it when cleared', () => {
    const api = installApi()
    useAppStore.setState({ updatePreferencePending: 'channel' })
    useUpdateStore.setState({ state: updateState({ status: 'ready', version: '0.2.0' }) })
    render(<UpdateToast />)

    const later = button('updates.toast.later')
    const restart = button('updates.toast.restartNow')
    expect(later.disabled).toBe(true)
    expect(restart.disabled).toBe(true)
    fireEvent.click(later)
    fireEvent.click(restart)
    expect(api.dismissUpdate).not.toHaveBeenCalled()
    expect(api.installUpdate).not.toHaveBeenCalled()

    act(() => {
      useAppStore.setState({ updatePreferencePending: null })
    })
    expect(button('updates.toast.later').disabled).toBe(false)
    expect(button('updates.toast.restartNow').disabled).toBe(false)
  })

  it('disables a downloading toast while an update preference is saving', () => {
    const api = installApi()
    useAppStore.setState({ updatePreferencePending: 'channel' })
    useUpdateStore.setState({
      state: updateState({ status: 'downloading', version: '0.2.0', percent: 46 })
    })
    render(<UpdateToast />)

    const later = button('updates.toast.later')
    expect(later.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: label('updates.toast.restartNow') })).toBeNull()
    fireEvent.click(later)
    expect(api.dismissUpdate).not.toHaveBeenCalled()

    act(() => {
      useAppStore.setState({ updatePreferencePending: null })
    })
    expect(button('updates.toast.later').disabled).toBe(false)
  })

  it('returns focus to the app shell when the focused toast disappears', () => {
    useUpdateStore.setState({ state: updateState({ status: 'ready', version: '0.2.0' }) })
    const shell = renderToastWithShell()
    const later = button('updates.toast.later')
    act(() => {
      later.focus()
    })
    expect(document.activeElement).toBe(later)

    act(() => {
      useUpdateStore.setState({
        state: updateState({ status: 'ready', version: '0.2.0', dismissed: true })
      })
    })
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(document.activeElement).toBe(shell)
  })

  it('does not return focus to the app shell when the toast action blurs away', () => {
    useUpdateStore.setState({ state: updateState({ status: 'ready', version: '0.2.0' }) })
    const shell = renderToastWithShell()
    const later = button('updates.toast.later')
    act(() => {
      later.focus()
    })
    expect(document.activeElement).toBe(later)
    fireEvent.blur(later, { relatedTarget: null })

    act(() => {
      useUpdateStore.setState({
        state: updateState({ status: 'ready', version: '0.2.0', dismissed: true })
      })
    })
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(document.activeElement).not.toBe(shell)
  })

  it('guards duplicate Restart clicks while the install request is pending', async () => {
    const api = installApi()
    let finish!: () => void
    api.installUpdate.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        })
    )
    useUpdateStore.setState({ state: updateState({ status: 'ready', version: '0.2.0' }) })
    render(<UpdateToast />)

    const restart = button('updates.toast.restartNow')
    act(() => {
      fireEvent.click(restart)
      fireEvent.click(restart)
    })

    expect(api.installUpdate).toHaveBeenCalledTimes(1)
    const pending = screen.getByRole('button', {
      name: label('updates.toast.restartPending')
    }) as HTMLButtonElement
    expect(pending.disabled).toBe(true)
    expect(pending.getAttribute('aria-busy')).toBe('true')
    expect(button('updates.toast.later').disabled).toBe(true)

    await act(async () => {
      finish()
    })
    await waitFor(() => expect(button('updates.toast.restartNow').disabled).toBe(false))
    expect(api.installUpdate).toHaveBeenCalledTimes(1)
  })

  it('shows an inline alert and stays visible when the action fails', async () => {
    const api = installApi()
    api.installUpdate.mockRejectedValueOnce(new Error('install refused'))
    useUpdateStore.setState({ state: updateState({ status: 'ready', version: '0.2.0' }) })
    render(<UpdateToast />)

    fireEvent.click(button('updates.toast.restartNow'))
    const alert = await within(toast()).findByRole('alert')
    const primary = within(alert).getByText(label('updates.toast.actionError'))
    const detail = within(alert).getByText('install refused')
    expect(primary).not.toBe(detail)
    expect(alert.textContent).toContain(label('updates.toast.actionError'))
    expect(alert.textContent).toContain('install refused')
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(toast()).toBeTruthy()
    expect(useUpdateStore.getState().error).toBe('install refused')
    await waitFor(() => expect(button('updates.toast.restartNow').disabled).toBe(false))
  })

  it('stays mounted and updates progress when state pushes arrive', () => {
    const api = installApi()
    useUpdateStore.setState({
      state: updateState({ status: 'downloading', version: '0.2.0', percent: 10 })
    })
    render(<UpdateToast />)
    const root = toast()
    const live = screen.getByRole('status')
    expect(
      within(root).getByText(label('updates.toast.downloadingPercent', { percent: 10 }), {
        selector: 'p'
      })
    ).toBeTruthy()
    expect(live.textContent).toBe(label('updates.toast.downloading'))

    act(() => {
      useUpdateStore.setState({
        state: updateState({ status: 'downloading', version: '0.2.0', percent: 80 })
      })
    })

    expect(toast()).toBe(root)
    expect(root.isConnected).toBe(true)
    expect(
      within(root).getByText(label('updates.toast.downloadingPercent', { percent: 80 }), {
        selector: 'p'
      })
    ).toBeTruthy()
    expect(root.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('80')
    expect(screen.getByRole('status')).toBe(live)
    expect(live.textContent).toBe(label('updates.toast.downloading'))
    expect(api.installUpdate).not.toHaveBeenCalled()
    expect(api.dismissUpdate).not.toHaveBeenCalled()
  })
})
