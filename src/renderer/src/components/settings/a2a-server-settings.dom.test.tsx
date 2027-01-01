// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import type {
  A2aServerSettings as A2aServerSettingsValue,
  A2aServerStatus,
  A2aState,
  SetA2aServerInput
} from '../../../../shared/a2a-server'
import type { Team } from '../../../../shared/team-types'
import type { Bot } from '../../../../shared/types'
import { useAppStore } from '@/stores/app-store'
import { stopHarnessStore, useHarnessStore } from '@/stores/harness-store'
import { A2aServerSettings } from './a2a-server-settings'
import { MAX_A2A_EXPOSURES } from './a2a-server-model'
import { HarnessSettings } from './harness-settings'

const initialAppState = useAppStore.getState()

function settings(patch: Partial<A2aServerSettingsValue> = {}): A2aServerSettingsValue {
  return { enabled: false, mode: 'loopback', exposures: [], ...patch }
}

function status(patch: Partial<A2aServerStatus> = {}): A2aServerStatus {
  return { available: true, running: false, mode: 'loopback', exposures: [], ...patch }
}

function state(
  patch: {
    settings?: Partial<A2aServerSettingsValue>
    status?: Partial<A2aServerStatus>
    tokenConfigured?: boolean
    tokenPersisted?: boolean
    secureStorageAvailable?: boolean
  } = {}
): A2aState {
  const nextSettings = settings(patch.settings)
  return {
    settings: nextSettings,
    status: status({ mode: nextSettings.mode, ...patch.status }),
    tokenConfigured: patch.tokenConfigured ?? false,
    tokenPersisted: patch.tokenPersisted ?? false,
    secureStorageAvailable: patch.secureStorageAvailable ?? true
  }
}

function configuredState(
  patch: {
    settings?: Partial<A2aServerSettingsValue>
    status?: Partial<A2aServerStatus>
    tokenPersisted?: boolean
    secureStorageAvailable?: boolean
  } = {}
): A2aState {
  return state({ ...patch, tokenConfigured: true, tokenPersisted: patch.tokenPersisted ?? true })
}

function bot(id: string, name: string): Bot {
  return { id, name } as Bot
}

function team(id: string, name: string): Team {
  return { id, name, brief: '', members: [], createdAt: 1, updatedAt: 1 }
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
  getA2aState: ReturnType<typeof vi.fn>
  setA2aSettings: ReturnType<typeof vi.fn>
  copyA2aToken: ReturnType<typeof vi.fn>
  listTeams: ReturnType<typeof vi.fn>
  getAcpProfiles: ReturnType<typeof vi.fn>
  setAcpProfiles: ReturnType<typeof vi.fn>
  getHarnessState: ReturnType<typeof vi.fn>
  onHarnessState: ReturnType<typeof vi.fn>
  refreshHarness: ReturnType<typeof vi.fn>
  upgradeHarness: ReturnType<typeof vi.fn>
  setClaudePath: ReturnType<typeof vi.fn>
  getRemoteProfiles: ReturnType<typeof vi.fn>
  setRemoteProfiles: ReturnType<typeof vi.fn>
  setRemoteProfileCredential: ReturnType<typeof vi.fn>
  openExternal: ReturnType<typeof vi.fn>
} {
  const api = {
    getA2aState: vi.fn(async () => state()),
    setA2aSettings: vi.fn(async (input: SetA2aServerInput): Promise<A2aState> => ({
      settings: input.settings,
      status: status({ mode: input.settings.mode }),
      tokenConfigured: input.token !== undefined,
      tokenPersisted: input.token !== undefined,
      secureStorageAvailable: true
    })),
    copyA2aToken: vi.fn(async (): Promise<void> => undefined),
    listTeams: vi.fn(async () => [] as Team[]),
    getAcpProfiles: vi.fn(async () => []),
    setAcpProfiles: vi.fn(async (input: { profiles: unknown[] }) => input.profiles),
    getHarnessState: vi.fn(async () => null),
    onHarnessState: vi.fn(() => () => {}),
    refreshHarness: vi.fn(async () => null),
    upgradeHarness: vi.fn(async () => null),
    setClaudePath: vi.fn(async () => null),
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
  useAppStore.setState(initialAppState, true)
  api = installApi()
})

afterEach(() => {
  cleanup()
  resetHarnessStore()
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

async function renderReady(
  options: { value?: A2aState; bots?: Bot[]; teams?: Team[] } = {}
): Promise<void> {
  if (options.bots) useAppStore.setState({ bots: options.bots })
  api.listTeams.mockResolvedValueOnce(options.teams ?? [])
  api.getA2aState.mockResolvedValueOnce(options.value ?? state())
  render(<A2aServerSettings />)
  await waitFor(() => expect(screen.queryByText(label('settings.a2a.loading'))).toBeNull())
  await screen.findByRole('button', { name: label('settings.a2a.add') })
}

function tokenInput(): HTMLInputElement {
  return screen.getByLabelText(label('settings.a2a.token')) as HTMLInputElement
}

function addButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('settings.a2a.add') }) as HTMLButtonElement
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('settings.a2a.save') }) as HTMLButtonElement
}

function discardButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('settings.a2a.discard')
  }) as HTMLButtonElement
}

function refreshButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('settings.a2a.refresh')
  }) as HTMLButtonElement
}

function retryButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('settings.updates.retry') }) as HTMLButtonElement
}

function copyTokenButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('settings.a2a.copyToken')
  }) as HTMLButtonElement
}

function clearTokenButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('settings.a2a.clearToken')
  }) as HTMLButtonElement
}

function removeButton(id: string): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('settings.a2a.remove', { id })
  }) as HTMLButtonElement
}

function exposureRows(): HTMLElement[] {
  const editable = screen
    .getAllByRole('list')
    .find((list) => list.getAttribute('aria-label') === null)
  if (!editable) throw new Error('editable exposure list not found')
  return within(editable).getAllByRole('listitem')
}

function rowKind(row: HTMLElement): HTMLButtonElement {
  return within(row).getByRole('combobox', {
    name: label('settings.a2a.kind')
  }) as HTMLButtonElement
}

function rowTarget(row: HTMLElement): HTMLButtonElement {
  return within(row).getByRole('combobox', {
    name: label('settings.a2a.target')
  }) as HTMLButtonElement
}

function rowId(row: HTMLElement): HTMLInputElement {
  return within(row).getByLabelText(label('settings.a2a.id')) as HTMLInputElement
}

async function chooseOption(
  user: ReturnType<typeof userEvent.setup>,
  select: HTMLElement,
  name: string
): Promise<void> {
  select.focus()
  await user.keyboard('{ArrowDown}')
  await user.click(await screen.findByRole('option', { name }))
}

