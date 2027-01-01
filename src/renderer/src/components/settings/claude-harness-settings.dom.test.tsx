// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_INSTALL_COMMAND,
  CLAUDE_INSTALL_COMMAND_UNIX,
  CLAUDE_INSTALL_URL,
  CLAUDE_LOGIN_COMMAND,
  CLAUDE_MIN_VERSION,
  type HarnessAuthStatus,
  type HarnessSnapshot,
  type HarnessStatus
} from '../../../../shared/harness'
import { label } from '../../../../shared/labels'
import { useAppStore } from '@/stores/app-store'
import { stopHarnessStore, useHarnessStore } from '@/stores/harness-store'
import { HarnessSettings } from './harness-settings'

const initialAppState = useAppStore.getState()

function baseStatus(id: HarnessStatus['id']): HarnessStatus {
  return {
    id,
    health: 'ok',
    installed: true,
    version: '2.6.0',
    minimumVersion: '2.3.0',
    latestVersion: '2.6.0',
    updating: false,
    checkedAt: 100
  }
}

const SIGNED_IN: HarnessAuthStatus = {
  authenticated: true,
  email: 'dev@example.com',
  subscriptionType: 'pro',
  method: 'claude.ai',
  provider: 'firstParty',
  detail: 'env: CLAUDE_CONFIG_DIR'
}

function claudeStatus(
  patch: Partial<HarnessStatus> = {},
  auth: HarnessAuthStatus | null = SIGNED_IN
): HarnessStatus {
  return {
    id: 'claude',
    health: 'ok',
    installed: true,
    version: CLAUDE_MIN_VERSION,
    minimumVersion: CLAUDE_MIN_VERSION,
    latestVersion: CLAUDE_MIN_VERSION,
    updating: false,
    checkedAt: 100,
    path: '/usr/local/bin/claude',
    ...(auth !== null ? { auth } : {}),
    ...patch
  }
}

