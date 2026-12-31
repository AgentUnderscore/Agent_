// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_MIN_VERSION,
  type HarnessSnapshot,
  type HarnessStatus
} from '../../../../shared/harness'
import { label } from '../../../../shared/labels'
import { NotificationStack } from '@/components/notifications/notification-stack'
import { SettingsPane } from '@/components/settings/settings-pane'
import { UpdateToast } from '@/components/updates/update-toast'
import { useAppStore } from '@/stores/app-store'
import { stopHarnessStore, useHarnessStore } from '@/stores/harness-store'
import { stopUpdateStore, useUpdateStore } from '@/stores/update-store'
import { HarnessNotice } from './harness-notice'

const initialAppState = useAppStore.getState()

const BASE_STATUS: HarnessStatus = {
  id: 'opencode',
  health: 'update-available',
  installed: true,
  version: '2.4.0',
  minimumVersion: '2.3.0',
  latestVersion: '2.6.0',
  updating: false,
  checkedAt: 100
}

function snapshot(
  patch: Partial<HarnessStatus> = {},
  codexPatch: Partial<HarnessStatus> = {}
): HarnessSnapshot {
  return {
    opencode: { ...BASE_STATUS, ...patch },
    codex: {
      id: 'codex',
      health: 'missing',
      installed: false,
      minimumVersion: '0.149.1',
      updating: false,
      checkedAt: 100,
      ...codexPatch
    },
    claude: {
      id: 'claude',
      health: 'missing',
      installed: false,
      minimumVersion: CLAUDE_MIN_VERSION,
      updating: false,
      checkedAt: 100
    }
  }
}