function installClipboard(writeText: ReturnType<typeof vi.fn>): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true
  })
}

describe('A2aServerSettings loading', () => {
  it('shows a named loading status, then the empty exposures state', async () => {
    const pending = deferred<A2aState>()
    api.getA2aState.mockReturnValueOnce(pending.promise)
    const { container } = render(<A2aServerSettings />)

    expect(screen.getByRole('region', { name: label('settings.a2a.title') })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(label('settings.a2a.loading'))
    expect(screen.queryByRole('button', { name: label('settings.a2a.add') })).toBeNull()
    expect(screen.queryByLabelText(label('settings.a2a.token'))).toBeNull()
    expect(container.querySelector('[class*="@container/a2a"]')).toBeTruthy()

    await act(async () => {
      pending.resolve(state())
    })
    await screen.findByText(label('settings.a2a.empty'))
    expect(addButton().disabled).toBe(false)
    expect(saveButton().disabled).toBe(true)
    expect(discardButton().disabled).toBe(true)
    expect(screen.getByText(label('settings.a2a.protocol'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.tokenHint'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.tokenNotConfigured'))).toBeTruthy()
    expect(copyTokenButton().disabled).toBe(true)
    expect(screen.queryByRole('button', { name: label('settings.a2a.clearToken') })).toBeNull()
  })

  it('shows a load failure alert with Retry focus handoff', async () => {
    api.getA2aState.mockRejectedValueOnce(new Error('disk unavailable secret-token-abc'))
    render(<A2aServerSettings />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.loadError'))
    expect(alert.textContent).not.toContain('disk unavailable')
    expect(alert.textContent).not.toContain('secret-token-abc')
    expect(screen.queryByLabelText(label('settings.a2a.token'))).toBeNull()

    const pending = deferred<A2aState>()
    api.getA2aState.mockReturnValueOnce(pending.promise)
    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getA2aState).toHaveBeenCalledTimes(2))
    const statusHost = screen.getByRole('status').parentElement as HTMLElement
    expect(statusHost.tabIndex).toBe(-1)
    await waitFor(() => expect(document.activeElement).toBe(statusHost))

    await act(async () => {
      pending.resolve(state())
    })
    await screen.findByText(label('settings.a2a.empty'))
    expect(document.activeElement).toBe(statusHost)
  })

  it('surfaces team target load errors and recovers on Retry', async () => {
    api.getA2aState.mockResolvedValueOnce(state())
    api.listTeams.mockRejectedValueOnce(new Error('teams offline secret-token-abc'))
    render(<A2aServerSettings />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.targetsError'))
    expect(alert.textContent).not.toContain('teams offline')
    expect(alert.textContent).not.toContain('secret-token-abc')
    expect(screen.queryByLabelText(label('settings.a2a.token'))).toBeNull()

    api.getA2aState.mockResolvedValueOnce(state())
    api.listTeams.mockResolvedValueOnce([team('t1', 'Delivery Team')])
    fireEvent.click(retryButton())
    await screen.findByText(label('settings.a2a.empty'))
    const user = userEvent.setup()
    fireEvent.click(addButton())
    const row = exposureRows()[0] as HTMLElement
    await chooseOption(user, rowKind(row), label('settings.a2a.team'))
    await chooseOption(user, rowTarget(row), 'Delivery Team')
    expect(rowTarget(row).textContent).toContain('Delivery Team')
  })

  it('shows Unavailable with the backend error and disables Save', async () => {
    const disabled = state({
      status: {
        available: false,
        running: false,
        error: 'The experimental harness orchestrator is disabled'
      }
    })
    api.listTeams.mockResolvedValueOnce([])
    api.getA2aState.mockResolvedValueOnce(disabled)
    render(<A2aServerSettings />)
    await screen.findByText(label('settings.a2a.empty'))

    expect(screen.getByText(label('settings.a2a.unavailable'))).toBeTruthy()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.serverError'))
    expect(alert.textContent).toContain('The experimental harness orchestrator is disabled')
    expect(addButton().disabled).toBe(false)
    fireEvent.click(screen.getByRole('switch', { name: label('settings.a2a.enabled') }))
    expect(saveButton().disabled).toBe(true)
    fireEvent.click(discardButton())
    expect(tokenInput().value).toBe('')
  })
})

describe('A2aServerSettings flag gating', () => {
  it('hides the section when the flag is off, reloads on return and ignores stale responses', async () => {
    useAppStore.setState({ harnessOrchestrator: false })
    render(<HarnessSettings />)
    expect(screen.queryByRole('region', { name: label('settings.a2a.title') })).toBeNull()
    expect(api.getA2aState).not.toHaveBeenCalled()

    const stale = deferred<A2aState>()
    api.getA2aState.mockReturnValueOnce(stale.promise)
    act(() => useAppStore.setState({ harnessOrchestrator: true }))
    const region = await screen.findByRole('region', { name: label('settings.a2a.title') })
    expect(within(region).getByRole('status').textContent).toBe(label('settings.a2a.loading'))
    expect(api.getA2aState).toHaveBeenCalledTimes(1)

    act(() => useAppStore.setState({ harnessOrchestrator: false }))
    expect(screen.queryByRole('region', { name: label('settings.a2a.title') })).toBeNull()
    await act(async () => {
      stale.resolve(configuredState())
    })

    const fresh = deferred<A2aState>()
    api.getA2aState.mockReturnValueOnce(fresh.promise)
    act(() => useAppStore.setState({ harnessOrchestrator: true }))
    await waitFor(() => expect(api.getA2aState).toHaveBeenCalledTimes(2))
    const nextRegion = screen.getByRole('region', { name: label('settings.a2a.title') })
    await waitFor(() =>
      expect(within(nextRegion).getByRole('status').textContent).toBe(label('settings.a2a.loading'))
    )
    await act(async () => {
      fresh.resolve(configuredState())
    })
    await screen.findByText(label('settings.a2a.empty'))
    expect(
      (within(nextRegion).getByLabelText(label('settings.a2a.token')) as HTMLInputElement).value
    ).toBe('')
    expect(within(nextRegion).getByText(label('settings.a2a.tokenConfigured'))).toBeTruthy()
    expect(api.setA2aSettings).not.toHaveBeenCalled()
  })

  it('ignores an earlier team response that resolves after a flag cycle', async () => {
    useAppStore.setState({ harnessOrchestrator: false })
    render(<HarnessSettings />)
    const oldTeams = deferred<Team[]>()
    api.getA2aState.mockResolvedValueOnce(state())
    api.listTeams.mockReturnValueOnce(oldTeams.promise)
    act(() => useAppStore.setState({ harnessOrchestrator: true }))
    await waitFor(() => expect(api.listTeams).toHaveBeenCalledTimes(1))

    act(() => useAppStore.setState({ harnessOrchestrator: false }))
    const freshTeams = deferred<Team[]>()
    api.getA2aState.mockResolvedValueOnce(state())
    api.listTeams.mockReturnValueOnce(freshTeams.promise)
    act(() => useAppStore.setState({ harnessOrchestrator: true }))
    await waitFor(() => expect(api.listTeams).toHaveBeenCalledTimes(2))
    await act(async () => {
      freshTeams.resolve([team('fresh', 'Fresh Team')])
    })
    await screen.findByText(label('settings.a2a.empty'))

    const user = userEvent.setup()
    fireEvent.click(addButton())
    const row = exposureRows()[0] as HTMLElement
    await chooseOption(user, rowKind(row), label('settings.a2a.team'))
    await chooseOption(user, rowTarget(row), 'Fresh Team')
    expect(rowTarget(row).textContent).toContain('Fresh Team')

    await act(async () => {
      oldTeams.resolve([team('old', 'Stale Team')])
    })
    rowTarget(row).focus()
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('option', { name: 'Fresh Team' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: 'Stale Team' })).toBeNull()
  })
})