function snapshot(
  claudePatch: Partial<HarnessStatus> = {},
  auth: HarnessAuthStatus | null = SIGNED_IN
): HarnessSnapshot {
  return {
    opencode: baseStatus('opencode'),
    codex: { ...baseStatus('codex'), health: 'missing', installed: false },
    claude: claudeStatus(claudePatch, auth)
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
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
    refreshHarness: vi.fn(async () => snapshot()),
    upgradeHarness: vi.fn(async () => snapshot()),
    setClaudePath: vi.fn(async () => snapshot()),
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

function resetStores(): void {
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
  resetStores()
  useAppStore.setState(initialAppState, true)
  api = installApi()
})

afterEach(() => {
  cleanup()
  resetStores()
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function versionSection(): ReturnType<typeof within> {
  return within(screen.getByRole('region', { name: label('harnesses.claude.versionSection') }))
}

function accessSection(): ReturnType<typeof within> {
  return within(screen.getByRole('region', { name: label('harnesses.claude.accessSection') }))
}

function pathInput(): HTMLInputElement {
  return screen.getByLabelText(label('harnesses.claude.manualPath')) as HTMLInputElement
}

describe('ClaudeHarnessSections authentication and path', () => {
  it('shows authenticated account details, detected path and the hosting note', () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    render(<HarnessSettings />)
    const access = accessSection()

    expect(access.getByText(label('harnesses.claude.authenticated'))).toBeTruthy()
    expect(access.getByText(label('harnesses.claude.email'))).toBeTruthy()
    expect(access.getByText('dev@example.com')).toBeTruthy()
    expect(access.getByText(label('harnesses.claude.subscription'))).toBeTruthy()
    expect(access.getByText('pro')).toBeTruthy()
    expect(access.getByText(label('harnesses.claude.method'))).toBeTruthy()
    expect(access.getByText('claude.ai')).toBeTruthy()
    expect(access.getByText(label('harnesses.claude.provider'))).toBeTruthy()
    expect(access.getByText('firstParty')).toBeTruthy()
    expect(access.getByText(label('harnesses.claude.detail'))).toBeTruthy()
    expect(access.getByText('env: CLAUDE_CONFIG_DIR')).toBeTruthy()
    expect(access.getByText(label('harnesses.claude.path'))).toBeTruthy()
    expect(access.getByText('/usr/local/bin/claude')).toBeTruthy()
    expect(access.getByText(label('harnesses.claude.hostingNote'))).toBeTruthy()
    expect(access.queryByText(CLAUDE_LOGIN_COMMAND)).toBeNull()
    expect(document.querySelector('[class*="@[480px]/harness:grid-cols"]')).toBeTruthy()
  })

  it('shows the login command and API-provider hint when not signed in', () => {
    useHarnessStore.setState({
      snapshot: snapshot({}, { authenticated: false, detail: 'ignore me' })
    })
    render(<HarnessSettings />)
    const access = accessSection()

    expect(access.getByText(label('harnesses.claude.unauthenticated'))).toBeTruthy()
    expect(access.queryByText(label('harnesses.claude.email'))).toBeNull()
    const command = access.getByText(CLAUDE_LOGIN_COMMAND)
    expect(command.tagName).toBe('PRE')
    expect(command.getAttribute('aria-label')).toBe(label('harnesses.claude.loginCommand'))
    expect(command.tabIndex).toBe(0)
    expect(access.getByText(label('harnesses.claude.loginHint'))).toBeTruthy()
    expect(access.queryByRole('button', { name: /login|sign/i })).toBeNull()
  })

  it('shows unavailable instead of signed out when auth is absent', () => {
    useHarnessStore.setState({ snapshot: snapshot({}, null) })
    render(<HarnessSettings />)
    const access = accessSection()

    expect(access.getByText(label('harnesses.claude.authUnavailable'))).toBeTruthy()
    expect(access.queryByText(label('harnesses.claude.unauthenticated'))).toBeNull()
    expect(access.queryByText(CLAUDE_LOGIN_COMMAND)).toBeNull()
  })

  it('shows auth errors separately with ErrorNote', () => {
    useHarnessStore.setState({
      snapshot: snapshot({}, { authenticated: false, error: 'status command failed' })
    })
    render(<HarnessSettings />)
    const access = accessSection()

    expect(access.getByText(label('harnesses.claude.unauthenticated'))).toBeTruthy()
    const alert = access.getByRole('alert')
    expect(alert.textContent).toContain(label('harnesses.claude.authError'))
    expect(alert.textContent).toContain('status command failed')
  })

  it('runs missing install help, docs link and refresh without showing Update', async () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'missing',
        installed: false,
        version: undefined,
        latestVersion: undefined,
        path: undefined
      })
    })
    render(<HarnessSettings />)
    const version = versionSection()

    expect(version.getByText(label('harnesses.claude.missing'))).toBeTruthy()
    expect(version.getByText(label('harnesses.claude.missingDetail'))).toBeTruthy()
    expect(version.getByText(label('harnesses.claude.notInstalled'))).toBeTruthy()
    const windows = version.getByText(CLAUDE_INSTALL_COMMAND)
    const unix = version.getByText(CLAUDE_INSTALL_COMMAND_UNIX)
    expect(windows.tagName).toBe('PRE')
    expect(windows.getAttribute('aria-label')).toBe(label('harnesses.claude.installCommand'))
    expect(windows.tabIndex).toBe(0)
    expect(unix.tagName).toBe('PRE')
    expect(unix.getAttribute('aria-label')).toBe(label('harnesses.claude.installCommandUnix'))
    expect(version.queryByRole('button', { name: label('harnesses.claude.update') })).toBeNull()

    fireEvent.click(version.getByRole('button', { name: label('harnesses.claude.openInstall') }))
    await waitFor(() => expect(api.openExternal).toHaveBeenCalledWith(CLAUDE_INSTALL_URL))
    expect(accessSection().getByText(label('harnesses.claude.pathMissing'))).toBeTruthy()
    fireEvent.click(version.getByRole('button', { name: label('harnesses.claude.checkAgain') }))
    await waitFor(() => expect(api.refreshHarness).toHaveBeenCalledWith('claude'))
  })

  it('offers Claude update with pending lock and refresh with pending label', async () => {
    useHarnessStore.setState({
      snapshot: snapshot({
        health: 'update-available',
        version: '2.1.0',
        latestVersion: '2.2.0'
      })
    })
    const pending = deferred<HarnessSnapshot>()
    api.upgradeHarness.mockReturnValueOnce(pending.promise)
    render(<HarnessSettings />)
    const version = versionSection()
    const open = within(
      screen.getByRole('region', { name: label('harnesses.opencode.versionSection') })
    )

    expect(
      version.getByText(
        label('harnesses.claude.updateAvailable', { version: '2.1.0', latest: '2.2.0' })
      )
    ).toBeTruthy()
    fireEvent.click(version.getByRole('button', { name: label('harnesses.claude.update') }))
    await waitFor(() => expect(api.upgradeHarness).toHaveBeenCalledWith('claude'))
    const updating = version.getByRole('button', {
      name: label('harnesses.claude.updating')
    }) as HTMLButtonElement
    expect(updating.disabled).toBe(true)
    expect(updating.getAttribute('aria-busy')).toBe('true')
    expect(
      (
        open.getByRole('button', {
          name: label('harnesses.opencode.checkAgain')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false)

    pending.resolve(snapshot({ health: 'ok', version: '2.2.0', latestVersion: '2.2.0' }))
    await waitFor(() => expect(useHarnessStore.getState().actions.claude).toBeNull())
    await waitFor(() => expect(version.getByText(label('harnesses.claude.upToDate'))).toBeTruthy())

    let finish!: (value: HarnessSnapshot) => void
    api.refreshHarness.mockImplementationOnce(
      () =>
        new Promise<HarnessSnapshot>((resolve) => {
          finish = resolve
        })
    )
    fireEvent.click(version.getByRole('button', { name: label('harnesses.claude.checkAgain') }))
    await waitFor(() => expect(api.refreshHarness).toHaveBeenCalledWith('claude'))
    const checking = version.getByRole('button', {
      name: label('harnesses.claude.checkingAction')
    }) as HTMLButtonElement
    expect(checking.disabled).toBe(true)
    expect(checking.getAttribute('aria-busy')).toBe('true')
    await act(async () => finish(snapshot()))
  })

  it('saves a trimmed manual path, disables controls while saving and clears the draft', async () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    const pending = deferred<HarnessSnapshot>()
    api.setClaudePath.mockReturnValueOnce(pending.promise)
    render(<HarnessSettings />)
    const access = accessSection()
    const save = access.getByRole('button', {
      name: label('harnesses.claude.savePath')
    }) as HTMLButtonElement
    const clear = access.getByRole('button', {
      name: label('harnesses.claude.clearPath')
    }) as HTMLButtonElement
    expect(save.disabled).toBe(true)

    fireEvent.change(pathInput(), { target: { value: '  /opt/new-claude  ' } })
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(api.setClaudePath).toHaveBeenCalledWith({ path: '/opt/new-claude' }))
    const saving = access.getByRole('button', {
      name: label('harnesses.claude.savingPath')
    }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    expect(saving.getAttribute('aria-busy')).toBe('true')
    expect(clear.disabled).toBe(true)
    expect(clear.getAttribute('aria-busy')).toBe('true')
    expect(pathInput().disabled).toBe(true)

    pending.resolve(snapshot({ path: '/opt/new-claude' }, null))
    await waitFor(() => expect(useHarnessStore.getState().actions.claude).toBeNull())
    await waitFor(() => expect(pathInput().value).toBe(''))
    expect(access.getByText('/opt/new-claude')).toBeTruthy()
  })

  it('preserves the draft and shows the path error by the field on rejection', async () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    api.setClaudePath.mockRejectedValueOnce(new Error('not executable'))
    render(<HarnessSettings />)
    const access = accessSection()

    fireEvent.change(pathInput(), { target: { value: '/bad/claude' } })
    fireEvent.click(access.getByRole('button', { name: label('harnesses.claude.savePath') }))

    const alert = await access.findByRole('alert')
    expect(alert.textContent).toContain(label('harnesses.claude.pathError'))
    expect(alert.textContent).toContain('not executable')
    expect(pathInput().value).toBe('/bad/claude')
    expect(pathInput().getAttribute('aria-invalid')).toBe('true')
    expect(pathInput().getAttribute('aria-describedby')).toBe(alert.id)
    expect(versionSection().queryByRole('alert')).toBeNull()
    expect(access.getByText('/usr/local/bin/claude')).toBeTruthy()
  })

  it('sends null for Use detected and clears the draft on success', async () => {
    useHarnessStore.setState({ snapshot: snapshot() })
    api.setClaudePath.mockResolvedValueOnce(snapshot({ path: undefined }))
    render(<HarnessSettings />)
    const access = accessSection()

    fireEvent.change(pathInput(), { target: { value: '/manual/claude' } })
    fireEvent.click(access.getByRole('button', { name: label('harnesses.claude.clearPath') }))
    await waitFor(() => expect(api.setClaudePath).toHaveBeenCalledWith({ path: null }))
    await waitFor(() => expect(pathInput().value).toBe(''))
    expect(access.getByText(label('harnesses.claude.pathMissing'))).toBeTruthy()
  })

  it('stays available while the rooms flag is off and shows Claude version errors', () => {
    useAppStore.setState({ harnessOrchestrator: false })
    useHarnessStore.setState({
      snapshot: snapshot({ latestError: 'registry down', probeError: 'probe broken' }, null)
    })
    render(<HarnessSettings />)
    const version = versionSection()
    expect(version.getByText(label('harnesses.claude.probeError'))).toBeTruthy()
    expect(version.getByText('probe broken')).toBeTruthy()
    expect(version.getByText(label('harnesses.claude.latestError'))).toBeTruthy()
    expect(version.getByText('registry down')).toBeTruthy()
    expect(
      screen.getByRole('heading', { name: label('harnesses.claude.versionSection') })
    ).toBeTruthy()
  })
})