function installApi(): {
  onHarnessState: ReturnType<typeof vi.fn>
  getHarnessState: ReturnType<typeof vi.fn>
  refreshHarness: ReturnType<typeof vi.fn>
  upgradeHarness: ReturnType<typeof vi.fn>
  getAcpProfiles: ReturnType<typeof vi.fn>
  setAcpProfiles: ReturnType<typeof vi.fn>
} {
  const api = {
    onHarnessState: vi.fn(() => () => {}),
    getHarnessState: vi.fn(async () => snapshot()),
    refreshHarness: vi.fn(async () => snapshot()),
    upgradeHarness: vi.fn(async () => snapshot({ health: 'ok', version: '2.6.0', checkedAt: 300 })),
    setClaudePath: vi.fn(async () => snapshot()),
    getAcpProfiles: vi.fn(async () => []),
    setAcpProfiles: vi.fn(async () => [])
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

let api: ReturnType<typeof installApi>

function resetHarnessStore(): void {
  stopHarnessStore()
  useHarnessStore.setState({
    snapshot: null,
    loadError: null,
    actions: { opencode: null, codex: null, claude: null },
    errors: { opencode: null, codex: null, claude: null },
    started: false,
    loading: false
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
  resetHarnessStore()
  resetUpdateStore()
  useAppStore.setState({
    settingsSection: 'general',
    settingsOpen: false,
    updatePreferencePending: null
  })
  api = installApi()
})

afterEach(() => {
  cleanup()
  resetHarnessStore()
  resetUpdateStore()
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function notice(): HTMLElement {
  return screen.getByRole('complementary', { name: label('harnesses.notice.title') })
}

function noticeQuery(): HTMLElement | null {
  return screen.queryByRole('complementary', { name: label('harnesses.notice.title') })
}

function renderNoticeWithShell(): {
  shell: HTMLElement
  view: ReturnType<typeof render>
} {
  const view = render(
    <>
      <div id="app-shell" tabIndex={-1} />
      <HarnessNotice />
    </>
  )
  return { shell: document.getElementById('app-shell') as HTMLElement, view }
}

function HarnessApp(): React.JSX.Element {
  const settingsOpen = useAppStore((state) => state.settingsOpen)
  return (
    <>
      <div id="app-shell" tabIndex={-1} />
      <HarnessNotice />
      {settingsOpen ? <SettingsPane /> : null}
    </>
  )
}

function renderHarnessApp(): ReturnType<typeof render> {
  return render(<HarnessApp />)
}

describe('HarnessNotice', () => {
  it.each<[string, HarnessSnapshot | null, string]>([
    ['no snapshot', null, ''],
    ['checking', snapshot({ health: 'checking' }), ''],
    [
      'error',
      snapshot({
        health: 'error',
        installed: false,
        version: undefined,
        latestVersion: undefined,
        probeError: 'permission denied'
      }),
      ''
    ],
    ['ok', snapshot({ health: 'ok', version: '2.6.0' }), label('harnesses.opencode.upToDate')]
  ])('keeps the card hidden for %s while announcing its health', (_name, snap, liveText) => {
    useHarnessStore.setState({ snapshot: snap })
    render(<HarnessNotice />)

    expect(noticeQuery()).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(liveText)
  })

  const VISIBLE_CASES: Array<[string, HarnessSnapshot, string]> = [
    [
      'missing',
      snapshot({
        health: 'missing',
        installed: false,
        version: undefined,
        latestVersion: undefined
      }),
      label('harnesses.notice.missing')
    ],
    [
      'update-required',
      snapshot({
        health: 'update-required',
        version: '2.2.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      }),
      label('harnesses.notice.updateRequired', { version: '2.2.0', minimum: '2.3.0' })
    ],
    [
      'update-available',
      snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      }),
      label('harnesses.notice.updateAvailable', { latest: '2.6.0', version: '2.4.0' })
    ]
  ]

  it.each(VISIBLE_CASES)('shows the %s notice with its announced body', (_name, snap, body) => {
    useHarnessStore.setState({ snapshot: snap })
    render(<HarnessNotice />)

    const card = notice()
    expect(within(card).getByText(label('harnesses.notice.title'))).toBeTruthy()
    expect(within(card).getByText(body)).toBeTruthy()
    const live = screen.getByRole('status')
    expect(live.textContent).toBe(body)
    expect(live.getAttribute('aria-live')).toBe('polite')
    expect(live.getAttribute('aria-atomic')).toBe('true')
  })

  it.each(['general', 'updates', 'appearance', 'mcp', 'screen', 'roles'] as const)(
    'keeps the notice visible while Settings is open on the %s tab',
    (tab) => {
      useHarnessStore.setState({ snapshot: snapshot() })
      useAppStore.setState({ settingsOpen: true, settingsSection: tab })
      render(<HarnessNotice />)

      expect(notice()).toBeTruthy()
      expect(
        within(notice()).getByText(
          label('harnesses.notice.updateAvailable', { latest: '2.6.0', version: '2.4.0' })
        )
      ).toBeTruthy()
    }
  )

  it('hides the notice while Settings is open on the OpenCode tab', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    useAppStore.setState({ settingsOpen: true, settingsSection: 'opencode' })
    render(<HarnessNotice />)

    expect(noticeQuery()).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(
      label('harnesses.notice.updateAvailable', { latest: '2.6.0', version: '2.4.0' })
    )
  })

  it('opens harness settings from the missing notice without an Update action', async () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'missing',
        installed: false,
        version: undefined,
        latestVersion: undefined
      })
    })
    renderHarnessApp()
    const card = notice()

    expect(
      within(card).queryByRole('button', { name: label('harnesses.notice.update') })
    ).toBeNull()
    expect(
      within(card).getByRole('button', { name: label('harnesses.notice.openSettings') })
    ).toBeTruthy()
    expect(within(card).getByRole('button', { name: label('common.dismiss') })).toBeTruthy()

    fireEvent.click(
      within(card).getByRole('button', { name: label('harnesses.notice.openSettings') })
    )
    expect(useAppStore.getState().settingsSection).toBe('opencode')
    expect(useAppStore.getState().settingsOpen).toBe(true)
    expect(noticeQuery()).toBeNull()
    const heading = screen.getByRole('heading', { name: label('harnesses.opencode.title') })
    await waitFor(() => expect(document.activeElement).toBe(heading))
  })

  it.each([
    [
      'update-required',
      snapshot({
        health: 'update-required',
        version: '2.2.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      })
    ],
    [
      'update-available',
      snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      })
    ]
  ] as const)('offers Update, Open settings and Dismiss for %s', (_name, snap) => {
    useHarnessStore.setState({ snapshot: snap })
    render(<HarnessNotice />)
    const card = notice()

    expect(
      within(card).getByRole('button', { name: label('harnesses.notice.update') })
    ).toBeTruthy()
    expect(
      within(card).getByRole('button', { name: label('harnesses.notice.openSettings') })
    ).toBeTruthy()
    expect(within(card).getByRole('button', { name: label('common.dismiss') })).toBeTruthy()
  })

  it('runs upgrade while keeping Open settings and Dismiss usable and not canceling on Dismiss', async () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      })
    })
    let finish!: (value: HarnessSnapshot) => void
    api.upgradeHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    render(<HarnessNotice />)

    fireEvent.click(
      within(notice()).getByRole('button', { name: label('harnesses.notice.update') })
    )
    await waitFor(() => expect(api.upgradeHarness).toHaveBeenCalledTimes(1))

    const pending = within(notice()).getByRole('button', {
      name: label('harnesses.notice.updating')
    }) as HTMLButtonElement
    expect(pending.disabled).toBe(true)
    expect(pending.getAttribute('aria-busy')).toBe('true')
    expect(
      (
        within(notice()).getByRole('button', {
          name: label('harnesses.notice.openSettings')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false)
    expect(
      (within(notice()).getByRole('button', { name: label('common.dismiss') }) as HTMLButtonElement)
        .disabled
    ).toBe(false)

    fireEvent.click(within(notice()).getByRole('button', { name: label('common.dismiss') }))
    expect(useHarnessStore.getState().actions.opencode).toBe('upgrade')
    expect(noticeQuery()).toBeNull()

    await act(async () => {
      finish(snapshot({ health: 'ok', version: '2.6.0', checkedAt: 500 }))
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.opencode).toBeNull())
  })

  it('keeps a dismissal for the same notice key across repeated pushes', () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0',
        checkedAt: 100
      })
    })
    render(<HarnessNotice />)
    fireEvent.click(within(notice()).getByRole('button', { name: label('common.dismiss') }))
    expect(noticeQuery()).toBeNull()

    act(() => {
      useHarnessStore.setState({
        snapshot: snapshot({
          health: 'update-available',
          version: '2.4.0',
          minimumVersion: '2.3.0',
          latestVersion: '2.6.0',
          checkedAt: 200
        })
      })
    })
    expect(noticeQuery()).toBeNull()
  })

  const REKEY_CASES: Array<[string, Partial<HarnessStatus>]> = [
    ['installed version', { version: '2.4.5' }],
    ['health', { health: 'update-required' }],
    ['minimum version', { minimumVersion: '2.2.0' }],
    ['latest version', { latestVersion: '2.7.0' }]
  ]

  it.each(REKEY_CASES)('shows a dismissed notice again when the %s changes', (_name, patch) => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0',
        checkedAt: 100
      })
    })
    render(<HarnessNotice />)
    fireEvent.click(within(notice()).getByRole('button', { name: label('common.dismiss') }))
    expect(noticeQuery()).toBeNull()

    act(() => {
      useHarnessStore.setState({
        snapshot: snapshot({
          health: 'update-available',
          version: '2.4.0',
          minimumVersion: '2.3.0',
          latestVersion: '2.6.0',
          checkedAt: 300,
          ...patch
        })
      })
    })
    expect(notice()).toBeTruthy()
    expect(within(notice()).getByText(label('harnesses.notice.title'))).toBeTruthy()
  })

  it('shows a snapshot upgrade error while keeping the health text and Update action', () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0',
        upgradeError: 'disk full'
      })
    })
    render(<HarnessNotice />)
    const card = notice()

    expect(
      within(card).getByText(
        label('harnesses.notice.updateAvailable', { latest: '2.6.0', version: '2.4.0' })
      )
    ).toBeTruthy()
    const alert = within(card).getByRole('alert')
    expect(within(alert).getByText(label('harnesses.notice.actionError'))).toBeTruthy()
    expect(within(alert).getByText('disk full')).toBeTruthy()
    expect(
      within(card).getByRole('button', { name: label('harnesses.notice.update') })
    ).toBeTruthy()
  })

  it('shows an upgrade store error but ignores a refresh store error', () => {
    const base = snapshot({
      health: 'update-available',
      version: '2.4.0',
      minimumVersion: '2.3.0',
      latestVersion: '2.6.0'
    })
    useHarnessStore.setState({
      snapshot: base,
      errors: {
        opencode: { message: 'upgrade crashed', source: 'upgrade' },
        codex: null,
        claude: null
      }
    })
    const first = render(<HarnessNotice />)

    const alert = within(notice()).getByRole('alert')
    expect(within(alert).getByText(label('harnesses.notice.actionError'))).toBeTruthy()
    expect(within(alert).getByText('upgrade crashed')).toBeTruthy()
    first.unmount()

    useHarnessStore.setState({
      snapshot: base,
      errors: {
        opencode: { message: 'refresh failed', source: 'refresh' },
        codex: null,
        claude: null
      }
    })
    render(<HarnessNotice />)
    expect(notice()).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('announces the notice body without churning on repeated pushes or pending actions', async () => {
    const initial = snapshot({
      health: 'update-available',
      version: '2.4.0',
      minimumVersion: '2.3.0',
      latestVersion: '2.6.0',
      checkedAt: 100
    })
    useHarnessStore.setState({ snapshot: initial })
    let finish!: (value: HarnessSnapshot) => void
    api.upgradeHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    render(<HarnessNotice />)
    const live = screen.getByRole('status')
    const body = label('harnesses.notice.updateAvailable', {
      latest: '2.6.0',
      version: '2.4.0'
    })
    expect(live.textContent).toBe(body)
    expect(screen.getAllByRole('status')).toHaveLength(1)

    act(() => {
      useHarnessStore.setState({
        snapshot: snapshot({
          health: 'update-available',
          version: '2.4.0',
          minimumVersion: '2.3.0',
          latestVersion: '2.6.0',
          checkedAt: 200
        })
      })
    })
    expect(screen.getByRole('status')).toBe(live)
    expect(live.textContent).toBe(body)
    expect(screen.getAllByRole('status')).toHaveLength(1)

    fireEvent.click(
      within(notice()).getByRole('button', { name: label('harnesses.notice.update') })
    )
    await waitFor(() =>
      expect(
        within(notice()).getByRole('button', { name: label('harnesses.notice.updating') })
      ).toBeTruthy()
    )
    expect(screen.getByRole('status')).toBe(live)
    expect(live.textContent).toBe(body)
    expect(screen.getAllByRole('status')).toHaveLength(1)

    await act(async () => {
      finish(snapshot({ health: 'ok', version: '2.6.0', checkedAt: 300 }))
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.opencode).toBeNull())
    await waitFor(() => expect(live.textContent).toBe(label('harnesses.opencode.upToDate')))
    expect(noticeQuery()).toBeNull()
    expect(screen.getByRole('status')).toBe(live)
    expect(screen.getAllByRole('status')).toHaveLength(1)

    act(() => {
      useHarnessStore.setState({
        snapshot: snapshot({ health: 'ok', version: '2.6.0', checkedAt: 400 }),
        errors: {
          opencode: { message: 'network down', source: 'refresh' },
          codex: null,
          claude: null
        }
      })
    })
    expect(screen.getByRole('status')).toBe(live)
    expect(live.textContent).toBe(label('harnesses.opencode.upToDate'))
    expect(live.textContent).not.toContain('network down')
    expect(live.textContent).not.toContain(label('harnesses.notice.actionError'))
  })

  it('keeps the live region text when the notice is dismissed', () => {
    const initial = snapshot({
      health: 'update-available',
      version: '2.4.0',
      minimumVersion: '2.3.0',
      latestVersion: '2.6.0',
      checkedAt: 100
    })
    useHarnessStore.setState({ snapshot: initial })
    render(<HarnessNotice />)
    const live = screen.getByRole('status')
    const body = label('harnesses.notice.updateAvailable', {
      latest: '2.6.0',
      version: '2.4.0'
    })
    expect(live.textContent).toBe(body)

    fireEvent.click(within(notice()).getByRole('button', { name: label('common.dismiss') }))
    expect(noticeQuery()).toBeNull()
    expect(live.textContent).toBe(body)

    act(() => {
      useHarnessStore.setState({
        snapshot: snapshot({
          health: 'update-available',
          version: '2.4.0',
          minimumVersion: '2.3.0',
          latestVersion: '2.6.0',
          checkedAt: 200
        })
      })
    })
    expect(live.textContent).toBe(body)
    expect(noticeQuery()).toBeNull()

    act(() => {
      useHarnessStore.setState({
        snapshot: snapshot({ health: 'ok', version: '2.6.0', checkedAt: 300 })
      })
    })
    expect(live.textContent).toBe(label('harnesses.opencode.upToDate'))
    expect(noticeQuery()).toBeNull()
  })

  it('restores focus to the app shell when a focused notice is dismissed', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    const { shell } = renderNoticeWithShell()
    const dismiss = within(notice()).getByRole('button', { name: label('common.dismiss') })
    act(() => {
      dismiss.focus()
    })
    expect(document.activeElement).toBe(dismiss)

    fireEvent.click(dismiss)
    expect(noticeQuery()).toBeNull()
    expect(document.activeElement).toBe(shell)
  })

  it('restores focus to the app shell when the notice health clears', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    const { shell } = renderNoticeWithShell()
    const openSettings = within(notice()).getByRole('button', {
      name: label('harnesses.notice.openSettings')
    })
    act(() => {
      openSettings.focus()
    })
    expect(document.activeElement).toBe(openSettings)

    act(() => {
      useHarnessStore.setState({ snapshot: snapshot({ health: 'ok', version: '2.6.0' }) })
    })
    expect(noticeQuery()).toBeNull()
    expect(document.activeElement).toBe(shell)
  })

  it('restores focus to the app shell when the notice unmounts', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    const shell = document.createElement('div')
    shell.id = 'app-shell'
    shell.tabIndex = -1
    document.body.appendChild(shell)
    const view = render(<HarnessNotice />)
    const dismiss = within(notice()).getByRole('button', { name: label('common.dismiss') })
    act(() => {
      dismiss.focus()
    })
    expect(document.activeElement).toBe(dismiss)

    view.unmount()
    expect(document.activeElement).toBe(shell)
    shell.remove()
  })

  it('restores focus to the app shell when a focused Update action disappears', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    const { shell } = renderNoticeWithShell()
    const update = within(notice()).getByRole('button', { name: label('harnesses.notice.update') })
    act(() => {
      update.focus()
    })
    expect(document.activeElement).toBe(update)

    act(() => {
      useHarnessStore.setState({
        snapshot: snapshot({
          health: 'missing',
          installed: false,
          version: undefined,
          latestVersion: undefined
        })
      })
    })
    expect(notice()).toBeTruthy()
    expect(
      within(notice()).queryByRole('button', { name: label('harnesses.notice.update') })
    ).toBeNull()
    expect(document.activeElement).toBe(shell)
  })

  it('restores focus when a focused pending Update action becomes disabled and clears', async () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    let finish!: (value: HarnessSnapshot) => void
    api.upgradeHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    const { shell } = renderNoticeWithShell()
    const update = within(notice()).getByRole('button', { name: label('harnesses.notice.update') })
    act(() => {
      update.focus()
    })
    expect(document.activeElement).toBe(update)

    fireEvent.click(update)
    await waitFor(() => expect(api.upgradeHarness).toHaveBeenCalledTimes(1))
    const pending = within(notice()).getByRole('button', {
      name: label('harnesses.notice.updating')
    }) as HTMLButtonElement
    expect(pending.disabled).toBe(true)
    expect(pending.getAttribute('aria-busy')).toBe('true')

    act(() => {
      pending.blur()
    })
    expect(document.activeElement).toBe(shell)

    await act(async () => {
      finish(snapshot({ health: 'ok', version: '2.6.0', checkedAt: 500 }))
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.opencode).toBeNull())
    expect(noticeQuery()).toBeNull()
    expect(document.activeElement).toBe(shell)
  })

  it('opens settings, hides the notice, focuses the harness heading and restores the notice on close', async () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    renderHarnessApp()
    const shell = document.getElementById('app-shell') as HTMLElement
    const live = screen.getByRole('status')
    const body = label('harnesses.notice.updateAvailable', {
      latest: '2.6.0',
      version: '2.4.0'
    })
    expect(live.textContent).toBe(body)
    const openSettings = within(notice()).getByRole('button', {
      name: label('harnesses.notice.openSettings')
    })
    act(() => {
      openSettings.focus()
    })
    expect(document.activeElement).toBe(openSettings)

    fireEvent.click(openSettings)
    expect(useAppStore.getState().settingsSection).toBe('opencode')
    expect(useAppStore.getState().settingsOpen).toBe(true)
    expect(noticeQuery()).toBeNull()
    expect(screen.getAllByRole('status')).toContain(live)
    expect(live.textContent).toBe(body)

    const heading = screen.getByRole('heading', { name: label('harnesses.opencode.title') })
    expect(heading.id).toBe('harness-settings-heading')
    expect(heading.tabIndex).toBe(-1)
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(document.activeElement).not.toBe(shell)

    fireEvent.click(screen.getByRole('button', { name: label('settings.close') }))
    expect(useAppStore.getState().settingsOpen).toBe(false)
    expect(
      within(notice()).getByText(
        label('harnesses.notice.updateAvailable', { latest: '2.6.0', version: '2.4.0' })
      )
    ).toBeTruthy()
    expect(screen.getByRole('status')).toBe(live)
    expect(live.textContent).toBe(body)
  })

  it('does not restore focus to the app shell when focus moves to another control', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    render(
      <>
        <div id="app-shell" tabIndex={-1} />
        <HarnessNotice />
        <button type="button">outside</button>
      </>
    )
    const update = within(notice()).getByRole('button', { name: label('harnesses.notice.update') })
    const outside = screen.getByRole('button', { name: 'outside' })
    act(() => {
      update.focus()
    })
    expect(document.activeElement).toBe(update)

    act(() => {
      outside.focus()
    })
    expect(document.activeElement).toBe(outside)

    act(() => {
      useHarnessStore.setState({ snapshot: snapshot({ checkedAt: 200 }) })
    })
    expect(notice()).toBeTruthy()
    expect(document.activeElement).toBe(outside)
  })

  it('keeps a dismissed notice hidden across opening and closing settings', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    renderHarnessApp()
    fireEvent.click(within(notice()).getByRole('button', { name: label('common.dismiss') }))
    expect(noticeQuery()).toBeNull()

    act(() => {
      useAppStore.getState().setSettingsSection('opencode')
      useAppStore.getState().setSettingsOpen(true)
    })
    expect(noticeQuery()).toBeNull()
    expect(screen.getByRole('heading', { name: label('harnesses.opencode.title') })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: label('settings.close') }))
    expect(useAppStore.getState().settingsOpen).toBe(false)
    expect(noticeQuery()).toBeNull()
  })

  it('ignores Codex status, action and error state when OpenCode is up to date', () => {
    useHarnessStore.setState({
      snapshot: snapshot(
        { health: 'ok', version: '2.6.0', checkedAt: 100 },
        {
          health: 'update-available',
          installed: true,
          version: '0.149.1',
          latestVersion: '0.150.0'
        }
      ),
      actions: { opencode: null, codex: 'upgrade', claude: null },
      errors: {
        opencode: null,
        codex: { message: 'codex failed', source: 'upgrade' },
        claude: null
      }
    })
    render(<HarnessNotice />)

    expect(noticeQuery()).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(label('harnesses.opencode.upToDate'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the OpenCode notice active with its own action when Codex has activity and errors', async () => {
    useHarnessStore.setState({
      snapshot: snapshot(
        {
          health: 'update-available',
          version: '2.4.0',
          latestVersion: '2.6.0'
        },
        {}
      ),
      actions: { opencode: null, codex: 'refresh', claude: null },
      errors: {
        opencode: null,
        codex: { message: 'codex failed', source: 'upgrade' },
        claude: null
      }
    })
    let finish!: (value: HarnessSnapshot) => void
    api.upgradeHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    render(<HarnessNotice />)
    const card = notice()

    expect(within(card).queryByRole('alert')).toBeNull()
    const update = within(card).getByRole('button', {
      name: label('harnesses.notice.update')
    }) as HTMLButtonElement
    expect(update.disabled).toBe(false)

    fireEvent.click(update)
    await waitFor(() => expect(api.upgradeHarness).toHaveBeenCalledTimes(1))
    expect(api.upgradeHarness).toHaveBeenCalledWith()
    expect(useHarnessStore.getState().actions.opencode).toBe('upgrade')
    expect(useHarnessStore.getState().errors.codex).toEqual({
      message: 'codex failed',
      source: 'upgrade'
    })

    await act(async () => {
      finish(snapshot({ health: 'ok', version: '2.6.0', checkedAt: 500 }))
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.opencode).toBeNull())
  })

  it('renders beside UpdateToast in the shared notification stack', () => {
    useUpdateStore.setState({
      state: {
        status: 'ready',
        supported: true,
        currentVersion: '1.0.0',
        version: '2.0.0',
        percent: 100
      },
      action: null,
      error: null,
      started: false,
      loading: false
    })
    useHarnessStore.setState({ snapshot: snapshot() })
    render(
      <NotificationStack>
        <UpdateToast />
        <HarnessNotice />
      </NotificationStack>
    )

    const toast = screen.getByRole('complementary', { name: label('updates.toast.label') })
    const card = notice()
    expect(toast.parentElement).toBe(card.parentElement)
    const stack = toast.parentElement as HTMLElement
    expect(stack.className).toContain('fixed')
    expect(stack.className).toContain('flex-col')
    expect(stack.className).toContain('gap-2')
    expect(toast.className).not.toContain('fixed')
    expect(card.className).not.toContain('fixed')
    expect(within(toast).getByRole('button', { name: label('updates.toast.later') })).toBeTruthy()
    expect(
      within(toast).getByRole('button', { name: label('updates.toast.restartNow') })
    ).toBeTruthy()
    expect(
      within(card).getByRole('button', { name: label('harnesses.notice.update') })
    ).toBeTruthy()
    expect(
      within(card).getByRole('button', { name: label('harnesses.notice.openSettings') })
    ).toBeTruthy()
    expect(within(card).getByRole('button', { name: label('common.dismiss') })).toBeTruthy()
  })
})