describe('A2aServerSettings exposures', () => {
  it('shows no-targets hint and adds a focused row with target slug suggestion', async () => {
    const user = userEvent.setup()
    await renderReady({
      bots: [bot('a1', 'Research Bot'), bot('a4', '!!!'), bot('a2', 'Same Name')]
    })
    fireEvent.click(addButton())
    const rows = exposureRows()
    expect(rows).toHaveLength(1)
    const row = rows[0] as HTMLElement
    const kind = rowKind(row)
    await waitFor(() => expect(document.activeElement).toBe(kind))
    expect(kind.textContent).toContain(label('settings.a2a.agent'))
    expect(rowTarget(row).textContent).toContain(label('settings.a2a.selectTarget'))
    expect(rowId(row).value).toBe('')

    await chooseOption(user, rowTarget(row), '!!!')
    expect(rowId(row).value).toBe('')
    await chooseOption(user, rowTarget(row), 'Research Bot')
    await waitFor(() => expect(rowId(row).value).toBe('research-bot'))

    fireEvent.change(rowId(row), { target: { value: 'custom' } })
    await chooseOption(user, rowTarget(row), 'Same Name')
    expect(rowId(row).value).toBe('custom')

    await chooseOption(user, rowKind(row), label('settings.a2a.team'))
    expect(rowTarget(row).textContent).toContain(label('settings.a2a.selectTarget'))
    expect(rowId(row).value).toBe('custom')
  })

  it('shows a no-targets hint described by the selected kind picker', async () => {
    await renderReady()
    fireEvent.click(addButton())
    const row = exposureRows()[0] as HTMLElement
    const target = rowTarget(row)
    const hint = within(row).getByText(label('settings.a2a.noTargets'))
    expect(target.textContent).toContain(label('settings.a2a.selectTarget'))
    expect(hint.id).toBeTruthy()
    expect((target.getAttribute('aria-describedby') ?? '').split(/\s+/)).toContain(hint.id)
    const remove = within(row).getByRole('button', {
      name: label('settings.a2a.removeRow', { number: 1 })
    })
    expect(remove.textContent).toBe(label('settings.a2a.removeLabel'))
  })

  it('shows a fixed Remove label with a row-specific accessible name for a long ID', async () => {
    const longId = 'a'.repeat(180)
    await renderReady({
      bots: [bot('a1', 'One')],
      value: state({
        settings: { exposures: [{ id: longId, kind: 'agent', targetId: 'a1' }] }
      })
    })
    const remove = screen.getByRole('button', {
      name: label('settings.a2a.remove', { id: longId })
    })
    expect(remove.textContent).toBe(label('settings.a2a.removeLabel'))
    expect(remove.getAttribute('aria-label')).toBe(label('settings.a2a.remove', { id: longId }))
  })

  it('leaves slug collisions for the user and clears an unedited suggestion on kind change', async () => {
    const user = userEvent.setup()
    await renderReady({
      bots: [bot('a1', 'Same Name'), bot('a2', 'Same-Name')],
      teams: [team('t1', 'Delivery Team')]
    })
    fireEvent.click(addButton())
    let rows = exposureRows()
    await chooseOption(user, rowTarget(rows[0] as HTMLElement), 'Same Name')
    expect(rowId(rows[0] as HTMLElement).value).toBe('same-name')

    fireEvent.click(addButton())
    rows = exposureRows()
    await chooseOption(user, rowTarget(rows[1] as HTMLElement), 'Same-Name')
    expect(rowId(rows[1] as HTMLElement).value).toBe('same-name')
    expect(saveButton().disabled).toBe(false)

    fireEvent.click(saveButton())
    await waitFor(() => expect(document.activeElement).toBe(rowId(rows[0] as HTMLElement)))
    expect(rowId(rows[0] as HTMLElement).getAttribute('aria-invalid')).toBe('true')
    expect(rowId(rows[1] as HTMLElement).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByText(label('settings.a2a.idDuplicate'))).toHaveLength(2)
    expect(api.setA2aSettings).not.toHaveBeenCalled()

    await chooseOption(user, rowKind(rows[0] as HTMLElement), label('settings.a2a.team'))
    expect(rowId(rows[0] as HTMLElement).value).toBe('')
    await chooseOption(user, rowTarget(rows[0] as HTMLElement), 'Delivery Team')
    expect(rowId(rows[0] as HTMLElement).value).toBe('delivery-team')
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: {
        enabled: false,
        mode: 'loopback',
        exposures: [
          { id: 'delivery-team', kind: 'team', targetId: 't1' },
          { id: 'same-name', kind: 'agent', targetId: 'a2' }
        ]
      }
    })
  })

  it('keeps a missing saved target visible and blocks save until it is replaced', async () => {
    const initial = state({
      settings: {
        exposures: [{ id: 'ghost', kind: 'agent', targetId: 'gone' }]
      },
      status: {
        available: true,
        running: true,
        mode: 'loopback',
        exposures: [
          {
            id: 'ghost',
            kind: 'agent',
            targetId: 'gone',
            name: 'gone',
            available: false,
            error: 'Target not found'
          }
        ]
      }
    })
    await renderReady({ bots: [bot('a1', 'Research')], value: initial })
    const row = exposureRows()[0] as HTMLElement
    expect(rowTarget(row).textContent).toContain(
      label('settings.a2a.missingTarget', { id: 'gone' })
    )
    const statusList = screen.getByRole('list', { name: label('settings.a2a.status') })
    expect(within(statusList).getByText(label('settings.a2a.exposureUnavailable'))).toBeTruthy()
    expect(within(statusList).queryByText('Target not found')).toBeNull()
    expect(
      within(statusList).queryByRole('button', {
        name: label('settings.a2a.copyCard', { id: 'ghost' })
      })
    ).toBeNull()

    fireEvent.click(screen.getByRole('switch', { name: label('settings.a2a.enabled') }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(document.activeElement).toBe(rowTarget(row)))
    expect(rowTarget(row).getAttribute('aria-invalid')).toBe('true')
    const errorId = rowTarget(row).getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(errorId)?.textContent).toBe(label('settings.a2a.targetRequired'))
    expect(api.setA2aSettings).not.toHaveBeenCalled()

    const user = userEvent.setup()
    await chooseOption(user, rowTarget(row), 'Research')
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'ghost', kind: 'agent', targetId: 'a1' }]
      }
    })
  })

  it('removes exposure rows with next, previous and Add focus', async () => {
    const initial = state({
      settings: {
        exposures: [
          { id: 'one', kind: 'agent', targetId: 'a1' },
          { id: 'two', kind: 'agent', targetId: 'a1' },
          { id: 'three', kind: 'agent', targetId: 'a1' }
        ]
      }
    })
    await renderReady({ bots: [bot('a1', 'One')], value: initial })

    fireEvent.click(removeButton('two'))
    await waitFor(() =>
      expect(document.activeElement).toBe(rowKind(exposureRows()[1] as HTMLElement))
    )
    expect(exposureRows()).toHaveLength(2)

    fireEvent.click(removeButton('three'))
    await waitFor(() =>
      expect(document.activeElement).toBe(rowKind(exposureRows()[0] as HTMLElement))
    )
    expect(exposureRows()).toHaveLength(1)

    fireEvent.click(removeButton('one'))
    await waitFor(() => expect(document.activeElement).toBe(addButton()))
    expect(screen.getByText(label('settings.a2a.empty'))).toBeTruthy()
  })

  it('disables Add and shows the limit at the maximum exposure count', async () => {
    const exposures = Array.from({ length: MAX_A2A_EXPOSURES }, (_, index) => ({
      id: `exposure-${index + 1}`,
      kind: 'agent' as const,
      targetId: 'a1'
    }))
    await renderReady({
      bots: [bot('a1', 'Research')],
      value: state({ settings: { exposures } })
    })
    expect(addButton().disabled).toBe(true)
    expect(screen.getByText(label('settings.a2a.limit'))).toBeTruthy()
  })
})

