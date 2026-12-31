// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import type {
  UpdatePreferenceField,
  UpdateSettingsPatch,
  UpdateState
} from '../../../../shared/update'
import { useAppStore } from '@/stores/app-store'
import { stopUpdateStore, useUpdateStore } from '@/stores/update-store'
import { SettingsNav } from './settings-nav'
import { SettingsPane } from './settings-pane'
import { UpdatesSettings } from './updates-settings'

const initialState = useAppStore.getState()

const BASE_STATE: UpdateState = {
  status: 'idle',
  supported: true,
  currentVersion: '1.2.3'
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

let api: ReturnType<typeof installApi>
let save: ReturnType<typeof vi.fn>

function installSave(): ReturnType<typeof vi.fn> {
  const mock = vi.fn(
    async (field: UpdatePreferenceField, patch: UpdateSettingsPatch): Promise<boolean> => {
      useAppStore.setState({
        updatePreferencePending: field,
        updatePreferenceError: null
      })
      useAppStore.setState((state) => ({
        autoUpdateCheck: patch.autoCheck ?? state.autoUpdateCheck,
        updateCheckMinutes: patch.intervalMinutes ?? state.updateCheckMinutes,
        updateChannel: patch.channel ?? state.updateChannel,
        updatePreferencePending: null
      }))
      return true
    }
  )
  useAppStore.setState({ setUpdates: mock })
  return mock
}

function failNextSave(): void {
  save.mockImplementationOnce(async (field: UpdatePreferenceField): Promise<boolean> => {
    useAppStore.setState({
      updatePreferencePending: null,
      updatePreferenceError: field
    })
    return false
  })
}

function resetUpdateStore(): void {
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
  resetUpdateStore()
  useAppStore.setState({
    appVersion: '1.2.3',
    autoUpdateCheck: true,
    updateCheckMinutes: 30,
    updateChannel: 'stable',
    updatePreferencePending: null,
    updatePreferenceError: null,
    screenLoaded: true,
    settingsSection: 'general',
    error: null
  })
  api = installApi()
  save = installSave()
})

afterEach(() => {
  cleanup()
  resetUpdateStore()
  useAppStore.setState(initialState, true)
  vi.restoreAllMocks()
})

function channelSelect(): HTMLButtonElement {
  return screen.getByRole('combobox', {
    name: label('settings.updates.channel')
  }) as HTMLButtonElement
}

function channelDescription(): HTMLElement {
  const id = channelSelect().getAttribute('aria-describedby')
  if (!id) throw new Error('channel select has no description')
  const node = document.getElementById(id)
  if (!node) throw new Error('channel description is missing')
  return node
}

function autoCheckSwitch(): HTMLButtonElement {
  return screen.getByRole('switch', {
    name: label('settings.updates.autoCheck')
  }) as HTMLButtonElement
}

function intervalInput(): HTMLInputElement {
  return screen.getByRole('spinbutton', {
    name: label('settings.updates.interval')
  }) as HTMLInputElement
}

function checkButton(
  nameKey: 'settings.updates.checkNow' | 'settings.updates.checkPending'
): HTMLButtonElement {
  return screen.getByRole('button', { name: label(nameKey) }) as HTMLButtonElement
}

function restartButton(
  nameKey: 'settings.updates.restartNow' | 'settings.updates.restartPending'
): HTMLButtonElement {
  return screen.getByRole('button', { name: label(nameKey) }) as HTMLButtonElement
}

function retryButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('settings.updates.retry')
  }) as HTMLButtonElement
}

