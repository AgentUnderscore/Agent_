// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label, type LabelKey } from '../../../../shared/labels'
import {
  DEFAULT_SCREEN_THRESHOLDS,
  applyScreenSettingsPatch,
  resolveScreenSettings,
  type ScreenCheckInfo,
  type ScreenSettingsPatch
} from '../../../../shared/screen-settings'
import { useAppStore } from '@/stores/app-store'
import { ScreenSettings } from './screen-settings'
import { SettingsNav } from './settings-nav'
import { SettingsPane } from './settings-pane'

const CHECKS: ScreenCheckInfo[] = [
  {
    id: 'ignore-instructions',
    category: 'Injection',
    description: 'Looks for override wording.',
    confidence: 0.9,
    enabled: true
  },
  {
    id: 'exfil-url',
    category: 'Exfiltration',
    description: 'Looks for data URLs in replies.',
    confidence: 0.7,
    enabled: true
  },
  {
    id: 'role-play',
    category: 'Injection',
    description: 'Looks for role framing.',
    confidence: 0.8,
    enabled: false
  }
]

const THRESHOLD_LABELS: LabelKey[] = [
  'settings.screen.deterministicFinding',
  'settings.screen.jevCombined',
  'settings.screen.jevInjection',
  'settings.screen.jevSteering',
  'settings.screen.jevExfil'
]

const initialState = useAppStore.getState()

function applyPatch(patch: ScreenSettingsPatch): void {
  useAppStore.setState((state) => ({ screen: applyScreenSettingsPatch(state.screen, patch) }))
}

function updateScreen(settings: Parameters<typeof resolveScreenSettings>[0]): void {
  useAppStore.setState({ screen: resolveScreenSettings(settings) })
}

beforeEach(() => {
  useAppStore.setState({
    screenLoaded: true,
    screen: resolveScreenSettings(),
    screenChecks: CHECKS,
    screenChecksLoaded: true,
    screenChecksError: null,
    screenSavePending: null,
    screenSaveError: null,
    settingsSection: 'general',
    error: null,
    loadScreenChecks: vi.fn(async () => {}),
    setScreenSaveState: vi.fn((pending: string | null, error: string | null) => {
      useAppStore.setState({ screenSavePending: pending, screenSaveError: error })
    }),
    setScreen: vi.fn(async (patch: ScreenSettingsPatch) => {
      applyPatch(patch)
    })
  })
})

afterEach(() => {
  cleanup()
  useAppStore.setState(initialState, true)
  vi.restoreAllMocks()
})

function master(): HTMLButtonElement {
  return screen.getByRole('switch', { name: label('settings.screen.enabled') })
}

function deterministic(): HTMLButtonElement {
  return screen.getByRole('switch', { name: label('settings.screen.deterministic') })
}

function jev(): HTMLButtonElement {
  return screen.getByRole('switch', { name: label('settings.screen.jev') })
}

function check(id: string): HTMLButtonElement {
  return screen.getByRole('switch', { name: label('settings.screen.checkLabel', { id }) })
}

function threshold(key: LabelKey): HTMLButtonElement {
  return screen.getByRole('combobox', { name: label(key) })
}