describe('A2aServerSettings save and refresh', () => {
  it('keeps edits local until save and restores the baseline on discard', async () => {
    await renderReady({
      value: configuredState({ settings: { enabled: false } })
    })
    expect(saveButton().disabled).toBe(true)
    expect(discardButton().disabled).toBe(true)
    expect(tokenInput().value).toBe('')

    fireEvent.click(screen.getByRole('switch', { name: label('settings.a2a.enabled') }))
    fireEvent.change(tokenInput(), { target: { value: 'changed' } })
    expect(api.setA2aSettings).not.toHaveBeenCalled()
    expect(saveButton().disabled).toBe(false)
    expect(discardButton().disabled).toBe(false)

    fireEvent.click(discardButton())
    expect(tokenInput().value).toBe('')
    expect(screen.getByText(label('settings.a2a.tokenPreserveHint'))).toBeTruthy()
    expect(
      screen
        .getByRole('switch', { name: label('settings.a2a.enabled') })
        .getAttribute('aria-checked')
    ).toBe('false')
    expect(saveButton().disabled).toBe(true)
    expect(api.setA2aSettings).not.toHaveBeenCalled()
  })

  it('locks editing and duplicate saves while pending, then applies returned stopped status', async () => {
    const initial = configuredState({
      settings: {
        exposures: [{ id: 'one', kind: 'agent', targetId: 'a1' }]
      }
    })
    await renderReady({ bots: [bot('a1', 'One')], value: initial })
    fireEvent.click(screen.getByRole('switch', { name: label('settings.a2a.enabled') }))

    const pending = deferred<A2aState>()
    api.setA2aSettings.mockReturnValueOnce(pending.promise)
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'one', kind: 'agent', targetId: 'a1' }]
      }
    })
    const saving = screen.getByRole('button', {
      name: label('settings.a2a.saving')
    }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    expect(saving.getAttribute('aria-busy')).toBe('true')
    expect(tokenInput().disabled).toBe(true)
    expect(
      screen.getByRole('combobox', { name: label('settings.a2a.mode') }).hasAttribute('disabled')
    ).toBe(true)
    expect(
      (screen.getByRole('switch', { name: label('settings.a2a.enabled') }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
    expect(addButton().disabled).toBe(true)
    expect(removeButton('one').disabled).toBe(true)
    expect(discardButton().disabled).toBe(true)
    expect(refreshButton().disabled).toBe(true)
    fireEvent.click(saving)
    expect(api.setA2aSettings).toHaveBeenCalledTimes(1)

    const returned = configuredState({
      settings: {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'one', kind: 'agent', targetId: 'a1' }]
      },
      status: { available: true, running: false, mode: 'loopback', exposures: [] }
    })
    await act(async () => {
      pending.resolve(returned)
    })
    const announcement = await screen.findByText(label('settings.a2a.saved'))
    expect(announcement.getAttribute('aria-live')).toBe('polite')
    expect(tokenInput().value).toBe('')
    expect(screen.getByText(label('settings.a2a.stopped'))).toBeTruthy()
    expect(screen.queryByText(label('settings.a2a.running'))).toBeNull()
    expect(saveButton().disabled).toBe(true)
  })

  it('retains the draft and shows a localized error when save rejects', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.change(tokenInput(), { target: { value: 'changed-token-123456' } })
    api.setA2aSettings.mockRejectedValueOnce(new Error('permission denied'))
    fireEvent.click(saveButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.saveError'))
    expect(alert.textContent).not.toContain('permission denied')
    expect(tokenInput().value).toBe('changed-token-123456')
    expect(saveButton().disabled).toBe(false)
    expect(screen.queryByText(label('settings.a2a.saved'))).toBeNull()
    expect(screen.getByText(label('settings.a2a.stopped'))).toBeTruthy()
  })

  it('never echoes a token-bearing save error or returned status error', async () => {
    await renderReady({ value: configuredState() })
    const nextToken = 'changed-secret-token-123456'
    fireEvent.change(tokenInput(), { target: { value: nextToken } })
    api.setA2aSettings.mockRejectedValueOnce(new Error(`save failed for ${nextToken}`))
    fireEvent.click(saveButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.saveError'))
    expect(alert.textContent).not.toContain(nextToken)
    expect(alert.textContent).not.toContain('save failed')
    expect(document.body.textContent).not.toContain(nextToken)

    api.setA2aSettings.mockResolvedValueOnce(
      configuredState({
        settings: { enabled: true },
        status: {
          available: true,
          running: false,
          error: `listen failed for ${nextToken}`
        }
      })
    )
    fireEvent.click(saveButton())
    const statusAlert = await screen.findByRole('alert')
    expect(statusAlert.textContent).toContain(label('settings.a2a.serverError'))
    expect(statusAlert.textContent).not.toContain(nextToken)
    expect(statusAlert.textContent).not.toContain('listen failed')
    expect(document.body.textContent).not.toContain(nextToken)
  })

  it('shows a returned server error without claiming the server is running', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.click(screen.getByRole('switch', { name: label('settings.a2a.enabled') }))
    api.setA2aSettings.mockResolvedValueOnce(
      configuredState({
        settings: { enabled: true },
        status: {
          available: true,
          running: false,
          error: 'listen EADDRINUSE for token token-1234567890'
        }
      })
    )
    fireEvent.click(saveButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.serverError'))
    expect(alert.textContent).not.toContain('listen EADDRINUSE')
    expect(alert.textContent).not.toContain('token-1234567890')
    expect(screen.getByText(label('settings.a2a.stopped'))).toBeTruthy()
    expect(screen.queryByText(label('settings.a2a.running'))).toBeNull()
    expect(await screen.findByText(label('settings.a2a.saved'))).toBeTruthy()
  })

  it('refreshes status without overwriting a dirty draft and shows the else-where notice', async () => {
    await renderReady({
      bots: [bot('a1', 'Research')],
      value: configuredState({
        settings: {
          exposures: [{ id: 'mine', kind: 'agent', targetId: 'a1' }]
        }
      })
    })
    fireEvent.change(tokenInput(), { target: { value: 'draft-token-123456' } })
    const returned = configuredState({
      settings: {
        exposures: [{ id: 'other', kind: 'agent', targetId: 'a1' }]
      },
      status: {
        available: true,
        running: true,
        mode: 'loopback',
        baseUrl: 'http://127.0.0.1:4321',
        port: 4321,
        exposures: []
      }
    })
    api.getA2aState.mockResolvedValueOnce(returned)
    fireEvent.click(refreshButton())

    await screen.findByText(label('settings.a2a.changedElsewhere'))
    expect(screen.getByText(label('settings.a2a.running'))).toBeTruthy()
    expect(screen.getByText('http://127.0.0.1:4321')).toBeTruthy()
    expect(tokenInput().value).toBe('draft-token-123456')
    expect(removeButton('mine')).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: label('settings.a2a.remove', { id: 'other' }) })
    ).toBeNull()

    api.getA2aState.mockResolvedValueOnce(returned)
    fireEvent.click(discardButton())
    await waitFor(() => expect(removeButton('other')).toBeTruthy())
    expect(tokenInput().value).toBe('')
    expect(
      screen.queryByRole('button', { name: label('settings.a2a.remove', { id: 'mine' }) })
    ).toBeNull()
    expect(screen.getByText(label('settings.a2a.running'))).toBeTruthy()
    expect(screen.queryByText(label('settings.a2a.changedElsewhere'))).toBeNull()
    expect(api.getA2aState).toHaveBeenCalledTimes(3)
  })

  it('keeps the warning and draft when discarding cannot refresh server truth', async () => {
    await renderReady({
      bots: [bot('a1', 'Research')],
      value: configuredState({
        settings: {
          exposures: [{ id: 'mine', kind: 'agent', targetId: 'a1' }]
        }
      })
    })
    const draftToken = 'draft-token-123456'
    fireEvent.change(tokenInput(), { target: { value: draftToken } })
    const returned = configuredState({
      settings: {
        exposures: [{ id: 'other', kind: 'agent', targetId: 'a1' }]
      }
    })
    api.getA2aState.mockResolvedValueOnce(returned)
    fireEvent.click(refreshButton())
    await screen.findByText(label('settings.a2a.changedElsewhere'))

    api.getA2aState.mockRejectedValueOnce(new Error(`discard failed for ${draftToken}`))
    fireEvent.click(discardButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.refreshError'))
    expect(alert.textContent).not.toContain(draftToken)
    expect(tokenInput().value).toBe(draftToken)
    expect(screen.getByText(label('settings.a2a.changedElsewhere'))).toBeTruthy()
    expect(discardButton().disabled).toBe(false)
  })

  it('replaces baseline and draft on a clean refresh and reports refresh failures', async () => {
    await renderReady({
      bots: [bot('a1', 'Research')],
      value: configuredState()
    })
    const returned = configuredState({
      settings: {
        enabled: true,
        mode: 'lan',
        exposures: [{ id: 'new', kind: 'agent', targetId: 'a1' }]
      },
      status: {
        available: true,
        running: true,
        mode: 'lan',
        baseUrl: 'http://192.168.1.5:5555',
        port: 5555,
        exposures: []
      }
    })
    api.getA2aState.mockResolvedValueOnce(returned)
    fireEvent.click(refreshButton())

    await waitFor(() => expect(removeButton('new')).toBeTruthy())
    expect(tokenInput().value).toBe('')
    expect(
      screen
        .getByRole('switch', { name: label('settings.a2a.enabled') })
        .getAttribute('aria-checked')
    ).toBe('true')
    expect(screen.getByText(label('settings.a2a.running'))).toBeTruthy()
    expect(screen.queryByText(label('settings.a2a.changedElsewhere'))).toBeNull()
    expect(saveButton().disabled).toBe(true)

    const draftToken = 'draft-token-123456'
    fireEvent.change(tokenInput(), { target: { value: draftToken } })
    api.getA2aState.mockRejectedValueOnce(new Error(`bridge offline for ${draftToken}`))
    fireEvent.click(refreshButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.refreshError'))
    expect(alert.textContent).not.toContain('bridge offline')
    expect(alert.textContent).not.toContain(draftToken)
    expect(document.body.textContent).not.toContain(draftToken)
    expect(tokenInput().value).toBe(draftToken)
  })

  it('sanitizes a token-bearing status error returned by refresh', async () => {
    await renderReady({ value: configuredState() })
    api.getA2aState.mockResolvedValueOnce(
      configuredState({
        status: {
          available: true,
          running: false,
          error: 'apply failed for refresh-token-123456'
        }
      })
    )
    fireEvent.click(refreshButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.serverError'))
    expect(alert.textContent).not.toContain('refresh-token-123456')
    expect(alert.textContent).not.toContain('apply failed')
    expect(document.body.textContent).not.toContain('refresh-token-123456')
  })

  it('refreshes team targets on Refresh status and blocks saving a removed target', async () => {
    await renderReady({
      teams: [team('t1', 'Delivery Team')],
      value: configuredState({
        settings: {
          exposures: [{ id: 'delivery', kind: 'team', targetId: 't1' }]
        },
        status: {
          available: true,
          running: true,
          mode: 'loopback',
          exposures: [
            {
              id: 'delivery',
              kind: 'team',
              targetId: 't1',
              name: 'Delivery Team',
              available: true
            }
          ]
        }
      })
    })
    const row = exposureRows()[0] as HTMLElement
    expect(rowTarget(row).textContent).toContain('Delivery Team')
    fireEvent.change(tokenInput(), { target: { value: 'draft-token-123456' } })

    const returned = configuredState({
      settings: {
        exposures: [{ id: 'delivery', kind: 'team', targetId: 't1' }]
      },
      status: {
        available: true,
        running: true,
        mode: 'loopback',
        exposures: [
          {
            id: 'delivery',
            kind: 'team',
            targetId: 't1',
            name: 'Delivery Team',
            available: false,
            error: 'Team deleted'
          }
        ]
      }
    })
    api.getA2aState.mockResolvedValueOnce(returned)
    api.listTeams.mockResolvedValueOnce([])
    fireEvent.click(refreshButton())

    await waitFor(() =>
      expect(rowTarget(row).textContent).toContain(
        label('settings.a2a.missingTarget', { id: 't1' })
      )
    )
    const statusList = screen.getByRole('list', { name: label('settings.a2a.status') })
    expect(within(statusList).getByText(label('settings.a2a.exposureUnavailable'))).toBeTruthy()
    expect(within(statusList).queryByText('Team deleted')).toBeNull()
    expect(tokenInput().value).toBe('draft-token-123456')
    expect(saveButton().disabled).toBe(false)

    fireEvent.click(saveButton())
    await waitFor(() => expect(document.activeElement).toBe(rowTarget(row)))
    expect(rowTarget(row).getAttribute('aria-invalid')).toBe('true')
    const errorId = rowTarget(row).getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(errorId)?.textContent).toBe(label('settings.a2a.targetRequired'))
    expect(api.setA2aSettings).not.toHaveBeenCalled()
  })

  it('keeps the draft and shows targetsError when refreshing team targets fails', async () => {
    await renderReady({
      teams: [team('t1', 'Delivery Team')],
      value: configuredState({
        settings: {
          exposures: [{ id: 'delivery', kind: 'team', targetId: 't1' }]
        }
      })
    })
    const row = exposureRows()[0] as HTMLElement
    fireEvent.change(tokenInput(), { target: { value: 'draft-token-123456' } })

    api.getA2aState.mockResolvedValueOnce(
      configuredState({
        settings: {
          exposures: [{ id: 'delivery', kind: 'team', targetId: 't1' }]
        }
      })
    )
    api.listTeams.mockRejectedValueOnce(new Error('teams offline secret-token-abc'))
    fireEvent.click(refreshButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.a2a.targetsError'))
    expect(alert.textContent).not.toContain('teams offline')
    expect(alert.textContent).not.toContain('secret-token-abc')
    expect(tokenInput().value).toBe('draft-token-123456')
    expect(rowTarget(row).textContent).toContain('Delivery Team')
    expect(saveButton().disabled).toBe(false)
    expect(screen.queryByText(label('settings.a2a.loadError'))).toBeNull()
  })

  it('blocks saving cached team targets while target refresh is stale, then unblocks on success', async () => {
    await renderReady({
      teams: [team('t1', 'Delivery Team')],
      value: configuredState({
        settings: {
          exposures: [{ id: 'delivery', kind: 'team', targetId: 't1' }]
        },
        status: {
          available: true,
          running: true,
          mode: 'loopback',
          exposures: [
            {
              id: 'delivery',
              kind: 'team',
              targetId: 't1',
              name: 'Delivery Team',
              available: true
            }
          ]
        }
      })
    })
    const row = exposureRows()[0] as HTMLElement
    fireEvent.change(tokenInput(), { target: { value: 'draft-token-123456' } })

    const unavailable = configuredState({
      settings: {
        exposures: [{ id: 'delivery', kind: 'team', targetId: 't1' }]
      },
      status: {
        available: true,
        running: true,
        mode: 'loopback',
        exposures: [
          {
            id: 'delivery',
            kind: 'team',
            targetId: 't1',
            name: 'Delivery Team',
            available: false,
            error: 'Team deleted'
          }
        ]
      }
    })
    api.getA2aState.mockResolvedValueOnce(unavailable)
    api.listTeams.mockRejectedValueOnce(new Error('teams offline secret-token-abc'))
    fireEvent.click(refreshButton())

    await screen.findByText(label('settings.a2a.targetsError'))
    expect(screen.queryByText('teams offline')).toBeNull()
    expect(tokenInput().value).toBe('draft-token-123456')
    expect(rowTarget(row).textContent).toContain('Delivery Team')

    fireEvent.click(saveButton())
    await waitFor(() => expect(document.activeElement).toBe(rowTarget(row)))
    expect(rowTarget(row).getAttribute('aria-invalid')).toBe('true')
    const errorId = rowTarget(row).getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(errorId)?.textContent).toBe(
      label('settings.a2a.refreshTargetsBlocked')
    )
    expect(api.setA2aSettings).not.toHaveBeenCalled()
    expect(tokenInput().value).toBe('draft-token-123456')
    expect(rowTarget(row).textContent).toContain('Delivery Team')

    api.getA2aState.mockResolvedValueOnce(unavailable)
    api.listTeams.mockResolvedValueOnce([team('t1', 'Delivery Team')])
    fireEvent.click(refreshButton())
    await waitFor(() => expect(screen.queryByText(label('settings.a2a.targetsError'))).toBeNull())
    expect(rowTarget(row).getAttribute('aria-invalid')).toBeNull()
    expect(rowTarget(row).textContent).toContain('Delivery Team')

    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: {
        enabled: false,
        mode: 'loopback',
        exposures: [{ id: 'delivery', kind: 'team', targetId: 't1' }]
      },
      token: 'draft-token-123456'
    })
  })

  it('does not block a draft without team exposures when target refresh fails', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.change(tokenInput(), { target: { value: 'draft-token-123456' } })

    api.getA2aState.mockResolvedValueOnce(configuredState())
    api.listTeams.mockRejectedValueOnce(new Error('teams offline'))
    fireEvent.click(refreshButton())
    await screen.findByText(label('settings.a2a.targetsError'))

    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: {
        enabled: false,
        mode: 'loopback',
        exposures: []
      },
      token: 'draft-token-123456'
    })
  })
})

