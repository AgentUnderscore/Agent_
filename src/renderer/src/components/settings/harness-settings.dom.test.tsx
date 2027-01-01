// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_MIN_VERSION,
  CODEX_INSTALL_COMMAND,
  CODEX_INSTALL_URL,
  CODEX_MIN_VERSION,
  OPENCODE_INSTALL_COMMAND,
  OPENCODE_INSTALL_URL,
  OPENCODE_MIN_VERSION,
  type HarnessSnapshot,
  type HarnessStatus
} from '../../../../shared/harness'
import { label } from '../../../../shared/labels'
import { useAppStore } from '@/stores/app-store'
import { stopHarnessStore, useHarnessStore, type HarnessErrorSource } from '@/stores/harness-store'
import { GeneralSettings } from './general-settings'
import { HarnessSettings } from './harness-settings'
import { SettingsNav } from './settings-nav'
import { SettingsPane } from './settings-pane'

const initialAppState = useAppStore.getState()

const BASE_STATUS: HarnessStatus = {
  id: 'opencode',
  health: 'ok',
  installed: true,
  version: '2.6.0',
  minimumVersion: '2.3.0',
  latestVersion: '2.6.0',
  updating: false,
  checkedAt: 100
}

function snapshot(
  patch: Partial<HarnessStatus> = {},
  codexPatch: Partial<HarnessStatus> = {},
  claudePatch: Partial<HarnessStatus> = {}
): HarnessSnapshot {
  return {
    opencode: { ...BASE_STATUS, ...patch },
    codex: {
      id: 'codex',
      health: 'missing',
      installed: false,
      minimumVersion: CODEX_MIN_VERSION,
      updating: false,
      checkedAt: 100,
      ...codexPatch
    },
    claude: {
      id: 'claude',
      health: 'ok',
      installed: true,
      version: CLAUDE_MIN_VERSION,
      minimumVersion: CLAUDE_MIN_VERSION,
      latestVersion: CLAUDE_MIN_VERSION,
      updating: false,
      checkedAt: 100,
      ...claudePatch
    }
  }
}