describe('Screen settings', () => {
  it('places Screening after A2UI and before the Harnesses and Agents groups and selects it', () => {
    const select = vi.fn()
    render(<SettingsNav tab="screen" onSelect={select} />)
    const buttons = screen.getAllByRole('button')
    const index = buttons.findIndex(
      (button) => button.textContent === label('settings.tabs.screening')
    )
    expect(index).toBeGreaterThan(-1)
    expect(buttons[index - 1].textContent).toBe(label('settings.tabs.a2ui'))
    expect(buttons[index + 1].textContent).toBe(label('settings.tabs.harnesses'))
    expect(buttons[index + 2].textContent).toBe(label('settings.tabs.opencode'))
    expect(buttons[index + 3].textContent).toBe(label('settings.tabs.agents'))
    expect(buttons[index].getAttribute('aria-current')).toBe('page')
    fireEvent.click(buttons[index])
    expect(select).toHaveBeenCalledWith('screen')
  })

  it('renders the Screening page for the screen settings tab', () => {
    useAppStore.setState({ settingsSection: 'screen' })
    render(<SettingsPane />)
    expect(screen.getByRole('region', { name: label('settings.screen.section') })).toBeTruthy()
    expect(master()).toBeTruthy()
  })

  it('shows a loading status and disables every control before saved preferences load', () => {
    useAppStore.setState({ screenLoaded: false, screenSavePending: null })
    render(<ScreenSettings />)
    expect(screen.getByRole('status').textContent).toContain(label('settings.screen.loading'))
    expect(master().disabled).toBe(true)
    expect(deterministic().disabled).toBe(true)
    expect(jev().disabled).toBe(true)
    for (const key of THRESHOLD_LABELS) expect(threshold(key).disabled).toBe(true)
    for (const item of CHECKS) expect(check(item.id).disabled).toBe(true)
    expect(master().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true')
    act(() => {
      useAppStore.setState({ screenLoaded: true })
    })
    expect(master().disabled).toBe(false)
    expect(deterministic().disabled).toBe(false)
    expect(threshold('settings.screen.deterministicFinding').disabled).toBe(false)
    expect(check('ignore-instructions').disabled).toBe(false)
    expect(master().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('false')
    expect(screen.queryByText(label('settings.screen.loading'))).toBeNull()
  })

  it('disables every dependent control when the master switch is off without losing values', async () => {
    updateScreen({
      disabledChecks: ['ignore-instructions'],
      thresholds: { ...DEFAULT_SCREEN_THRESHOLDS, jevCombined: 0.7, jevExfil: 4 }
    })
    render(<ScreenSettings />)
    expect(deterministic().disabled).toBe(false)
    expect(jev().disabled).toBe(false)
    expect(threshold('settings.screen.deterministicFinding').disabled).toBe(false)
    expect(threshold('settings.screen.jevCombined').textContent).toContain('70%')
    expect(check('ignore-instructions').getAttribute('aria-checked')).toBe('false')
    expect(check('role-play').getAttribute('aria-checked')).toBe('true')

    fireEvent.click(master())
    await waitFor(() => expect(master().getAttribute('aria-checked')).toBe('false'))
    expect(useAppStore.getState().setScreen).toHaveBeenCalledWith({ enabled: false })
    expect(master().disabled).toBe(false)

    expect(deterministic().disabled).toBe(true)
    expect(jev().disabled).toBe(true)
    for (const key of THRESHOLD_LABELS) expect(threshold(key).disabled).toBe(true)
    for (const item of CHECKS) expect(check(item.id).disabled).toBe(true)
    expect(deterministic().getAttribute('aria-checked')).toBe('true')
    expect(jev().getAttribute('aria-checked')).toBe('true')
    expect(threshold('settings.screen.jevCombined').textContent).toContain('70%')
    expect(threshold('settings.screen.jevExfil').textContent).toContain('4')
    expect(check('ignore-instructions').getAttribute('aria-checked')).toBe('false')
    expect(check('role-play').getAttribute('aria-checked')).toBe('true')
  })

  it('disables only the matching detector dependents when a detector is off', async () => {
    render(<ScreenSettings />)
    fireEvent.click(deterministic())
    await waitFor(() => expect(deterministic().getAttribute('aria-checked')).toBe('false'))
    expect(deterministic().disabled).toBe(false)
    expect(threshold('settings.screen.deterministicFinding').disabled).toBe(true)
    for (const item of CHECKS) expect(check(item.id).disabled).toBe(true)
    expect(threshold('settings.screen.deterministicFinding').textContent).toContain('80%')
    expect(check('role-play').getAttribute('aria-checked')).toBe('true')
    expect(jev().disabled).toBe(false)
    expect(threshold('settings.screen.jevCombined').disabled).toBe(false)
    expect(threshold('settings.screen.jevExfil').disabled).toBe(false)

    fireEvent.click(jev())
    await waitFor(() => expect(jev().getAttribute('aria-checked')).toBe('false'))
    expect(jev().disabled).toBe(false)
    expect(threshold('settings.screen.jevCombined').disabled).toBe(true)
    expect(threshold('settings.screen.jevExfil').disabled).toBe(true)
    expect(threshold('settings.screen.jevCombined').textContent).toContain('80%')
    expect(master().disabled).toBe(false)
  })

  it('toggles checks by disabled-list membership and preserves unknown disabled ids', async () => {
    updateScreen({ disabledChecks: ['unknown-check', 'ignore-instructions'] })
    render(<ScreenSettings />)
    expect(check('ignore-instructions').getAttribute('aria-checked')).toBe('false')
    expect(check('role-play').getAttribute('aria-checked')).toBe('true')

    fireEvent.click(check('role-play'))
    await waitFor(() => expect(check('role-play').getAttribute('aria-checked')).toBe('false'))
    expect(useAppStore.getState().setScreen).toHaveBeenLastCalledWith({
      disabledChecks: ['unknown-check', 'ignore-instructions', 'role-play']
    })

    fireEvent.click(check('ignore-instructions'))
    await waitFor(() =>
      expect(check('ignore-instructions').getAttribute('aria-checked')).toBe('true')
    )
    expect(useAppStore.getState().setScreen).toHaveBeenLastCalledWith({
      disabledChecks: ['unknown-check', 'role-play']
    })
    expect(useAppStore.getState().screen.disabledChecks).toContain('unknown-check')
  })

  it('groups checks by first category appearance while keeping catalog order', () => {
    render(<ScreenSettings />)
    const checkNames = CHECKS.map((item) => label('settings.screen.checkLabel', { id: item.id }))
    const names = screen
      .getAllByRole('switch')
      .map((item) => item.getAttribute('aria-label'))
      .filter((name): name is string => name !== null && checkNames.includes(name))
    expect(screen.getByText(label('settings.screen.checks'))).toBeTruthy()
    expect(names).toEqual([
      label('settings.screen.checkLabel', { id: 'ignore-instructions' }),
      label('settings.screen.checkLabel', { id: 'role-play' }),
      label('settings.screen.checkLabel', { id: 'exfil-url' })
    ])
  })

  it('shows the empty checks state only once the catalog has loaded', () => {
    useAppStore.setState({ screenChecks: [], screenChecksLoaded: false })
    render(<ScreenSettings />)
    expect(screen.queryByText(label('settings.screen.checksEmpty'))).toBeNull()
    act(() => {
      useAppStore.setState({ screenChecksLoaded: true })
    })
    expect(screen.getByText(label('settings.screen.checksEmpty'))).toBeTruthy()
  })

  it('shows a catalog loading status and no empty state before checks load', () => {
    useAppStore.setState({ screenChecks: [], screenChecksLoaded: false, screenChecksError: null })
    render(<ScreenSettings />)
    expect(screen.getByRole('status').textContent).toContain(label('settings.screen.checksLoading'))
    expect(screen.queryByText(label('settings.screen.checksEmpty'))).toBeNull()
  })

  it('shows a catalog load error with a usable retry that calls loadScreenChecks', () => {
    const loadScreenChecks = vi.fn(async () => {})
    useAppStore.setState({
      screenChecks: [],
      screenChecksLoaded: false,
      screenChecksError: 'Offline',
      screenSavePending: 'enabled',
      loadScreenChecks
    })
    render(<ScreenSettings />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(label('settings.screen.checksLoadError'))
    expect(screen.queryByText(label('settings.screen.checksEmpty'))).toBeNull()
    expect(screen.queryByText(label('settings.screen.checksLoading'))).toBeNull()
    const retry = screen.getByRole('button', {
      name: label('settings.screen.checksRetry')
    }) as HTMLButtonElement
    expect(retry.disabled).toBe(false)
    fireEvent.click(retry)
    expect(loadScreenChecks).toHaveBeenCalledTimes(1)
  })

  it('submits probability thresholds as exact numeric values', async () => {
    const user = userEvent.setup()
    render(<ScreenSettings />)
    const select = threshold('settings.screen.deterministicFinding')
    select.focus()
    await user.keyboard('{ArrowDown}')
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      label('settings.screen.probabilityOption', { value: 60 }),
      label('settings.screen.probabilityOption', { value: 70 }),
      label('settings.screen.probabilityOption', { value: 80 }),
      label('settings.screen.probabilityOption', { value: 90 })
    ])
    await user.click(
      screen.getByRole('option', {
        name: label('settings.screen.probabilityOption', { value: 60 })
      })
    )
    await waitFor(() =>
      expect(useAppStore.getState().setScreen).toHaveBeenCalledWith({
        thresholds: { deterministicFinding: 0.6 }
      })
    )
    expect(useAppStore.getState().screen.thresholds.deterministicFinding).toBe(0.6)
  })

  it('submits exfiltration threshold values as numbers', async () => {
    const user = userEvent.setup()
    render(<ScreenSettings />)
    const select = threshold('settings.screen.jevExfil')
    select.focus()
    await user.keyboard('{ArrowDown}')
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      label('settings.screen.exfilOption', { value: 2 }),
      label('settings.screen.exfilOption', { value: 3 }),
      label('settings.screen.exfilOption', { value: 4 })
    ])
    await user.click(
      screen.getByRole('option', { name: label('settings.screen.exfilOption', { value: 4 }) })
    )
    await waitFor(() =>
      expect(useAppStore.getState().setScreen).toHaveBeenCalledWith({
        thresholds: { jevExfil: 4 }
      })
    )
    expect(useAppStore.getState().screen.thresholds.jevExfil).toBe(4)
  })

  it('keeps a valid out-of-list saved threshold visible and selectable', async () => {
    updateScreen({
      thresholds: { ...DEFAULT_SCREEN_THRESHOLDS, jevCombined: 0.75, jevExfil: 1 }
    })
    const user = userEvent.setup()
    render(<ScreenSettings />)
    expect(threshold('settings.screen.jevCombined').textContent).toContain(
      label('settings.screen.probabilityOption', { value: 75 })
    )
    expect(threshold('settings.screen.jevExfil').textContent).toContain(
      label('settings.screen.exfilOption', { value: 1 })
    )
    threshold('settings.screen.jevCombined').focus()
    await user.keyboard('{ArrowDown}')
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toContain(
      label('settings.screen.probabilityOption', { value: 75 })
    )
    await user.click(
      screen.getByRole('option', {
        name: label('settings.screen.probabilityOption', { value: 80 })
      })
    )
    await waitFor(() =>
      expect(useAppStore.getState().setScreen).toHaveBeenCalledWith({
        thresholds: { jevCombined: 0.8 }
      })
    )
  })

  it('formats fractional out-of-list probability thresholds without losing precision', async () => {
    updateScreen({
      thresholds: { ...DEFAULT_SCREEN_THRESHOLDS, jevCombined: 0.804 }
    })
    const user = userEvent.setup()
    render(<ScreenSettings />)
    expect(threshold('settings.screen.jevCombined').textContent).toContain(
      label('settings.screen.probabilityOption', { value: 80.4 })
    )
    expect(threshold('settings.screen.deterministicFinding').textContent).toContain(
      label('settings.screen.probabilityOption', { value: 80 })
    )
    threshold('settings.screen.jevCombined').focus()
    await user.keyboard('{ArrowDown}')
    const options = await screen.findAllByRole('option')
    expect(options.map((option) => option.textContent)).toContain(
      label('settings.screen.probabilityOption', { value: 80.4 })
    )
    await user.click(
      screen.getByRole('option', {
        name: label('settings.screen.probabilityOption', { value: 80.4 })
      })
    )
    await waitFor(() =>
      expect(useAppStore.getState().setScreen).toHaveBeenCalledWith({
        thresholds: { jevCombined: 0.804 }
      })
    )
  })

  it('blocks every preference and duplicate writes until persistence settles', async () => {
    let finish!: () => void
    const write = vi.fn(
      (patch: ScreenSettingsPatch) =>
        new Promise<void>((resolve) => {
          finish = () => {
            applyPatch(patch)
            resolve()
          }
        })
    )
    useAppStore.setState({ setScreen: write })
    render(<ScreenSettings />)
    act(() => {
      fireEvent.click(master())
      fireEvent.click(master())
      fireEvent.click(deterministic())
    })
    expect(write).toHaveBeenCalledTimes(1)
    expect(master().disabled).toBe(true)
    expect(deterministic().disabled).toBe(true)
    expect(jev().disabled).toBe(true)
    expect(threshold('settings.screen.deterministicFinding').disabled).toBe(true)
    expect(check('ignore-instructions').disabled).toBe(true)
    expect(master().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(master())
    expect(write).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish()
    })
    expect(master().disabled).toBe(false)
    expect(master().getAttribute('aria-checked')).toBe('false')
  })

  it('keeps a save pending across unmount and remount until it settles', async () => {
    let finish!: () => void
    const write = vi.fn(
      (patch: ScreenSettingsPatch) =>
        new Promise<void>((resolve) => {
          finish = () => {
            applyPatch(patch)
            resolve()
          }
        })
    )
    useAppStore.setState({ setScreen: write })
    const first = render(<ScreenSettings />)
    fireEvent.click(master())
    expect(write).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().screenSavePending).toBe('enabled')
    first.unmount()

    render(<ScreenSettings />)
    expect(master().disabled).toBe(true)
    expect(deterministic().disabled).toBe(true)
    expect(jev().disabled).toBe(true)
    expect(threshold('settings.screen.deterministicFinding').disabled).toBe(true)
    expect(check('ignore-instructions').disabled).toBe(true)
    expect(master().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true')
    fireEvent.click(master())
    fireEvent.click(deterministic())
    expect(write).toHaveBeenCalledTimes(1)

    await act(async () => {
      finish()
    })
    await waitFor(() => expect(master().disabled).toBe(false))
    expect(master().getAttribute('aria-checked')).toBe('false')
    expect(useAppStore.getState().screenSavePending).toBeNull()
  })

  it('keeps a failed save alert across remount until another write starts', async () => {
    useAppStore.setState({ setScreen: vi.fn(async () => {}) })
    const first = render(<ScreenSettings />)
    fireEvent.click(deterministic())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.screen.saveError'))
    expect(useAppStore.getState().screenSaveError).toBe('deterministic')
    first.unmount()

    render(<ScreenSettings />)
    const restored = await screen.findByRole('alert')
    expect(restored.textContent).toContain(label('settings.screen.saveError'))
    expect(restored.closest('section')?.getAttribute('aria-label')).toBe(
      label('settings.screen.deterministicSection')
    )
    expect(deterministic().getAttribute('aria-checked')).toBe('true')

    let finish!: () => void
    useAppStore.setState({
      setScreen: vi.fn(
        (patch: ScreenSettingsPatch) =>
          new Promise<void>((resolve) => {
            finish = () => {
              applyPatch(patch)
              resolve()
            }
          })
      )
    })
    fireEvent.click(jev())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(useAppStore.getState().screenSaveError).toBeNull()
    expect(useAppStore.getState().screenSavePending).toBe('jev')
    await act(async () => {
      finish()
    })
    await waitFor(() => expect(jev().getAttribute('aria-checked')).toBe('false'))
    expect(useAppStore.getState().screenSavePending).toBeNull()
  })

  it('reports a swallowed detector failure under its row and allows retry', async () => {
    const globalError = 'Unrelated failure'
    useAppStore.setState({ error: globalError, setScreen: vi.fn(async () => {}) })
    render(<ScreenSettings />)
    fireEvent.click(deterministic())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.screen.saveError'))
    expect(alert.closest('section')?.getAttribute('aria-label')).toBe(
      label('settings.screen.deterministicSection')
    )
    expect(deterministic().getAttribute('aria-checked')).toBe('true')
    expect(useAppStore.getState().error).toBe(globalError)

    useAppStore.setState({
      setScreen: vi.fn(async (patch: ScreenSettingsPatch) => {
        applyPatch(patch)
      })
    })
    fireEvent.click(deterministic())
    await waitFor(() => expect(deterministic().getAttribute('aria-checked')).toBe('false'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reports a swallowed check failure and retries the toggle', async () => {
    useAppStore.setState({ setScreen: vi.fn(async () => {}) })
    render(<ScreenSettings />)
    fireEvent.click(check('role-play'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.screen.saveError'))
    expect(alert.closest('section')?.getAttribute('aria-label')).toBe(
      label('settings.screen.deterministicSection')
    )
    expect(check('role-play').getAttribute('aria-checked')).toBe('true')

    useAppStore.setState({
      setScreen: vi.fn(async (patch: ScreenSettingsPatch) => {
        applyPatch(patch)
      })
    })
    fireEvent.click(check('role-play'))
    await waitFor(() => expect(check('role-play').getAttribute('aria-checked')).toBe('false'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reports a rejected write and clears the row error when another write begins', async () => {
    useAppStore.setState({
      setScreen: vi.fn(async () => {
        throw new Error('Offline')
      })
    })
    render(<ScreenSettings />)
    fireEvent.click(jev())
    expect((await screen.findByRole('alert')).textContent).toContain(
      label('settings.screen.saveError')
    )
    expect(jev().getAttribute('aria-checked')).toBe('true')

    let finish!: () => void
    useAppStore.setState({
      setScreen: vi.fn(
        (patch: ScreenSettingsPatch) =>
          new Promise<void>((resolve) => {
            finish = () => {
              applyPatch(patch)
              resolve()
            }
          })
      )
    })
    fireEvent.click(deterministic())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(deterministic().disabled).toBe(true)
    await act(async () => {
      finish()
    })
    expect(deterministic().getAttribute('aria-checked')).toBe('false')
    expect(jev().getAttribute('aria-checked')).toBe('true')
  })

  it('gives every control a localized name and a unique row description', () => {
    render(<ScreenSettings />)
    const masterDescription = document.getElementById(master().getAttribute('aria-describedby')!)!
    expect(masterDescription.textContent).toContain(label('settings.screen.enabledDetail'))

    const deterministicDescription = document.getElementById(
      deterministic().getAttribute('aria-describedby')!
    )!
    expect(deterministicDescription.textContent).toContain(
      label('settings.screen.deterministicDetail')
    )

    const checkSwitch = check('ignore-instructions')
    const checkDescription = document.getElementById(checkSwitch.getAttribute('aria-describedby')!)!
    expect(checkDescription.textContent).toContain('Looks for override wording.')
    expect(checkDescription.textContent).toContain('Injection')
    expect(checkDescription.textContent).toContain(
      label('settings.screen.checkConfidence', { confidence: '90%' })
    )

    const combobox = threshold('settings.screen.jevCombined')
    const thresholdDescription = document.getElementById(
      combobox.getAttribute('aria-describedby')!
    )!
    expect(thresholdDescription.textContent).toContain(label('settings.screen.jevCombinedDetail'))
    for (const key of THRESHOLD_LABELS) expect(threshold(key)).toBeTruthy()

    const controls = [...screen.getAllByRole('switch'), ...screen.getAllByRole('combobox')]
    const ids = controls.map((control) => control.getAttribute('aria-describedby'))
    expect(ids.every(Boolean)).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