describe('A2aServerSettings token and status', () => {
  it('masks the write-only token, toggles Show/Hide with stable focus, and copies via main', async () => {
    const writeText = vi.fn(async () => undefined)
    installClipboard(writeText)
    await renderReady({ value: configuredState() })

    expect(tokenInput().type).toBe('password')
    expect(tokenInput().value).toBe('')
    expect(screen.getByText(label('settings.a2a.tokenConfigured'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.tokenPreserveHint'))).toBeTruthy()

    const toggle = screen.getByRole('button', { name: label('settings.a2a.showToken') })
    toggle.focus()
    fireEvent.click(toggle)
    expect(tokenInput().type).toBe('text')
    const hide = screen.getByRole('button', { name: label('settings.a2a.hideToken') })
    expect(hide).toBe(toggle)
    expect(document.activeElement).toBe(hide)
    fireEvent.click(hide)
    expect(tokenInput().type).toBe('password')
    expect(screen.getByRole('button', { name: label('settings.a2a.showToken') })).toBe(toggle)

    expect(copyTokenButton().disabled).toBe(false)
    fireEvent.click(copyTokenButton())
    await waitFor(() => expect(api.copyA2aToken).toHaveBeenCalledTimes(1))
    expect(writeText).not.toHaveBeenCalled()
    const copied = await screen.findByText(label('settings.a2a.copied'))
    expect(copied.getAttribute('aria-live')).toBe('polite')

    api.copyA2aToken.mockRejectedValueOnce(new Error('denied secret-token-123'))
    fireEvent.click(copyTokenButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(label('settings.a2a.copyError'))
    expect(alert.textContent).not.toContain('secret-token-123')
  })

  it('leaves the stored token untouched when the field stays blank', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.click(screen.getByRole('switch', { name: label('settings.a2a.enabled') }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: { enabled: true, mode: 'loopback', exposures: [] }
    })
    const input = api.setA2aSettings.mock.calls[0]?.[0] as Record<string, unknown>
    expect(Object.hasOwn(input, 'token')).toBe(false)
    expect(Object.hasOwn(input, 'clearToken')).toBe(false)
    expect(Object.hasOwn(input.settings as Record<string, unknown>, 'token')).toBe(false)
  })

  it('replaces the stored token on save and sends token outside settings', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.change(tokenInput(), { target: { value: '  replacement-token-123456  ' } })
    expect(copyTokenButton().disabled).toBe(true)
    expect(screen.getByText(label('settings.a2a.tokenReplaceHint'))).toBeTruthy()
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: { enabled: false, mode: 'loopback', exposures: [] },
      token: 'replacement-token-123456'
    })
    const input = api.setA2aSettings.mock.calls[0]?.[0] as {
      settings: Record<string, unknown>
    }
    expect(Object.hasOwn(input.settings, 'token')).toBe(false)
  })

  it('clears the stored token with an explicit control and resets the flag on discard', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.click(clearTokenButton())
    expect(screen.getByText(label('settings.a2a.tokenClearHint'))).toBeTruthy()
    expect(clearTokenButton().disabled).toBe(true)
    expect(saveButton().disabled).toBe(false)
    expect(discardButton().disabled).toBe(false)

    fireEvent.click(discardButton())
    expect(screen.getByText(label('settings.a2a.tokenPreserveHint'))).toBeTruthy()
    expect(screen.queryByText(label('settings.a2a.tokenClearHint'))).toBeNull()
    expect(saveButton().disabled).toBe(true)

    fireEvent.click(clearTokenButton())
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: { enabled: false, mode: 'loopback', exposures: [] },
      clearToken: true
    })
    const input = api.setA2aSettings.mock.calls[0]?.[0] as Record<string, unknown>
    expect(Object.hasOwn(input, 'token')).toBe(false)
  })

  it('resets pending clear when a replacement token is typed or generated', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.click(clearTokenButton())
    expect(screen.getByText(label('settings.a2a.tokenClearHint'))).toBeTruthy()
    fireEvent.change(tokenInput(), { target: { value: 'typed-replacement-123456' } })
    expect(screen.queryByText(label('settings.a2a.tokenClearHint'))).toBeNull()
    expect(screen.getByText(label('settings.a2a.tokenReplaceHint'))).toBeTruthy()

    fireEvent.click(clearTokenButton())
    expect(screen.getByText(label('settings.a2a.tokenClearHint'))).toBeTruthy()
    expect(tokenInput().value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: label('settings.a2a.generateToken') }))
    expect(screen.queryByText(label('settings.a2a.tokenClearHint'))).toBeNull()
    expect(screen.getByText(label('settings.a2a.tokenReplaceHint'))).toBeTruthy()
    const generated = tokenInput().value
    expect(generated).toMatch(/^[A-Za-z0-9_-]{16,256}$/)
    expect(copyTokenButton().disabled).toBe(true)

    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: { enabled: false, mode: 'loopback', exposures: [] },
      token: generated
    })
  })

  it('shows keychain and session-only notices when secure storage is unavailable', async () => {
    await renderReady({ value: state({ secureStorageAvailable: false }) })
    expect(screen.getByText(label('settings.a2a.tokenMemoryFallback'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.tokenNotConfigured'))).toBeTruthy()
    expect(screen.queryByText(label('settings.a2a.tokenSessionOnly'))).toBeNull()
    expect(screen.queryByRole('button', { name: label('settings.a2a.clearToken') })).toBeNull()

    cleanup()
    await renderReady({
      value: state({
        tokenConfigured: true,
        tokenPersisted: false,
        secureStorageAvailable: false
      })
    })
    expect(screen.getByText(label('settings.a2a.tokenConfigured'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.tokenMemoryFallback'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.tokenSessionOnly'))).toBeTruthy()
    expect(tokenInput().value).toBe('')
  })

  it('updates token metadata on a dirty refresh without discarding the draft', async () => {
    await renderReady({ value: configuredState() })
    fireEvent.change(tokenInput(), { target: { value: 'draft-token-123456' } })
    api.getA2aState.mockResolvedValueOnce(
      state({ tokenConfigured: false, tokenPersisted: false, secureStorageAvailable: false })
    )
    fireEvent.click(refreshButton())

    await screen.findByText(label('settings.a2a.changedElsewhere'))
    expect(tokenInput().value).toBe('draft-token-123456')
    expect(screen.getByText(label('settings.a2a.tokenNotConfigured'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.tokenMemoryFallback'))).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.stopped'))).toBeTruthy()
  })

  it('shows per-exposure URLs and availability from status without fabricating URLs', async () => {
    const writeText = vi.fn(async () => undefined)
    installClipboard(writeText)
    const initial = state({
      settings: {
        exposures: [
          { id: 'research', kind: 'agent', targetId: 'a1' },
          { id: 'ghost', kind: 'agent', targetId: 'a2' },
          { id: 'stopped', kind: 'agent', targetId: 'a1' }
        ]
      },
      status: {
        available: true,
        running: true,
        mode: 'loopback',
        baseUrl: 'http://127.0.0.1:5000',
        port: 5000,
        exposures: [
          {
            id: 'research',
            kind: 'agent',
            targetId: 'a1',
            name: 'Research',
            available: true,
            cardUrl: 'http://127.0.0.1:5000/exposures/research/card',
            jsonRpcUrl: 'http://127.0.0.1:5000/exposures/research'
          },
          {
            id: 'ghost',
            kind: 'agent',
            targetId: 'a2',
            name: 'Missing',
            available: false,
            error: 'Target not found'
          },
          {
            id: 'stopped',
            kind: 'agent',
            targetId: 'a1',
            name: 'Stopped',
            available: true
          }
        ]
      }
    })
    await renderReady({ bots: [bot('a1', 'Research'), bot('a2', 'Other')], value: initial })

    expect(screen.getByText(label('settings.a2a.baseUrl'))).toBeTruthy()
    expect(screen.getByText('http://127.0.0.1:5000')).toBeTruthy()
    expect(screen.getByText(label('settings.a2a.port'))).toBeTruthy()
    expect(screen.getByText('5000')).toBeTruthy()

    const statusList = screen.getByRole('list', { name: label('settings.a2a.status') })
    expect(within(statusList).getByText('Research')).toBeTruthy()
    expect(
      within(statusList).getByText('http://127.0.0.1:5000/exposures/research/card')
    ).toBeTruthy()
    expect(within(statusList).getByText('http://127.0.0.1:5000/exposures/research')).toBeTruthy()
    expect(within(statusList).getAllByText(label('settings.a2a.exposureUnavailable'))).toHaveLength(
      1
    )
    expect(within(statusList).queryByText('Target not found')).toBeNull()
    expect(
      within(statusList).queryByRole('button', {
        name: label('settings.a2a.copyCard', { id: 'ghost' })
      })
    ).toBeNull()
    expect(
      within(statusList).queryByRole('button', {
        name: label('settings.a2a.copyRpc', { id: 'stopped' })
      })
    ).toBeNull()

    const cardCopy = within(statusList).getByRole('button', {
      name: label('settings.a2a.copyCard', { id: 'research' })
    })
    const rpcCopy = within(statusList).getByRole('button', {
      name: label('settings.a2a.copyRpc', { id: 'research' })
    })
    fireEvent.click(cardCopy)
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('http://127.0.0.1:5000/exposures/research/card')
    )
    fireEvent.click(rpcCopy)
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('http://127.0.0.1:5000/exposures/research')
    )
    expect(api.copyA2aToken).not.toHaveBeenCalled()
  })
})