describe('UpdatesSettings', () => {
  it('renders the saved channel, auto-check, interval and version', () => {
    useUpdateStore.setState({ state: updateState({ status: 'idle' }) })
    useAppStore.setState({
      appVersion: '9.9.9',
      autoUpdateCheck: true,
      updateCheckMinutes: 45,
      updateChannel: 'prerelease'
    })
    render(<UpdatesSettings />)

    expect(screen.getByRole('region', { name: label('settings.updates.section') })).toBeTruthy()
    expect(screen.getByText('9.9.9')).toBeTruthy()
    expect(channelSelect().textContent).toContain(label('settings.updates.channelPrerelease'))
    expect(autoCheckSwitch().getAttribute('aria-checked')).toBe('true')
    expect(intervalInput().value).toBe('45')
    expect(intervalInput().disabled).toBe(false)
  })

  it('shows the version unavailable fallback without a known version', () => {
    useAppStore.setState({ appVersion: '' })
    render(<UpdatesSettings />)
    expect(screen.getByText(label('settings.updates.versionUnavailable'))).toBeTruthy()
  })

  it('saves the channel and reflects the returned settings', async () => {
    useUpdateStore.setState({ state: updateState({ status: 'idle' }) })
    const user = userEvent.setup()
    render(<UpdatesSettings />)
    const trigger = channelSelect()
    trigger.focus()
    await user.keyboard('{ArrowDown}')
    await user.click(
      await screen.findByRole('option', {
        name: label('settings.updates.channelPrerelease')
      })
    )

    await waitFor(() => expect(save).toHaveBeenCalledWith('channel', { channel: 'prerelease' }))
    await waitFor(() =>
      expect(channelSelect().textContent).toContain(label('settings.updates.channelPrerelease'))
    )
    expect(useAppStore.getState().updateChannel).toBe('prerelease')
  })

  it('saves the auto-check toggle', async () => {
    render(<UpdatesSettings />)
    fireEvent.click(autoCheckSwitch())

    await waitFor(() => expect(save).toHaveBeenCalledWith('autoCheck', { autoCheck: false }))
    await waitFor(() => expect(autoCheckSwitch().getAttribute('aria-checked')).toBe('false'))
  })

  it.each(['4', '1441', 'abc'])(
    'rejects the invalid interval %s inline without saving',
    async (raw) => {
      render(<UpdatesSettings />)
      const input = intervalInput()
      fireEvent.change(input, { target: { value: raw } })
      fireEvent.blur(input)

      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain(label('settings.updates.intervalInvalid'))
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(alert.id)
      expect(save).not.toHaveBeenCalled()
    }
  )

  it('saves a valid interval once on blur', async () => {
    render(<UpdatesSettings />)
    const input = intervalInput()
    fireEvent.change(input, { target: { value: '45' } })
    fireEvent.blur(input)

    await waitFor(() => expect(save).toHaveBeenCalledWith('interval', { intervalMinutes: 45 }))
    expect(save).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(intervalInput().value).toBe('45'))
    expect(intervalInput().getAttribute('aria-invalid')).toBeNull()

    fireEvent.blur(intervalInput())
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('saves a valid interval on Enter', async () => {
    render(<UpdatesSettings />)
    const input = intervalInput()
    fireEvent.change(input, { target: { value: '60' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(save).toHaveBeenCalledWith('interval', { intervalMinutes: 60 }))
    expect(save).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(intervalInput().value).toBe('60'))
  })

  it('disables the interval input while auto-check is off', () => {
    useAppStore.setState({ autoUpdateCheck: false, updateCheckMinutes: 45 })
    render(<UpdatesSettings />)

    expect(autoCheckSwitch().getAttribute('aria-checked')).toBe('false')
    expect(intervalInput().disabled).toBe(true)
    expect(intervalInput().value).toBe('45')
  })

  it('gates preferences before saved settings load', () => {
    useUpdateStore.setState({ state: updateState({ status: 'idle' }) })
    useAppStore.setState({ screenLoaded: false })
    render(<UpdatesSettings />)
    const region = screen.getByRole('region', { name: label('settings.updates.section') })

    expect(channelSelect().disabled).toBe(true)
    expect(autoCheckSwitch().disabled).toBe(true)
    expect(autoCheckSwitch().getAttribute('aria-checked')).toBe('false')
    expect(intervalInput().disabled).toBe(true)
    expect(intervalInput().value).toBe('')
    expect(region.parentElement?.getAttribute('aria-busy')).toBe('true')

    act(() => {
      useAppStore.setState({ screenLoaded: true })
    })

    expect(channelSelect().disabled).toBe(false)
    expect(autoCheckSwitch().disabled).toBe(false)
    expect(intervalInput().disabled).toBe(false)
    expect(intervalInput().value).toBe('30')
    expect(region.parentElement?.getAttribute('aria-busy')).toBe('false')
  })

  it('shows an inline save error and keeps the saved channel when saving fails', async () => {
    failNextSave()
    useUpdateStore.setState({ state: updateState({ status: 'idle' }) })
    const user = userEvent.setup()
    render(<UpdatesSettings />)
    const trigger = channelSelect()
    trigger.focus()
    await user.keyboard('{ArrowDown}')
    await user.click(
      await screen.findByRole('option', {
        name: label('settings.updates.channelPrerelease')
      })
    )

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.updates.saveError'))
    expect(save).toHaveBeenCalledWith('channel', { channel: 'prerelease' })
    expect(channelSelect().textContent).toContain(label('settings.updates.channelStable'))
    expect(useAppStore.getState().updateChannel).toBe('stable')
  })

  it('keeps the saved interval and reports a failed interval save', async () => {
    failNextSave()
    render(<UpdatesSettings />)
    const input = intervalInput()
    fireEvent.change(input, { target: { value: '45' } })
    fireEvent.blur(input)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.updates.saveError'))
    await waitFor(() => expect(intervalInput().value).toBe('30'))
    expect(intervalInput().getAttribute('aria-describedby')?.split(' ')).toContain(alert.id)
    expect(useAppStore.getState().updateCheckMinutes).toBe(30)
  })

  const STATUS_CASES: Array<{
    name: string
    state: UpdateState | null
    loading?: boolean
    error?: string | null
    text: string
    alert?: boolean
    message?: string
  }> = [
    {
      name: 'loading',
      state: null,
      loading: true,
      text: label('settings.updates.loading')
    },
    {
      name: 'load error',
      state: null,
      error: 'Offline',
      text: label('settings.updates.loadError'),
      alert: true,
      message: 'Offline'
    },
    {
      name: 'idle',
      state: null,
      text: label('settings.updates.idle')
    },
    {
      name: 'checking',
      state: updateState({ status: 'checking' }),
      text: label('settings.updates.checking')
    },
    {
      name: 'up-to-date',
      state: updateState({ status: 'up-to-date' }),
      text: label('settings.updates.upToDate')
    },
    {
      name: 'ready',
      state: updateState({ status: 'ready', version: '2.0.0' }),
      text: label('settings.updates.ready')
    },
    {
      name: 'error',
      state: updateState({ status: 'error', message: 'Signature mismatch' }),
      text: label('settings.updates.error'),
      alert: true,
      message: 'Signature mismatch'
    },
    {
      name: 'unsupported',
      state: updateState({ status: 'idle', supported: false }),
      text: label('settings.updates.unsupported')
    }
  ]

  it.each(STATUS_CASES.map((item) => [item.name, item] as const))(
    'maps the %s status',
    (_name, item) => {
      useUpdateStore.setState({
        state: item.state,
        loading: item.loading ?? false,
        error: item.error ?? null
      })
      render(<UpdatesSettings />)

      expect(screen.getByRole('status').textContent).toContain(item.text)
      if (item.alert) {
        expect(screen.getByRole('alert').textContent).toContain(item.text)
      } else {
        const visible = screen
          .getAllByText(item.text)
          .filter((element) => element.getAttribute('role') !== 'status')
        expect(visible.length).toBeGreaterThan(0)
      }
      if (item.message) {
        expect(screen.getByRole('alert').textContent).toContain(item.message)
      }
    }
  )

  it('shows download percent progress and the target version', () => {
    useUpdateStore.setState({
      state: updateState({ status: 'downloading', version: '2.0.0', percent: 46 })
    })
    render(<UpdatesSettings />)

    expect(screen.getByRole('status').textContent).toContain(label('settings.updates.downloading'))
    expect(
      screen.getAllByText(label('settings.updates.downloadingPercent', { percent: 46 })).length
    ).toBeGreaterThan(0)
    const progress = screen.getByRole('progressbar', {
      name: label('updates.toast.progress')
    })
    expect(progress.getAttribute('aria-valuemin')).toBe('0')
    expect(progress.getAttribute('aria-valuemax')).toBe('100')
    expect(progress.getAttribute('aria-valuenow')).toBe('46')
    expect(
      screen.getByText(label('settings.updates.targetVersion', { version: '2.0.0' }))
    ).toBeTruthy()
  })

  it('shows download progress without a value when the percent is missing', () => {
    useUpdateStore.setState({
      state: updateState({ status: 'downloading', version: '2.0.0' })
    })
    render(<UpdatesSettings />)

    expect(screen.getAllByText(label('settings.updates.downloading')).length).toBeGreaterThan(0)
    const progress = screen.getByRole('progressbar', {
      name: label('updates.toast.progress')
    })
    expect(progress.getAttribute('aria-valuenow')).toBeNull()
  })

  it.each(['idle', 'checking', 'downloading', 'up-to-date', 'error'] as const)(
    'hides Restart now while the update is %s',
    (status) => {
      useUpdateStore.setState({ state: updateState({ status }) })
      render(<UpdatesSettings />)
      expect(
        screen.queryByRole('button', { name: label('settings.updates.restartNow') })
      ).toBeNull()
    }
  )

  it('offers Restart now for a ready update even after Later, and installs on click', async () => {
    useUpdateStore.setState({
      state: updateState({ status: 'ready', version: '2.0.0', dismissed: true })
    })
    render(<UpdatesSettings />)

    const restart = restartButton('settings.updates.restartNow')
    expect(restart.disabled).toBe(false)
    expect(checkButton('settings.updates.checkNow').disabled).toBe(true)
    fireEvent.click(restart)
    await waitFor(() => expect(api.installUpdate).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(restartButton('settings.updates.restartNow').disabled).toBe(false))
  })

  it('disables Check now while the update is downloading', () => {
    useUpdateStore.setState({
      state: updateState({ status: 'downloading', version: '2.0.0', percent: 40 })
    })
    render(<UpdatesSettings />)
    expect(checkButton('settings.updates.checkNow').disabled).toBe(true)
    expect(screen.queryByRole('button', { name: label('settings.updates.restartNow') })).toBeNull()
  })

  it('disables update actions while an update preference is saving', () => {
    useAppStore.setState({ updatePreferencePending: 'channel' })
    useUpdateStore.setState({ state: updateState({ status: 'idle' }) })
    const idle = render(<UpdatesSettings />)
    expect(checkButton('settings.updates.checkNow').disabled).toBe(true)
    idle.unmount()

    useUpdateStore.setState({ state: updateState({ status: 'ready', version: '2.0.0' }) })
    render(<UpdatesSettings />)
    expect(checkButton('settings.updates.checkNow').disabled).toBe(true)
    expect(restartButton('settings.updates.restartNow').disabled).toBe(true)
  })

  it('shows load failure detail and retries loading the update state', async () => {
    let finish!: (next: UpdateState) => void
    api.getUpdateState.mockImplementationOnce(
      () =>
        new Promise<UpdateState>((resolve) => {
          finish = resolve
        })
    )
    useUpdateStore.setState({ state: null, loading: false, error: 'bridge unavailable' })
    render(<UpdatesSettings />)

    const alert = screen.getByRole('alert')
    const primary = within(alert).getByText(label('settings.updates.loadError'))
    const detail = within(alert).getByText('bridge unavailable')
    expect(primary).not.toBe(detail)
    expect(alert.textContent).toContain(label('settings.updates.loadError'))
    expect(alert.textContent).toContain('bridge unavailable')
    const retry = retryButton()
    expect(retry.disabled).toBe(false)

    fireEvent.click(retry)
    await waitFor(() => expect(api.getUpdateState).toHaveBeenCalledTimes(1))
    expect(useUpdateStore.getState().loading).toBe(true)
    expect(useUpdateStore.getState().error).toBeNull()
    expect(screen.queryByRole('button', { name: label('settings.updates.retry') })).toBeNull()

    await act(async () => {
      finish(updateState({ status: 'up-to-date' }))
    })
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain(label('settings.updates.upToDate'))
    )
    expect(useUpdateStore.getState().error).toBeNull()
    expect(useUpdateStore.getState().state?.status).toBe('up-to-date')
    expect(screen.queryByRole('button', { name: label('settings.updates.retry') })).toBeNull()
  })

  it('moves focus to the status row after Retry and keeps it there on success', async () => {
    let finish!: (next: UpdateState) => void
    api.getUpdateState.mockImplementationOnce(
      () =>
        new Promise<UpdateState>((resolve) => {
          finish = resolve
        })
    )
    useUpdateStore.setState({ state: null, loading: false, error: 'bridge unavailable' })
    render(<UpdatesSettings />)

    expect(document.activeElement).toBe(document.body)
    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getUpdateState).toHaveBeenCalledTimes(1))
    const status = screen.getByRole('status').parentElement as HTMLElement
    expect(status.tabIndex).toBe(-1)
    expect(status.getAttribute('aria-label')).toBe(label('settings.updates.status'))
    await waitFor(() => expect(document.activeElement).toBe(status))

    await act(async () => {
      finish(updateState({ status: 'up-to-date' }))
    })
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain(label('settings.updates.upToDate'))
    )
    expect(document.activeElement).toBe(status)
  })

  it('returns focus to Retry when the retry load fails again', async () => {
    let reject!: (reason?: unknown) => void
    api.getUpdateState.mockImplementationOnce(
      () =>
        new Promise<UpdateState>((resolve, fail) => {
          void resolve
          reject = fail
        })
    )
    useUpdateStore.setState({ state: null, loading: false, error: 'bridge unavailable' })
    render(<UpdatesSettings />)

    expect(document.activeElement).toBe(document.body)
    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getUpdateState).toHaveBeenCalledTimes(1))
    const status = screen.getByRole('status').parentElement as HTMLElement
    await waitFor(() => expect(document.activeElement).toBe(status))

    await act(async () => {
      reject(new Error('still offline'))
    })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: label('settings.updates.retry') })).toBeTruthy()
    )
    const retryAgain = retryButton()
    expect(document.activeElement).toBe(retryAgain)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(label('settings.updates.loadError'))
    expect(alert.textContent).toContain('still offline')
  })

  it('leaves focus on a preference control moved to during a pending retry', async () => {
    let reject!: (reason?: unknown) => void
    api.getUpdateState.mockImplementationOnce(
      () =>
        new Promise<UpdateState>((resolve, fail) => {
          void resolve
          reject = fail
        })
    )
    useUpdateStore.setState({ state: null, loading: false, error: 'bridge unavailable' })
    render(<UpdatesSettings />)

    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getUpdateState).toHaveBeenCalledTimes(1))
    const status = screen.getByRole('status').parentElement as HTMLElement
    await waitFor(() => expect(document.activeElement).toBe(status))

    const preference = autoCheckSwitch()
    act(() => {
      preference.focus()
    })
    expect(document.activeElement).toBe(preference)

    await act(async () => {
      reject(new Error('still offline'))
    })
    await waitFor(() =>
      expect(screen.getByRole('button', { name: label('settings.updates.retry') })).toBeTruthy()
    )
    expect(preference).toBe(autoCheckSwitch())
    expect(document.activeElement).toBe(preference)
    expect(screen.getByRole('alert').textContent).toContain('still offline')
  })

  it('hides Retry while loading or when a snapshot exists', () => {
    useUpdateStore.setState({ state: null, loading: true, error: 'Offline' })
    const loading = render(<UpdatesSettings />)
    expect(screen.queryByRole('button', { name: label('settings.updates.retry') })).toBeNull()
    loading.unmount()

    useUpdateStore.setState({
      state: updateState({ status: 'idle' }),
      loading: false,
      error: null
    })
    render(<UpdatesSettings />)
    expect(screen.queryByRole('button', { name: label('settings.updates.retry') })).toBeNull()
  })

  it('disables Retry while a preference or update action is pending', () => {
    useUpdateStore.setState({ state: null, loading: false, error: 'Offline' })
    useAppStore.setState({ updatePreferencePending: 'interval' })
    const preference = render(<UpdatesSettings />)
    expect(retryButton().disabled).toBe(true)
    preference.unmount()

    useAppStore.setState({ updatePreferencePending: null })
    useUpdateStore.setState({ action: 'check' })
    render(<UpdatesSettings />)
    expect(retryButton().disabled).toBe(true)
  })

  it('shows the localized action error detail with an existing snapshot', () => {
    useUpdateStore.setState({
      state: updateState({ status: 'up-to-date' }),
      loading: false,
      error: 'connection reset'
    })
    render(<UpdatesSettings />)

    const alert = screen.getByRole('alert')
    const primary = within(alert).getByText(label('settings.updates.actionError'))
    const detail = within(alert).getByText('connection reset')
    expect(primary).not.toBe(detail)
    expect(alert.textContent).toContain(label('settings.updates.actionError'))
    expect(alert.textContent).toContain('connection reset')
    expect(screen.queryByRole('button', { name: label('settings.updates.retry') })).toBeNull()
  })

  it('checks for updates and guards duplicate clicks while pending', async () => {
    let finish!: (next: UpdateState) => void
    api.checkForUpdates.mockImplementationOnce(
      () =>
        new Promise<UpdateState>((resolve) => {
          finish = resolve
        })
    )
    useUpdateStore.setState({ state: updateState({ status: 'idle' }) })
    render(<UpdatesSettings />)

    const check = checkButton('settings.updates.checkNow')
    act(() => {
      fireEvent.click(check)
      fireEvent.click(check)
    })
    await waitFor(() => expect(api.checkForUpdates).toHaveBeenCalledTimes(1))

    const pending = checkButton('settings.updates.checkPending')
    expect(pending.disabled).toBe(true)
    expect(pending.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(pending)
    expect(api.checkForUpdates).toHaveBeenCalledTimes(1)

    await act(async () => {
      finish(updateState({ status: 'up-to-date' }))
    })
    await waitFor(() => expect(checkButton('settings.updates.checkNow').disabled).toBe(false))
    expect(useUpdateStore.getState().state?.status).toBe('up-to-date')
    expect(api.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('locks only the channel select while the status is unknown or active', () => {
    const states: Array<UpdateState | null> = [
      null,
      updateState({ status: 'checking' }),
      updateState({ status: 'downloading', version: '2.0.0', percent: 30 }),
      updateState({ status: 'ready', version: '2.0.0' })
    ]
    for (const state of states) {
      useUpdateStore.setState({ state })
      const view = render(<UpdatesSettings />)
      expect(channelSelect().disabled).toBe(true)
      expect(channelDescription().textContent).toContain(label('settings.updates.channelBusy'))
      expect(channelDescription().textContent).not.toContain(
        label('settings.updates.channelDetail')
      )
      expect(autoCheckSwitch().disabled).toBe(false)
      expect(intervalInput().disabled).toBe(false)
      view.unmount()
    }
  })

  it('keeps the channel select editable for inactive and unsupported states', () => {
    for (const state of [
      updateState({ status: 'idle' }),
      updateState({ status: 'up-to-date' }),
      updateState({ status: 'error', message: 'Offline' }),
      updateState({ status: 'idle', supported: false }),
      updateState({ status: 'ready', version: '2.0.0', supported: false })
    ]) {
      useUpdateStore.setState({ state })
      const view = render(<UpdatesSettings />)
      expect(channelSelect().disabled).toBe(false)
      expect(channelDescription().textContent).toContain(label('settings.updates.channelDetail'))
      expect(channelDescription().textContent).not.toContain(label('settings.updates.channelBusy'))
      view.unmount()
    }
  })

  it('disables update actions but keeps preferences editable when unsupported', async () => {
    useUpdateStore.setState({
      state: updateState({ status: 'idle', supported: false })
    })
    render(<UpdatesSettings />)

    expect(screen.getAllByText(label('settings.updates.unsupported')).length).toBeGreaterThan(0)
    expect(checkButton('settings.updates.checkNow').disabled).toBe(true)
    expect(channelSelect().disabled).toBe(false)
    expect(autoCheckSwitch().disabled).toBe(false)
    expect(intervalInput().disabled).toBe(false)

    fireEvent.click(autoCheckSwitch())
    await waitFor(() => expect(save).toHaveBeenCalledWith('autoCheck', { autoCheck: false }))
  })

  it('disables Restart now for a ready update in an unsupported build', () => {
    useUpdateStore.setState({
      state: updateState({ status: 'ready', version: '2.0.0', supported: false })
    })
    render(<UpdatesSettings />)

    expect(checkButton('settings.updates.checkNow').disabled).toBe(true)
    expect(restartButton('settings.updates.restartNow').disabled).toBe(true)
    expect(channelSelect().disabled).toBe(false)
    expect(channelDescription().textContent).toContain(label('settings.updates.channelDetail'))
    expect(channelDescription().textContent).not.toContain(label('settings.updates.channelBusy'))
  })

  it('places Storage after General and Updates after Storage', () => {
    const select = vi.fn()
    render(<SettingsNav tab="updates" onSelect={select} />)
    const buttons = screen.getAllByRole('button')
    const index = buttons.findIndex(
      (button) => button.textContent === label('settings.tabs.updates')
    )
    expect(index).toBeGreaterThan(-1)
    expect(buttons[index - 1].textContent).toBe(label('settings.tabs.storage'))
    expect(buttons[index - 2].textContent).toBe(label('settings.tabs.general'))
    expect(buttons[index + 1].textContent).toBe(label('settings.tabs.memory'))
    expect(buttons[index + 2].textContent).toBe(label('settings.tabs.appearance'))
    expect(buttons[index].getAttribute('aria-current')).toBe('page')
    fireEvent.click(buttons[index])
    expect(select).toHaveBeenCalledWith('updates')
  })

  it('renders the Updates page for the updates settings tab', () => {
    useAppStore.setState({ settingsSection: 'updates' })
    render(<SettingsPane />)
    expect(screen.getByRole('region', { name: label('settings.updates.section') })).toBeTruthy()
    expect(channelSelect()).toBeTruthy()
  })
})