function installApi(): {
  onHarnessState: ReturnType<typeof vi.fn>
  getHarnessState: ReturnType<typeof vi.fn>
  refreshHarness: ReturnType<typeof vi.fn>
  upgradeHarness: ReturnType<typeof vi.fn>
  setClaudePath: ReturnType<typeof vi.fn>
  getAcpProfiles: ReturnType<typeof vi.fn>
  setAcpProfiles: ReturnType<typeof vi.fn>
  getRemoteProfiles: ReturnType<typeof vi.fn>
  setRemoteProfiles: ReturnType<typeof vi.fn>
  setRemoteProfileCredential: ReturnType<typeof vi.fn>
  openExternal: ReturnType<typeof vi.fn>
} {
  const api = {
    onHarnessState: vi.fn(() => () => {}),
    getHarnessState: vi.fn(async () => snapshot()),
    refreshHarness: vi.fn(async () => snapshot({ checkedAt: 200 })),
    upgradeHarness: vi.fn(async () => snapshot({ version: '2.6.0', health: 'ok', checkedAt: 300 })),
    setClaudePath: vi.fn(async () => snapshot({}, {}, { checkedAt: 300 })),
    getAcpProfiles: vi.fn(async () => []),
    setAcpProfiles: vi.fn(async () => []),
    getRemoteProfiles: vi.fn(async () => ({ profiles: [], credentials: {} })),
    setRemoteProfiles: vi.fn(async (input: { profiles: unknown[] }) => input.profiles),
    setRemoteProfileCredential: vi.fn(async () => ({ configured: false, persisted: false })),
    openExternal: vi.fn(async () => undefined)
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

beforeEach(() => {
  resetHarnessStore()
  useAppStore.setState({
    status: { status: 'starting' },
    settingsSection: 'general',
    settingsOpen: false,
    error: null
  })
  api = installApi()
})

afterEach(() => {
  cleanup()
  resetHarnessStore()
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function expectSingleAlert(primary: string, detail: string): void {
  const alert = screen.getByRole('alert')
  const primaryNode = within(alert).getByText(primary)
  const detailNode = within(alert).getByText(detail)
  expect(primaryNode).not.toBe(detailNode)
  expect(alert.textContent).toContain(primary)
  expect(alert.textContent).toContain(detail)
}

function retryButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('settings.updates.retry') }) as HTMLButtonElement
}

function openCodeSection(): ReturnType<typeof within> {
  return within(screen.getByRole('region', { name: label('harnesses.opencode.versionSection') }))
}

function codexSection(): ReturnType<typeof within> {
  return within(screen.getByRole('region', { name: label('harnesses.codex.versionSection') }))
}

describe('HarnessSettings', () => {
  it('shows checking status while loading without a snapshot', () => {
    useHarnessStore.setState({ snapshot: null, loading: true, loadError: null })
    render(<HarnessSettings />)

    expect(screen.getByRole('heading', { name: label('harnesses.opencode.title') })).toBeTruthy()
    expect(screen.getByText(label('harnesses.opencode.hint'))).toBeTruthy()
    expect(openCodeSection().getByRole('status').textContent).toContain(
      label('harnesses.opencode.checking')
    )
    expect(screen.queryByRole('alert')).toBeNull()
    expect(
      screen.getByText(label('harnesses.opencode.versionNote', { minimum: OPENCODE_MIN_VERSION }))
    ).toBeTruthy()
    expect(
      screen.queryByRole('region', { name: label('harnesses.codex.versionSection') })
    ).toBeNull()
  })

  it('exposes the pane heading as a programmatic focus target', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    render(<HarnessSettings />)

    const heading = screen.getByRole('heading', { name: label('harnesses.opencode.title') })
    expect(heading.id).toBe('harness-settings-heading')
    expect(heading.tabIndex).toBe(-1)
  })

  it('shows a load failure and retries without a duplicate subscription', async () => {
    api.getHarnessState.mockRejectedValueOnce(new Error('bridge unavailable'))
    await useHarnessStore.getState().load()
    expect(useHarnessStore.getState().loadError).toBe('bridge unavailable')

    render(<HarnessSettings />)
    expectSingleAlert(label('harnesses.opencode.actionError'), 'bridge unavailable')

    api.getHarnessState.mockResolvedValueOnce(
      snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      })
    )
    fireEvent.click(screen.getByRole('button', { name: label('settings.updates.retry') }))

    await waitFor(() => expect(useHarnessStore.getState().snapshot).not.toBeNull())
    expect(api.getHarnessState).toHaveBeenCalledTimes(2)
    expect(api.onHarnessState).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(
      openCodeSection().getByText(
        label('harnesses.opencode.updateAvailable', { version: '2.4.0', latest: '2.6.0' })
      )
    ).toBeTruthy()
  })

  it('moves focus to the status container after Try again and keeps it there on success', async () => {
    api.getHarnessState.mockRejectedValueOnce(new Error('bridge unavailable'))
    await useHarnessStore.getState().load()
    let finish!: (value: HarnessSnapshot) => void
    api.getHarnessState.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    render(<HarnessSettings />)
    expect(document.activeElement).toBe(document.body)

    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getHarnessState).toHaveBeenCalledTimes(2))
    const status = openCodeSection().getByRole('status').parentElement as HTMLElement
    expect(status.tabIndex).toBe(-1)
    expect(status.getAttribute('aria-label')).toBe(label('harnesses.opencode.versionSection'))
    await waitFor(() => expect(document.activeElement).toBe(status))

    await act(async () => {
      finish(
        snapshot({
          health: 'update-available',
          version: '2.4.0',
          latestVersion: '2.6.0',
          checkedAt: 200
        })
      )
    })
    await waitFor(() =>
      expect(
        openCodeSection().getByText(
          label('harnesses.opencode.updateAvailable', { version: '2.4.0', latest: '2.6.0' })
        )
      ).toBeTruthy()
    )
    expect(document.activeElement).toBe(status)
  })

  it('returns focus to Try again when the retry load fails again', async () => {
    api.getHarnessState.mockRejectedValueOnce(new Error('bridge unavailable'))
    await useHarnessStore.getState().load()
    let reject!: (reason?: unknown) => void
    api.getHarnessState.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve, fail) => {
          void resolve
          reject = fail
        })
    )
    render(<HarnessSettings />)

    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getHarnessState).toHaveBeenCalledTimes(2))
    const status = openCodeSection().getByRole('status').parentElement as HTMLElement
    await waitFor(() => expect(document.activeElement).toBe(status))

    await act(async () => {
      reject(new Error('still offline'))
    })
    await waitFor(() => expect(retryButton()).toBeTruthy())
    const retryAgain = retryButton()
    expect(document.activeElement).toBe(retryAgain)
    expectSingleAlert(label('harnesses.opencode.actionError'), 'still offline')
  })

  const SNAPSHOT_CASES: Array<[string, HarnessSnapshot, string]> = [
    [
      'checking',
      snapshot({ health: 'checking', installed: true, version: '2.4.0' }),
      label('harnesses.opencode.checking')
    ],
    [
      'ok',
      snapshot({ health: 'ok', version: '2.6.0', latestVersion: '2.6.0' }),
      label('harnesses.opencode.upToDate')
    ],
    [
      'update-required',
      snapshot({
        health: 'update-required',
        version: '2.2.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      }),
      label('harnesses.opencode.updateRequired', { version: '2.2.0', minimum: '2.3.0' })
    ],
    [
      'update-available',
      snapshot({
        health: 'update-available',
        version: '2.4.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      }),
      label('harnesses.opencode.updateAvailable', { version: '2.4.0', latest: '2.6.0' })
    ],
    [
      'missing',
      snapshot({
        health: 'missing',
        installed: false,
        version: undefined,
        latestVersion: undefined
      }),
      label('harnesses.opencode.missing')
    ]
  ]

  it.each(SNAPSHOT_CASES)('maps the %s snapshot health', (_name, snap, expected) => {
    useHarnessStore.setState({ snapshot: snap })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expect(open.getByText(expected)).toBeTruthy()
    expect(
      open.getByText(
        label('harnesses.opencode.versionNote', { minimum: snap.opencode.minimumVersion })
      )
    ).toBeTruthy()
  })

  it('shows pending version placeholders for the initial checking snapshot', () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'checking',
        installed: false,
        version: undefined,
        latestVersion: undefined
      })
    })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expect(open.getAllByText(label('harnesses.opencode.versionPending'))).toHaveLength(2)
    expect(open.queryByText(label('harnesses.opencode.notInstalled'))).toBeNull()
    expect(open.queryByText(label('harnesses.opencode.latestUnavailable'))).toBeNull()
    expect(open.getByText('2.3.0')).toBeTruthy()
  })

  it('shows a probe error with unknown versions and only Check again', () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'error',
        installed: false,
        version: undefined,
        latestVersion: undefined,
        probeError: 'permission denied'
      })
    })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expect(open.getByText(label('harnesses.opencode.versionUnknown'))).toBeTruthy()
    expect(open.getByText(label('harnesses.opencode.latestUnavailable'))).toBeTruthy()
    expect(open.queryByText(label('harnesses.opencode.notInstalled'))).toBeNull()
    expect(open.queryByText(label('harnesses.opencode.missing'))).toBeNull()
    expect(open.queryByText(label('harnesses.opencode.checking'))).toBeNull()
    expect(open.queryByText(label('harnesses.opencode.upToDate'))).toBeNull()

    expectSingleAlert(label('harnesses.opencode.probeError'), 'permission denied')
    expect(screen.getAllByText(label('harnesses.opencode.probeError'))).toHaveLength(1)
    expect(screen.getAllByText('permission denied')).toHaveLength(1)

    expect(open.getByRole('button', { name: label('harnesses.opencode.checkAgain') })).toBeTruthy()
    expect(open.queryByRole('button', { name: label('harnesses.opencode.update') })).toBeNull()
    expect(open.queryByRole('button', { name: label('harnesses.opencode.openInstall') })).toBeNull()
    expect(screen.queryByText(OPENCODE_INSTALL_COMMAND)).toBeNull()
  })

  it('shows installed, minimum and latest version rows', () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-required',
        version: '2.2.0',
        minimumVersion: '2.3.0',
        latestVersion: '2.6.0'
      })
    })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expect(open.getByText(label('harnesses.opencode.installedVersion'))).toBeTruthy()
    expect(open.getByText('2.2.0')).toBeTruthy()
    expect(open.getByText(label('harnesses.opencode.minimumVersion'))).toBeTruthy()
    expect(open.getByText('2.3.0')).toBeTruthy()
    expect(open.getByText(label('harnesses.opencode.latestVersion'))).toBeTruthy()
    expect(open.getByText('2.6.0')).toBeTruthy()
  })

  it('shows missing guidance, install command and opens the install page', async () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'missing',
        installed: false,
        version: undefined,
        latestVersion: undefined
      })
    })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expect(open.getByText(label('harnesses.opencode.missing'))).toBeTruthy()
    expect(open.getByText(label('harnesses.opencode.missingDetail'))).toBeTruthy()
    expect(open.getByText(label('harnesses.opencode.notInstalled'))).toBeTruthy()
    expect(open.getByText(label('harnesses.opencode.latestUnavailable'))).toBeTruthy()
    const command = open.getByText(OPENCODE_INSTALL_COMMAND)
    expect(command.tagName).toBe('PRE')
    expect(command.getAttribute('aria-label')).toBe(label('harnesses.opencode.installCommand'))
    expect(open.queryByRole('button', { name: label('harnesses.opencode.update') })).toBeNull()
    expect(open.getByRole('button', { name: label('harnesses.opencode.checkAgain') })).toBeTruthy()

    fireEvent.click(open.getByRole('button', { name: label('harnesses.opencode.openInstall') }))
    await waitFor(() => expect(api.openExternal).toHaveBeenCalledWith(OPENCODE_INSTALL_URL))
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
  ] as const)('offers Update OpenCode and Check again for %s', (_name, snap) => {
    useHarnessStore.setState({ snapshot: snap })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expect(open.getByRole('button', { name: label('harnesses.opencode.update') })).toBeTruthy()
    expect(open.getByRole('button', { name: label('harnesses.opencode.checkAgain') })).toBeTruthy()
  })

  it('runs upgrade with a pending label and disabled lock', async () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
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
    render(<HarnessSettings />)
    const open = openCodeSection()

    fireEvent.click(open.getByRole('button', { name: label('harnesses.opencode.update') }))
    await waitFor(() => expect(api.upgradeHarness).toHaveBeenCalledTimes(1))
    expect(api.upgradeHarness).toHaveBeenCalledWith('opencode')
    const pending = open.getByRole('button', {
      name: label('harnesses.opencode.updating')
    }) as HTMLButtonElement
    expect(pending.disabled).toBe(true)
    expect(pending.getAttribute('aria-busy')).toBe('true')
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.checkAgain')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)

    await act(async () => {
      finish(snapshot({ version: '2.6.0', health: 'ok', checkedAt: 500 }))
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.opencode).toBeNull())
    await waitFor(() => expect(open.getByText(label('harnesses.opencode.upToDate'))).toBeTruthy())
  })

  it('runs refresh with a pending label and disabled lock', async () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
        latestVersion: '2.6.0'
      })
    })
    let finish!: (value: HarnessSnapshot) => void
    api.refreshHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    render(<HarnessSettings />)
    const open = openCodeSection()

    fireEvent.click(open.getByRole('button', { name: label('harnesses.opencode.checkAgain') }))
    await waitFor(() => expect(api.refreshHarness).toHaveBeenCalledTimes(1))
    expect(api.refreshHarness).toHaveBeenCalledWith('opencode')
    const pending = open.getByRole('button', {
      name: label('harnesses.opencode.checkingAction')
    }) as HTMLButtonElement
    expect(pending.disabled).toBe(true)
    expect(pending.getAttribute('aria-busy')).toBe('true')
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.update')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)

    await act(async () => {
      finish(
        snapshot({
          health: 'update-available',
          version: '2.4.0',
          latestVersion: '2.6.0',
          checkedAt: 600
        })
      )
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.opencode).toBeNull())
    await waitFor(() =>
      expect(
        (
          open.getByRole('button', {
            name: label('harnesses.opencode.update')
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    )
  })

  it('locks actions while the snapshot reports updating', () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
        latestVersion: '2.6.0',
        updating: true
      })
    })
    render(<HarnessSettings />)
    const open = openCodeSection()

    const update = open.getByRole('button', {
      name: label('harnesses.opencode.updating')
    }) as HTMLButtonElement
    expect(update.disabled).toBe(true)
    expect(update.getAttribute('aria-busy')).toBe('true')
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.checkAgain')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)
  })

  const ERROR_CASES: Array<{
    name: string
    snapshotPatch?: Partial<HarnessStatus>
    error: string | null
    errorSource: HarnessErrorSource | null
    primary: string
    detail: string
  }> = [
    {
      name: 'refresh store error',
      error: 'network down',
      errorSource: 'refresh',
      primary: label('harnesses.opencode.actionError'),
      detail: 'network down'
    },
    {
      name: 'upgrade store error',
      error: 'upgrade crashed',
      errorSource: 'upgrade',
      primary: label('harnesses.opencode.upgradeError'),
      detail: 'upgrade crashed'
    },
    {
      name: 'snapshot latest error',
      snapshotPatch: { latestError: 'registry 503' },
      error: null,
      errorSource: null,
      primary: label('harnesses.opencode.latestError'),
      detail: 'registry 503'
    },
    {
      name: 'snapshot upgrade error',
      snapshotPatch: { upgradeError: 'npm failed' },
      error: null,
      errorSource: null,
      primary: label('harnesses.opencode.upgradeError'),
      detail: 'npm failed'
    }
  ]

  it.each(ERROR_CASES)('shows $name with its details while keeping update actions', (item) => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.4.0',
        latestVersion: '2.6.0',
        ...item.snapshotPatch
      }),
      errors: {
        opencode:
          item.error !== null && item.errorSource !== null
            ? { message: item.error, source: item.errorSource }
            : null,
        codex: null,
        claude: null
      }
    })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expectSingleAlert(item.primary, item.detail)
    expect(
      open.getByText(
        label('harnesses.opencode.updateAvailable', { version: '2.4.0', latest: '2.6.0' })
      )
    ).toBeTruthy()
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.update')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false)
  })

  it('shows the connection section with optional server fields', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    useAppStore.setState({
      status: {
        status: 'connected',
        url: 'http://127.0.0.1:4096',
        version: '0.2.0',
        error: 'stale connection'
      }
    })
    render(<HarnessSettings />)

    const connection = screen.getByRole('region', {
      name: label('settings.general.connection')
    })
    expect(within(connection).getByText(label('settings.general.status'))).toBeTruthy()
    expect(within(connection).getByText('connected')).toBeTruthy()
    expect(within(connection).getByText(label('settings.general.url'))).toBeTruthy()
    expect(within(connection).getByText('http://127.0.0.1:4096')).toBeTruthy()
    expect(within(connection).getByText(label('settings.general.serverVersion'))).toBeTruthy()
    expect(within(connection).getByText('0.2.0')).toBeTruthy()
    expect(within(connection).getByText(label('settings.general.error'))).toBeTruthy()
    expect(within(connection).getByText('stale connection')).toBeTruthy()
  })

  it('omits missing connection fields in the connection section', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    useAppStore.setState({ status: { status: 'starting' } })
    render(<HarnessSettings />)

    const connection = screen.getByRole('region', {
      name: label('settings.general.connection')
    })
    expect(within(connection).getByText('starting')).toBeTruthy()
    expect(within(connection).queryByText(label('settings.general.url'))).toBeNull()
    expect(within(connection).queryByText(label('settings.general.serverVersion'))).toBeNull()
    expect(within(connection).queryByText(label('settings.general.error'))).toBeNull()
  })

  it('no longer renders the connection section in GeneralSettings', () => {
    useAppStore.setState({ status: { status: 'starting' } })
    render(<GeneralSettings />)

    expect(screen.queryByRole('region', { name: label('settings.general.connection') })).toBeNull()
  })

  it('uses container query stacking classes for the pane and info rows', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    const { container } = render(<HarnessSettings />)

    const root = container.querySelector('[class*="@container/harness"]')
    expect(root).toBeTruthy()
    expect(root?.querySelector('[class*="harness:grid-cols"]')).toBeTruthy()
  })

  it('keeps the other harness sections visible when ACP profiles fail to load', async () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    api.getAcpProfiles.mockRejectedValueOnce(new Error('acp store unavailable'))
    render(<HarnessSettings />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('harnesses.acp.loadError'))
    expect(alert.textContent).toContain('acp store unavailable')
    expect(
      screen.getByRole('region', { name: label('harnesses.opencode.versionSection') })
    ).toBeTruthy()
    expect(
      screen.getByRole('region', { name: label('harnesses.codex.versionSection') })
    ).toBeTruthy()
    expect(
      screen.getByRole('region', { name: label('harnesses.claude.versionSection') })
    ).toBeTruthy()
    expect(screen.getByRole('region', { name: label('harnesses.acp.title') })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: label('settings.updates.retry') })
    ).toBeTruthy()
  })

  it('orders OpenCode version and connection before the Codex version section', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    render(<HarnessSettings />)

    const regions = screen.getAllByRole('region').map((region) => region.getAttribute('aria-label'))
    expect(regions).toEqual([
      label('harnesses.opencode.versionSection'),
      label('settings.general.connection'),
      label('harnesses.codex.versionSection'),
      label('harnesses.claude.versionSection'),
      label('harnesses.claude.accessSection'),
      label('harnesses.acp.title'),
      label('harnesses.remote.title')
    ])
  })

  const CODEX_CASES: Array<[string, Partial<HarnessStatus>, string]> = [
    [
      'checking',
      { health: 'checking', installed: false, version: undefined, latestVersion: undefined },
      label('harnesses.codex.versionPending')
    ],
    [
      'ok',
      {
        health: 'ok',
        installed: true,
        version: '0.150.0',
        latestVersion: '0.150.0'
      },
      label('harnesses.codex.upToDate')
    ],
    [
      'update-required',
      {
        health: 'update-required',
        installed: true,
        version: '0.148.0',
        latestVersion: '0.150.0'
      },
      label('harnesses.codex.updateRequired', { version: '0.148.0', minimum: CODEX_MIN_VERSION })
    ],
    [
      'update-available',
      {
        health: 'update-available',
        installed: true,
        version: '0.149.1',
        latestVersion: '0.150.0'
      },
      label('harnesses.codex.updateAvailable', { version: '0.149.1', latest: '0.150.0' })
    ],
    ['missing', {}, label('harnesses.codex.missing')]
  ]

  it.each(CODEX_CASES)('maps the %s Codex snapshot health', (_name, codexPatch, expected) => {
    useHarnessStore.setState({ snapshot: snapshot({}, codexPatch) })
    render(<HarnessSettings />)
    const codex = codexSection()

    if (codexPatch.health === 'checking') {
      expect(codex.getAllByText(label('harnesses.codex.versionPending'))).toHaveLength(2)
      expect(codex.getByRole('status').textContent).toBe(label('harnesses.codex.checking'))
      expect(
        (
          codex.getByRole('button', {
            name: label('harnesses.codex.checkAgain')
          }) as HTMLButtonElement
        ).disabled
      ).toBe(true)
    } else {
      expect(codex.getByText(expected)).toBeTruthy()
    }
    expect(
      codex.getByText(label('harnesses.codex.versionNote', { minimum: CODEX_MIN_VERSION }))
    ).toBeTruthy()
  })

  it('shows Codex missing guidance, install command and opens the Codex install page', async () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    render(<HarnessSettings />)
    const codex = codexSection()

    expect(codex.getByText(label('harnesses.codex.missing'))).toBeTruthy()
    expect(codex.getByText(label('harnesses.codex.missingDetail'))).toBeTruthy()
    expect(codex.getByText(label('harnesses.codex.notInstalled'))).toBeTruthy()
    expect(codex.getByText(label('harnesses.codex.latestUnavailable'))).toBeTruthy()
    const command = codex.getByText(CODEX_INSTALL_COMMAND)
    expect(command.tagName).toBe('PRE')
    expect(command.getAttribute('aria-label')).toBe(label('harnesses.codex.installCommand'))
    expect(codex.queryByRole('button', { name: label('harnesses.codex.update') })).toBeNull()
    expect(codex.getByRole('button', { name: label('harnesses.codex.checkAgain') })).toBeTruthy()

    fireEvent.click(codex.getByRole('button', { name: label('harnesses.codex.openInstall') }))
    await waitFor(() => expect(api.openExternal).toHaveBeenCalledWith(CODEX_INSTALL_URL))
  })

  it('runs Codex upgrade and refresh with explicit ids without locking OpenCode', async () => {
    useHarnessStore.setState({
      snapshot: snapshot(
        {
          health: 'update-available',
          version: '2.4.0',
          latestVersion: '2.6.0'
        },
        {
          health: 'update-available',
          installed: true,
          version: '0.149.1',
          latestVersion: '0.150.0'
        }
      )
    })
    let finish!: (value: HarnessSnapshot) => void
    api.upgradeHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    render(<HarnessSettings />)
    const open = openCodeSection()
    const codex = codexSection()

    fireEvent.click(codex.getByRole('button', { name: label('harnesses.codex.update') }))
    await waitFor(() => expect(api.upgradeHarness).toHaveBeenCalledWith('codex'))
    const pending = codex.getByRole('button', {
      name: label('harnesses.codex.updating')
    }) as HTMLButtonElement
    expect(pending.disabled).toBe(true)
    expect(pending.getAttribute('aria-busy')).toBe('true')
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.update')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false)
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.checkAgain')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false)

    await act(async () => {
      finish(
        snapshot(
          { health: 'update-available', version: '2.4.0', latestVersion: '2.6.0' },
          { health: 'ok', installed: true, version: '0.150.0', latestVersion: '0.150.0' }
        )
      )
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.codex).toBeNull())
    await waitFor(() => expect(codex.getByText(label('harnesses.codex.upToDate'))).toBeTruthy())

    api.refreshHarness.mockClear()
    fireEvent.click(codex.getByRole('button', { name: label('harnesses.codex.checkAgain') }))
    await waitFor(() => expect(api.refreshHarness).toHaveBeenCalledWith('codex'))
  })

  it('refreshes OpenCode explicitly while Codex is pending without locking OpenCode', async () => {
    useHarnessStore.setState({
      snapshot: snapshot(
        {
          health: 'update-available',
          version: '2.4.0',
          latestVersion: '2.6.0'
        },
        {
          health: 'update-available',
          installed: true,
          version: '0.149.1',
          latestVersion: '0.150.0'
        }
      )
    })
    let finishCodex!: (value: HarnessSnapshot) => void
    api.refreshHarness
      .mockImplementationOnce(
        () =>
          new Promise<HarnessSnapshot>((resolve) => {
            finishCodex = resolve
          })
      )
      .mockResolvedValueOnce(
        snapshot(
          { health: 'ok', version: '2.6.0', checkedAt: 700 },
          { health: 'ok', installed: true, version: '0.150.0', latestVersion: '0.150.0' }
        )
      )
    render(<HarnessSettings />)
    const open = openCodeSection()
    const codex = codexSection()

    fireEvent.click(codex.getByRole('button', { name: label('harnesses.codex.checkAgain') }))
    await waitFor(() => expect(api.refreshHarness).toHaveBeenCalledWith('codex'))
    expect(
      (
        codex.getByRole('button', {
          name: label('harnesses.codex.checkingAction')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)
    const openRefresh = open.getByRole('button', {
      name: label('harnesses.opencode.checkAgain')
    }) as HTMLButtonElement
    expect(openRefresh.disabled).toBe(false)

    fireEvent.click(openRefresh)
    await waitFor(() => expect(api.refreshHarness).toHaveBeenCalledTimes(2))
    expect(api.refreshHarness).toHaveBeenLastCalledWith('opencode')
    await waitFor(() => expect(open.getByText(label('harnesses.opencode.upToDate'))).toBeTruthy())
    expect(useHarnessStore.getState().actions.codex).toBe('refresh')
    expect(
      (
        codex.getByRole('button', {
          name: label('harnesses.codex.checkingAction')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)

    await act(async () => {
      finishCodex(
        snapshot(
          { health: 'ok', version: '2.6.0', checkedAt: 700 },
          { health: 'ok', installed: true, version: '0.150.0', latestVersion: '0.150.0' }
        )
      )
    })
    await waitFor(() => expect(useHarnessStore.getState().actions.codex).toBeNull())
    await waitFor(() => expect(codex.getByText(label('harnesses.codex.upToDate'))).toBeTruthy())
  })

  it('exposes OpenCode checking status and disables its actions until the check settles', () => {
    useHarnessStore.setState({
      snapshot: snapshot({ health: 'checking', installed: false, version: undefined })
    })
    render(<HarnessSettings />)
    const open = openCodeSection()

    expect(open.getByRole('status').textContent).toBe(label('harnesses.opencode.checking'))
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.checkAgain')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)
  })

  it('shows Codex probe, latest, upgrade and store errors only in the Codex section', () => {
    useHarnessStore.setState({
      snapshot: snapshot(
        {},
        {
          health: 'update-available',
          installed: true,
          version: '0.149.1',
          latestVersion: '0.150.0',
          latestError: 'registry 503',
          upgradeError: 'npm failed'
        }
      ),
      errors: {
        opencode: null,
        codex: { message: 'codex refresh failed', source: 'refresh' },
        claude: null
      }
    })
    render(<HarnessSettings />)
    const open = openCodeSection()
    const codex = codexSection()

    expect(open.queryByRole('alert')).toBeNull()
    const alerts = codex.getAllByRole('alert')
    expect(alerts).toHaveLength(3)
    expect(codex.getByText(label('harnesses.codex.actionError'))).toBeTruthy()
    expect(codex.getByText('codex refresh failed')).toBeTruthy()
    expect(codex.getByText(label('harnesses.codex.latestError'))).toBeTruthy()
    expect(codex.getByText('registry 503')).toBeTruthy()
    expect(codex.getByText(label('harnesses.codex.upgradeError'))).toBeTruthy()
    expect(codex.getByText('npm failed')).toBeTruthy()
  })

  it('shows Codex probe errors and an upgrade store error with the Codex upgrade label', () => {
    useHarnessStore.setState({
      snapshot: snapshot(
        {},
        {
          health: 'error',
          installed: false,
          version: undefined,
          latestVersion: undefined,
          probeError: 'permission denied'
        }
      ),
      errors: {
        opencode: null,
        codex: { message: 'codex upgrade failed', source: 'upgrade' },
        claude: null
      }
    })
    render(<HarnessSettings />)
    const codex = codexSection()

    expect(codex.getByText(label('harnesses.codex.probeError'))).toBeTruthy()
    expect(codex.getByText('permission denied')).toBeTruthy()
    expect(codex.getByText(label('harnesses.codex.upgradeError'))).toBeTruthy()
    expect(codex.getByText('codex upgrade failed')).toBeTruthy()
    expect(codex.getAllByRole('alert')).toHaveLength(2)
    expect(codex.getByRole('button', { name: label('harnesses.codex.checkAgain') })).toBeTruthy()
    expect(codex.queryByRole('button', { name: label('harnesses.codex.update') })).toBeNull()
  })
})

describe('SettingsNav harness group', () => {
  it('places the Harnesses group with OpenCode immediately before Agents', () => {
    render(<SettingsNav tab="general" onSelect={vi.fn()} />)
    const buttons = screen.getAllByRole('button')
    const harnessIndex = buttons.findIndex(
      (button) => button.textContent === label('settings.tabs.harnesses')
    )
    const opencodeIndex = buttons.findIndex(
      (button) => button.textContent === label('settings.tabs.opencode')
    )
    const agentsIndex = buttons.findIndex(
      (button) => button.textContent === label('settings.tabs.agents')
    )
    expect(harnessIndex).toBeGreaterThan(-1)
    expect(opencodeIndex).toBe(harnessIndex + 1)
    expect(agentsIndex).toBe(opencodeIndex + 1)
  })

  it('selects opencode when the OpenCode child is clicked', () => {
    const select = vi.fn()
    render(<SettingsNav tab="general" onSelect={select} />)
    fireEvent.click(screen.getByRole('button', { name: label('settings.tabs.opencode') }))
    expect(select).toHaveBeenCalledWith('opencode')
  })

  it('selects opencode when Harnesses is expanded from another tab', () => {
    const select = vi.fn()
    render(<SettingsNav tab="general" onSelect={select} />)
    const trigger = screen.getByRole('button', { name: label('settings.tabs.harnesses') })

    fireEvent.click(trigger)
    expect(select).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: label('settings.tabs.opencode') })).toBeNull()

    fireEvent.click(trigger)
    expect(select).toHaveBeenCalledWith('opencode')
    expect(screen.getByRole('button', { name: label('settings.tabs.opencode') })).toBeTruthy()
  })

  it('keeps the OpenCode child current and expanded on the opencode tab', () => {
    const select = vi.fn()
    render(<SettingsNav tab="opencode" onSelect={select} />)
    const child = screen.getByRole('button', { name: label('settings.tabs.opencode') })
    expect(child.getAttribute('aria-current')).toBe('page')

    const trigger = screen.getByRole('button', { name: label('settings.tabs.harnesses') })
    fireEvent.click(trigger)
    expect(select).not.toHaveBeenCalled()
    expect(
      screen
        .getByRole('button', { name: label('settings.tabs.opencode') })
        .getAttribute('aria-current')
    ).toBe('page')
  })

  it('keeps the Agents group independent from Harnesses', () => {
    const select = vi.fn()
    render(<SettingsNav tab="general" onSelect={select} />)
    const agentsTrigger = screen.getByRole('button', { name: label('settings.tabs.agents') })
    const harnessTrigger = screen.getByRole('button', {
      name: label('settings.tabs.harnesses')
    })

    fireEvent.click(agentsTrigger)
    expect(screen.queryByRole('button', { name: label('settings.agents.roles') })).toBeNull()
    expect(screen.getByRole('button', { name: label('settings.tabs.opencode') })).toBeTruthy()

    fireEvent.click(harnessTrigger)
    expect(select).not.toHaveBeenCalled()
    fireEvent.click(agentsTrigger)
    expect(select).toHaveBeenCalledWith('roles')
    expect(screen.getByRole('button', { name: label('settings.agents.roles') })).toBeTruthy()
    expect(screen.queryByRole('button', { name: label('settings.tabs.opencode') })).toBeNull()
  })
})

describe('SettingsPane harness tab', () => {
  it('renders HarnessSettings for the opencode tab', () => {
    useAppStore.setState({ settingsSection: 'opencode' })
    useHarnessStore.setState({ snapshot: snapshot() })
    render(<SettingsPane />)

    expect(screen.getByRole('heading', { name: label('harnesses.opencode.title') })).toBeTruthy()
    expect(
      screen.getByRole('region', { name: label('harnesses.opencode.versionSection') })
    ).toBeTruthy()
  })
})