describe('A2aServerSettings validation accessibility', () => {
  it('marks invalid fields, links errors with describedby and alerts, and focuses the first invalid field', async () => {
    await renderReady({
      bots: [bot('a1', 'Research')],
      value: configuredState({
        settings: {
          mode: 'lan',
          exposures: [{ id: 'Bad ID', kind: 'agent', targetId: 'a1' }]
        }
      })
    })
    fireEvent.change(tokenInput(), { target: { value: 'tiny' } })
    expect(saveButton().disabled).toBe(false)
    fireEvent.click(saveButton())

    const token = tokenInput()
    expect(token.getAttribute('aria-invalid')).toBe('true')
    const describedIds = (token.getAttribute('aria-describedby') ?? '').split(/\s+/)
    const tokenError = describedIds
      .map((id) => document.getElementById(id))
      .find((element) => element?.textContent === label('settings.a2a.tokenInvalid'))
    expect(tokenError).toBeTruthy()
    expect(tokenError?.getAttribute('role')).toBe('alert')
    await waitFor(() => expect(document.activeElement).toBe(token))

    const idInput = screen.getByLabelText(label('settings.a2a.id')) as HTMLInputElement
    expect(idInput.getAttribute('aria-invalid')).toBe('true')
    const idError = document.getElementById(idInput.getAttribute('aria-describedby') ?? '')
    expect(idError?.textContent).toBe(label('settings.a2a.idInvalid'))
    expect(idError?.getAttribute('role')).toBe('alert')
    expect(api.setA2aSettings).not.toHaveBeenCalled()

    fireEvent.change(token, { target: { value: 'token-long-enough-123' } })
    expect(token.getAttribute('aria-invalid')).toBeNull()
    fireEvent.click(saveButton())
    await waitFor(() => expect(document.activeElement).toBe(idInput))
  })

  it('shows the max-length token error for 257 characters and accepts 256', async () => {
    await renderReady({ value: state() })
    fireEvent.change(tokenInput(), { target: { value: 't'.repeat(257) } })
    fireEvent.click(saveButton())

    const token = tokenInput()
    expect(token.getAttribute('aria-invalid')).toBe('true')
    const texts = (token.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent)
    expect(texts).toContain(label('settings.a2a.tokenTooLong'))
    expect(texts).not.toContain(label('settings.a2a.tokenInvalid'))
    expect(api.setA2aSettings).not.toHaveBeenCalled()

    fireEvent.change(token, { target: { value: 't'.repeat(256) } })
    expect(token.getAttribute('aria-invalid')).toBeNull()
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: { enabled: false, mode: 'loopback', exposures: [] },
      token: 't'.repeat(256)
    })
  })

  it('allows LAN to preserve a stored token and rejects clearing it', async () => {
    await renderReady({
      value: configuredState({
        settings: { mode: 'lan' },
        status: { available: true, running: false, mode: 'lan' }
      })
    })
    expect(tokenInput().value).toBe('')
    expect(screen.getByText(label('settings.a2a.tokenPreserveHint'))).toBeTruthy()

    const returned = configuredState({
      settings: { enabled: true, mode: 'lan' },
      status: { available: true, running: false, mode: 'lan' }
    })
    api.setA2aSettings.mockResolvedValueOnce(returned)
    fireEvent.click(screen.getByRole('switch', { name: label('settings.a2a.enabled') }))
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setA2aSettings).toHaveBeenCalledTimes(1))
    expect(api.setA2aSettings).toHaveBeenCalledWith({
      settings: { enabled: true, mode: 'lan', exposures: [] }
    })

    fireEvent.click(clearTokenButton())
    fireEvent.click(saveButton())
    await waitFor(() => expect(document.activeElement).toBe(tokenInput()))
    expect(tokenInput().getAttribute('aria-invalid')).toBe('true')
    const describedIds = (tokenInput().getAttribute('aria-describedby') ?? '').split(/\s+/)
    const tokenError = describedIds
      .map((id) => document.getElementById(id))
      .find((element) => element?.textContent === label('settings.a2a.tokenInvalid'))
    expect(tokenError).toBeTruthy()
    expect(api.setA2aSettings).toHaveBeenCalledTimes(1)
  })
})
