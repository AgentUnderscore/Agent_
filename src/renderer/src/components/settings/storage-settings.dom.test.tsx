// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label, type LabelKey } from '../../../../shared/labels'
import type {
  StorageExistingChoice,
  StorageInfo,
  StorageMoveKind,
  StoragePendingMoveInfo,
  StorageRootSource,
  StorageTargetInspection
} from '../../../../shared/storage-settings'
import { useAppStore } from '@/stores/app-store'
import { SettingsNav } from './settings-nav'
import { SettingsPane } from './settings-pane'
import { StorageSettings } from './storage-settings'

const initialAppState = useAppStore.getState()
const CURRENT = 'C:\\Users\\mike\\AppData\\Roaming\\Agent_'
const TARGET = 'D:\\AgentData'
const EXISTING = 'D:\\Existing'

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

function storageInfo(patch: Partial<StorageInfo> = {}): StorageInfo {
  return { current: CURRENT, defaultRoot: CURRENT, source: 'default', pendingMove: null, ...patch }
}

function pendingMove(patch: Partial<StoragePendingMoveInfo> = {}): StoragePendingMoveInfo {
  return { from: CURRENT, to: TARGET, kind: 'move', archiveTarget: false, requestedAt: 1, ...patch }
}

function inspection(patch: Partial<StorageTargetInspection> = {}): StorageTargetInspection {
  return { target: TARGET, exists: true, hasAppData: false, entries: [], ...patch }
}

function kindFor(choice?: StorageExistingChoice): StorageMoveKind {
  if (choice === 'use') return 'adopt'
  if (choice === 'start-fresh') return 'fresh'
  return 'move'
}

interface StorageApiMock {
  storageInfo: ReturnType<typeof vi.fn>
  inspectStorageTarget: ReturnType<typeof vi.fn>
  requestStorageMove: ReturnType<typeof vi.fn>
  cancelStorageMove: ReturnType<typeof vi.fn>
  restartApp: ReturnType<typeof vi.fn>
  chooseWorkspaceFolder: ReturnType<typeof vi.fn>
}

function installApi(): StorageApiMock {
  const api = {
    storageInfo: vi.fn(async () => storageInfo()),
    inspectStorageTarget: vi.fn(async ({ target }: { target: string }) => inspection({ target })),
    requestStorageMove: vi.fn(
      async (input: { target: string; existingChoice?: StorageExistingChoice }) => {
        const archiveTarget =
          input.existingChoice === 'start-fresh' || input.existingChoice === 'move'
        return storageInfo({
          pendingMove: pendingMove({
            to: input.target,
            kind: kindFor(input.existingChoice),
            archiveTarget
          })
        })
      }
    ),
    cancelStorageMove: vi.fn(async () => storageInfo()),
    restartApp: vi.fn(async () => undefined),
    chooseWorkspaceFolder: vi.fn(async () => null as string | null)
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

let api: ReturnType<typeof installApi>

beforeEach(() => {
  useAppStore.setState(initialAppState, true)
  api = installApi()
})

afterEach(() => {
  cleanup()
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function button(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement
}

function chooseButton(): HTMLButtonElement {
  return button(label('settings.storage.chooseFolder'))
}

function useDefaultButton(): HTMLButtonElement {
  return button(label('settings.storage.useDefault'))
}

function continueButton(): HTMLButtonElement {
  return button(label('settings.storage.continue'))
}

function cancelMoveButton(): HTMLButtonElement {
  return button(label('settings.storage.cancelMove'))
}

function restartButton(): HTMLButtonElement {
  return button(label('settings.storage.restart'))
}

function retryButton(): HTMLButtonElement {
  return button(label('settings.storage.retry'))
}

function radio(name: string): HTMLInputElement {
  return screen.getByRole('radio', { name }) as HTMLInputElement
}

function pendingHeading(): HTMLElement {
  return screen.getByRole('heading', { name: label('settings.storage.pendingTitle') })
}

function liveText(): string {
  return document.querySelector('[aria-live="polite"]')?.textContent ?? ''
}

async function renderLoaded(info: StorageInfo = storageInfo()): Promise<void> {
  api.storageInfo.mockResolvedValueOnce(info)
  render(<StorageSettings />)
  await screen.findByText(label('settings.storage.current'))
}

async function renderChoice(info: StorageInfo = storageInfo(), target = EXISTING): Promise<void> {
  api.storageInfo.mockResolvedValueOnce(info)
  api.chooseWorkspaceFolder.mockResolvedValueOnce(target)
  api.inspectStorageTarget.mockResolvedValueOnce(
    inspection({ target, hasAppData: true, entries: ['settings.json'] })
  )
  render(<StorageSettings />)
  fireEvent.click(
    await screen.findByRole('button', { name: label('settings.storage.chooseFolder') })
  )
  await screen.findByRole('radiogroup', { name: label('settings.storage.choiceTitle') })
}

describe('Storage settings navigation and reading', () => {
  it('places Storage after General and renders its page from the pane', async () => {
    const select = vi.fn()
    render(<SettingsNav tab="storage" onSelect={select} />)
    const buttons = screen.getAllByRole('button')
    const index = buttons.findIndex((item) => item.textContent === label('settings.tabs.storage'))
    expect(buttons[index - 1]?.textContent).toBe(label('settings.tabs.general'))
    expect(buttons[index + 1]?.textContent).toBe(label('settings.tabs.updates'))
    expect(buttons[index]?.getAttribute('aria-current')).toBe('page')
    fireEvent.click(buttons[index]!)
    expect(select).toHaveBeenCalledWith('storage')
    cleanup()
    useAppStore.setState({ settingsSection: 'storage' })
    render(<SettingsPane />)
    expect(
      await screen.findByRole('region', { name: label('settings.storage.title') })
    ).toBeTruthy()
    await screen.findByText(label('settings.storage.current'))
  })

  it('shows loading status with no actions until storage info resolves', async () => {
    const load = deferred<StorageInfo>()
    api.storageInfo.mockReturnValueOnce(load.promise)
    render(<StorageSettings />)
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.loading'))
    expect(
      screen.queryByRole('button', { name: label('settings.storage.chooseFolder') })
    ).toBeNull()
    await act(async () => {
      load.resolve(storageInfo({ current: 'F:\\Loaded' }))
    })
    expect(await screen.findByText('F:\\Loaded')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows a load error with Retry and falls back when the message is empty', async () => {
    api.storageInfo.mockRejectedValueOnce(new Error(''))
    render(<StorageSettings />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(label('settings.storage.errorFallback'))
    api.storageInfo.mockResolvedValueOnce(storageInfo({ current: 'F:\\Retried' }))
    fireEvent.click(retryButton())
    expect(await screen.findByText('F:\\Retried')).toBeTruthy()
    expect(api.storageInfo).toHaveBeenCalledTimes(2)
  })

  it.each<[StorageRootSource, LabelKey]>([
    ['default', 'settings.storage.sourceDefault'],
    ['bootstrap', 'settings.storage.sourceBootstrap'],
    ['env', 'settings.storage.sourceEnv']
  ])('shows the %s source label and its available actions', async (source, key) => {
    const incoming = storageInfo({
      source,
      current: source === 'env' ? 'E:\\EnvRoot' : CURRENT
    })
    await renderLoaded(incoming)
    expect(screen.getByText(label(key))).toBeTruthy()
    expect(screen.getByText(incoming.current).className).toContain('break-all')
    if (source === 'env') {
      expect(screen.getByText(label('settings.storage.envNotice'))).toBeTruthy()
      expect(
        screen.queryByRole('button', { name: label('settings.storage.chooseFolder') })
      ).toBeNull()
    } else {
      expect(chooseButton()).toBeTruthy()
      expect(screen.queryByText(label('settings.storage.envNotice'))).toBeNull()
    }
  })

  it('renders long paths as selectable wrapping text without truncation', async () => {
    const longPath = `C:\\${'segment\\'.repeat(24)}tail`
    await renderLoaded(storageInfo({ current: longPath }))
    const path = screen.getByText(longPath)
    expect(path.className).toContain('min-w-0')
    expect(path.className).toContain('break-all')
    expect(path.className).toContain('select-text')
    expect(path.className).not.toContain('truncate')
  })
})

describe('Storage settings folder flow', () => {
  it('disables actions while the picker is open, cancels idle and shows picker errors', async () => {
    await renderLoaded(
      storageInfo({ source: 'bootstrap', current: CURRENT, defaultRoot: 'F:\\Default' })
    )
    const pick = deferred<string | null>()
    api.chooseWorkspaceFolder.mockReturnValueOnce(pick.promise)
    fireEvent.click(chooseButton())
    await waitFor(() => expect(api.chooseWorkspaceFolder).toHaveBeenCalledTimes(1))
    expect(chooseButton().disabled).toBe(true)
    expect(useDefaultButton().disabled).toBe(true)
    await act(async () => {
      pick.resolve(null)
    })
    await waitFor(() => expect(chooseButton().disabled).toBe(false))
    expect(api.inspectStorageTarget).not.toHaveBeenCalled()
    expect(api.requestStorageMove).not.toHaveBeenCalled()
    api.chooseWorkspaceFolder.mockRejectedValueOnce(new Error('picker denied'))
    fireEvent.click(chooseButton())
    expect((await screen.findByRole('alert')).textContent).toContain('picker denied')
    expect(chooseButton().disabled).toBe(false)
  })

  it('inspects, then directly requests the returned target when there is no app data', async () => {
    await renderLoaded()
    const inspectPending = deferred<StorageTargetInspection>()
    const requestPending = deferred<StorageInfo>()
    api.chooseWorkspaceFolder.mockResolvedValueOnce('D:\\picked')
    api.inspectStorageTarget.mockReturnValueOnce(inspectPending.promise)
    fireEvent.click(chooseButton())
    await waitFor(() =>
      expect(api.inspectStorageTarget).toHaveBeenCalledWith({ target: 'D:\\picked' })
    )
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.inspecting'))
    expect(chooseButton().disabled).toBe(true)
    api.requestStorageMove.mockReturnValueOnce(requestPending.promise)
    await act(async () => {
      inspectPending.resolve(
        inspection({ target: 'D:\\canonical', hasAppData: false, entries: ['notes.txt'] })
      )
    })
    await waitFor(() =>
      expect(api.requestStorageMove).toHaveBeenCalledWith({ target: 'D:\\canonical' })
    )
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.requesting'))
    expect(chooseButton().disabled).toBe(true)
    fireEvent.click(chooseButton())
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    await act(async () => {
      requestPending.resolve(
        storageInfo({ pendingMove: pendingMove({ to: 'D:\\canonical', kind: 'move' }) })
      )
    })
    expect(
      await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
    ).toBeTruthy()
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      label('settings.storage.pendingTitle')
    )
    expect(liveText()).toBe(label('settings.storage.pendingTitle'))
  })

  it('shows inspect errors and retries the same target', async () => {
    await renderLoaded()
    api.chooseWorkspaceFolder.mockResolvedValueOnce('D:\\locked')
    api.inspectStorageTarget.mockRejectedValueOnce(new Error('folder denied'))
    fireEvent.click(chooseButton())
    expect((await screen.findByRole('alert')).textContent).toContain('folder denied')
    api.inspectStorageTarget.mockResolvedValueOnce(inspection({ target: 'D:\\locked' }))
    fireEvent.click(retryButton())
    await waitFor(() => expect(api.inspectStorageTarget).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(api.requestStorageMove).toHaveBeenCalledWith({ target: 'D:\\locked' })
    )
  })

  it('offers Use default only for a changed bootstrap location and cancels back to it', async () => {
    api.storageInfo.mockResolvedValueOnce(
      storageInfo({ source: 'bootstrap', current: CURRENT, defaultRoot: 'F:\\Default' })
    )
    api.inspectStorageTarget.mockResolvedValueOnce(
      inspection({ target: 'F:\\Default', hasAppData: true })
    )
    render(<StorageSettings />)
    await screen.findByText(label('settings.storage.current'))
    fireEvent.click(useDefaultButton())
    await screen.findByRole('radiogroup', { name: label('settings.storage.choiceTitle') })
    expect(api.inspectStorageTarget).toHaveBeenCalledWith({ target: 'F:\\Default' })
    fireEvent.click(button(label('settings.storage.cancelChoice')))
    await waitFor(() => expect(document.activeElement).toBe(useDefaultButton()))
    expect(api.requestStorageMove).not.toHaveBeenCalled()
  })

  it('requests the default folder directly when Use default finds no app data', async () => {
    api.storageInfo.mockResolvedValueOnce(
      storageInfo({ source: 'bootstrap', current: CURRENT, defaultRoot: 'F:\\Default' })
    )
    api.inspectStorageTarget.mockResolvedValueOnce(
      inspection({ target: 'F:\\Default', exists: false, hasAppData: false })
    )
    api.requestStorageMove.mockResolvedValueOnce(
      storageInfo({
        current: CURRENT,
        defaultRoot: 'F:\\Default',
        source: 'bootstrap',
        pendingMove: pendingMove({
          from: CURRENT,
          to: 'F:\\Default',
          kind: 'move',
          archiveTarget: false
        })
      })
    )
    render(<StorageSettings />)
    await screen.findByText(label('settings.storage.current'))
    fireEvent.click(useDefaultButton())
    await waitFor(() =>
      expect(api.inspectStorageTarget).toHaveBeenCalledWith({ target: 'F:\\Default' })
    )
    await waitFor(() =>
      expect(api.requestStorageMove).toHaveBeenCalledWith({ target: 'F:\\Default' })
    )
    expect(
      await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
    ).toBeTruthy()
    expect(screen.getByText('F:\\Default')).toBeTruthy()
  })

  it('hides Use default when a bootstrap location equals the default root', async () => {
    await renderLoaded(storageInfo({ source: 'bootstrap', current: CURRENT, defaultRoot: CURRENT }))
    expect(screen.queryByRole('button', { name: label('settings.storage.useDefault') })).toBeNull()
  })
})

describe('Storage settings existing data choice', () => {
  it('shows an inline choice without preselection, focuses it and submits the selected option once', async () => {
    await renderChoice()
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      label('settings.storage.choiceTitle')
    )
    const group = screen.getByRole('radiogroup', { name: label('settings.storage.choiceTitle') })
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[]
    expect(radios).toHaveLength(3)
    for (const item of radios) expect(item.checked).toBe(false)
    expect(within(group).getByText(label('settings.storage.choiceUseDetail'))).toBeTruthy()
    expect(within(group).getByText(label('settings.storage.choiceFreshDetail'))).toBeTruthy()
    expect(within(group).getByText(label('settings.storage.choiceMoveDetail'))).toBeTruthy()
    const go = continueButton()
    expect(go.disabled).toBe(true)
    expect(api.requestStorageMove).not.toHaveBeenCalled()
    fireEvent.click(radio(label('settings.storage.choiceMove')))
    expect(radio(label('settings.storage.choiceMove')).checked).toBe(true)
    expect(go.disabled).toBe(false)
    const requestPending = deferred<StorageInfo>()
    api.requestStorageMove.mockReturnValueOnce(requestPending.promise)
    fireEvent.click(go)
    await waitFor(() =>
      expect(api.requestStorageMove).toHaveBeenCalledWith({
        target: EXISTING,
        existingChoice: 'move'
      })
    )
    expect(continueButton().disabled).toBe(true)
    expect(radio(label('settings.storage.choiceMove')).disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.requesting'))
    fireEvent.click(continueButton())
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    await act(async () => {
      requestPending.resolve(
        storageInfo({
          pendingMove: pendingMove({
            from: 'C:\\Old',
            to: EXISTING,
            kind: 'move',
            archiveTarget: true
          })
        })
      )
    })
    expect(
      await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
    ).toBeTruthy()
    expect(screen.getByText(label('settings.storage.pendingMove'))).toBeTruthy()
    expect(screen.getByText(label('settings.storage.pendingArchive'))).toBeTruthy()
  })

  it('cancels the choice without writing and returns focus to the initiating action', async () => {
    await renderChoice()
    fireEvent.click(button(label('settings.storage.cancelChoice')))
    await waitFor(() => expect(document.activeElement).toBe(chooseButton()))
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(api.requestStorageMove).not.toHaveBeenCalled()
  })

  it.each<[StorageExistingChoice, LabelKey, StorageMoveKind, LabelKey, LabelKey]>([
    [
      'use',
      'settings.storage.choiceUse',
      'adopt',
      'settings.storage.pendingAdopt',
      'settings.storage.pendingNoArchive'
    ],
    [
      'start-fresh',
      'settings.storage.choiceFresh',
      'fresh',
      'settings.storage.pendingFresh',
      'settings.storage.pendingArchive'
    ],
    [
      'move',
      'settings.storage.choiceMove',
      'move',
      'settings.storage.pendingMove',
      'settings.storage.pendingArchive'
    ]
  ])(
    'submits %s with its pending copy',
    async (choice, choiceKey, kind, outcomeKey, archiveKey) => {
      await renderChoice()
      fireEvent.click(radio(label(choiceKey)))
      const archiveTarget = kind !== 'adopt'
      api.requestStorageMove.mockResolvedValueOnce(
        storageInfo({
          pendingMove: pendingMove({
            from: 'C:\\Old',
            to: EXISTING,
            kind,
            archiveTarget
          })
        })
      )
      fireEvent.click(continueButton())
      await waitFor(() =>
        expect(api.requestStorageMove).toHaveBeenCalledWith({
          target: EXISTING,
          existingChoice: choice
        })
      )
      expect(
        await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
      ).toBeTruthy()
      expect(screen.getByText(label(outcomeKey))).toBeTruthy()
      expect(screen.getByText(label(archiveKey))).toBeTruthy()
    }
  )

  it('selects a radio choice with the keyboard and enables Continue', async () => {
    const user = userEvent.setup()
    await renderChoice()
    const first = radio(label('settings.storage.choiceUse'))
    first.focus()
    await user.keyboard('{ArrowDown}')
    expect(radio(label('settings.storage.choiceFresh')).checked).toBe(true)
    expect(continueButton().disabled).toBe(false)
  })

  it('keeps the choice on a rejected request and requires confirmation after checking again', async () => {
    await renderChoice()
    fireEvent.click(radio(label('settings.storage.choiceMove')))
    api.requestStorageMove.mockRejectedValueOnce(new Error('target changed'))
    api.storageInfo.mockResolvedValueOnce(storageInfo())
    fireEvent.click(continueButton())
    expect((await screen.findByRole('alert')).textContent).toContain('target changed')
    expect(radio(label('settings.storage.choiceMove')).checked).toBe(true)
    const checkAgain = button(label('settings.storage.checkAgain'))
    expect(checkAgain.disabled).toBe(false)
    expect(api.storageInfo).toHaveBeenCalledTimes(2)
    api.inspectStorageTarget.mockResolvedValueOnce(
      inspection({ target: EXISTING, hasAppData: true, entries: ['settings.json'] })
    )
    fireEvent.click(checkAgain)
    await waitFor(() => expect(api.inspectStorageTarget).toHaveBeenCalledTimes(2))
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    const confirm = await screen.findByRole('button', { name: label('settings.storage.continue') })
    expect((confirm as HTMLButtonElement).disabled).toBe(false)
    expect(radio(label('settings.storage.choiceMove')).checked).toBe(true)
    api.requestStorageMove.mockResolvedValueOnce(
      storageInfo({ pendingMove: pendingMove({ to: EXISTING, kind: 'move', archiveTarget: true }) })
    )
    fireEvent.click(confirm)
    await waitFor(() => expect(api.requestStorageMove).toHaveBeenCalledTimes(2))
    expect(api.requestStorageMove).toHaveBeenLastCalledWith({
      target: EXISTING,
      existingChoice: 'move'
    })
    expect(
      await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
    ).toBeTruthy()
  })

  it('returns to idle instead of reusing a choice when fresh inspection finds no app data', async () => {
    await renderChoice()
    fireEvent.click(radio(label('settings.storage.choiceMove')))
    api.requestStorageMove.mockRejectedValueOnce(new Error('target changed'))
    api.storageInfo.mockResolvedValueOnce(storageInfo())
    fireEvent.click(continueButton())
    await screen.findByRole('alert')
    api.inspectStorageTarget.mockResolvedValueOnce(
      inspection({ target: EXISTING, hasAppData: false })
    )
    fireEvent.click(button(label('settings.storage.checkAgain')))
    await waitFor(() => expect(api.inspectStorageTarget).toHaveBeenCalledTimes(2))
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(
      screen.getByRole('button', { name: label('settings.storage.chooseFolder') })
    ).toBeTruthy()
    expect((await screen.findByRole('alert')).textContent).toContain('target changed')
  })

  it('shows a changed folder path, clears the selection and waits for a new choice', async () => {
    const changed = 'E:\\MovedFolder'
    await renderChoice()
    fireEvent.click(radio(label('settings.storage.choiceMove')))
    api.requestStorageMove.mockRejectedValueOnce(new Error('target changed'))
    api.storageInfo.mockResolvedValueOnce(storageInfo())
    fireEvent.click(continueButton())
    await screen.findByRole('alert')
    api.inspectStorageTarget.mockResolvedValueOnce(
      inspection({ target: changed, hasAppData: true, entries: ['settings.json'] })
    )
    fireEvent.click(button(label('settings.storage.checkAgain')))
    expect(await screen.findByText(changed)).toBeTruthy()
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    const radios = screen.getAllByRole('radio') as HTMLInputElement[]
    for (const item of radios) expect(item.checked).toBe(false)
    expect(continueButton().disabled).toBe(true)
    fireEvent.click(radio(label('settings.storage.choiceFresh')))
    api.requestStorageMove.mockResolvedValueOnce(
      storageInfo({
        pendingMove: pendingMove({ to: changed, kind: 'fresh', archiveTarget: true })
      })
    )
    fireEvent.click(continueButton())
    await waitFor(() =>
      expect(api.requestStorageMove).toHaveBeenLastCalledWith({
        target: changed,
        existingChoice: 'start-fresh'
      })
    )
  })

  it('returns to idle with an error when a changed folder has no app data', async () => {
    const changed = 'E:\\NowEmpty'
    await renderChoice()
    fireEvent.click(radio(label('settings.storage.choiceMove')))
    api.requestStorageMove.mockRejectedValueOnce(new Error('target changed'))
    api.storageInfo.mockResolvedValueOnce(storageInfo())
    fireEvent.click(continueButton())
    await screen.findByRole('alert')
    api.inspectStorageTarget.mockResolvedValueOnce(
      inspection({ target: changed, hasAppData: false })
    )
    fireEvent.click(button(label('settings.storage.checkAgain')))
    await waitFor(() => expect(api.inspectStorageTarget).toHaveBeenCalledTimes(2))
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(
      screen.getByRole('button', { name: label('settings.storage.chooseFolder') })
    ).toBeTruthy()
    expect((await screen.findByRole('alert')).textContent).toContain('target changed')
  })

  it('shows a pending move found by refresh after a rejected request', async () => {
    await renderChoice()
    fireEvent.click(radio(label('settings.storage.choiceUse')))
    api.requestStorageMove.mockRejectedValueOnce(new Error('already pending'))
    api.storageInfo.mockResolvedValueOnce(
      storageInfo({ pendingMove: pendingMove({ to: EXISTING, kind: 'adopt' }) })
    )
    fireEvent.click(continueButton())
    expect(
      await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
    ).toBeTruthy()
    expect(screen.getByText('already pending')).toBeTruthy()
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })

  it('shows an override discovered by refresh after a rejected request', async () => {
    await renderChoice()
    fireEvent.click(radio(label('settings.storage.choiceUse')))
    api.requestStorageMove.mockRejectedValueOnce(new Error('override set'))
    api.storageInfo.mockResolvedValueOnce(storageInfo({ source: 'env', current: 'E:\\Env' }))
    fireEvent.click(continueButton())
    expect((await screen.findByRole('alert')).textContent).toContain('override set')
    expect(screen.getByText(label('settings.storage.envNotice'))).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: label('settings.storage.chooseFolder') })
    ).toBeNull()
    expect(screen.queryByRole('radiogroup')).toBeNull()
  })
})

describe('Storage settings pending move', () => {
  it('renders from/to paths, outcome, archive and safety copy with restart and cancel', async () => {
    const longTo = `D:\\${'folder\\'.repeat(20)}target`
    await renderLoaded(
      storageInfo({
        pendingMove: pendingMove({
          from: 'C:\\Old',
          to: longTo,
          kind: 'fresh',
          archiveTarget: true
        })
      })
    )
    expect(pendingHeading()).toBeTruthy()
    expect(screen.getByText('C:\\Old')).toBeTruthy()
    const to = screen.getByText(longTo)
    expect(to.className).toContain('break-all')
    expect(screen.getByText(label('settings.storage.pendingFresh'))).toBeTruthy()
    expect(screen.getByText(label('settings.storage.pendingArchive'))).toBeTruthy()
    expect(screen.getByText(label('settings.storage.pendingSafety'))).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: label('settings.storage.chooseFolder') })
    ).toBeNull()
    expect(restartButton().disabled).toBe(false)
    expect(cancelMoveButton().disabled).toBe(false)
  })

  it('shows override notice and hides Restart now while Cancel move still clears the move', async () => {
    api.storageInfo.mockResolvedValueOnce(
      storageInfo({
        source: 'env',
        current: 'E:\\Env',
        pendingMove: pendingMove({ from: 'C:\\Old', to: TARGET })
      })
    )
    api.cancelStorageMove.mockResolvedValueOnce(storageInfo({ source: 'env', current: 'E:\\Env' }))
    render(<StorageSettings />)
    await screen.findByText(label('settings.storage.current'))
    expect(screen.getByText(label('settings.storage.envNotice'))).toBeTruthy()
    expect(pendingHeading()).toBeTruthy()
    expect(screen.queryByRole('button', { name: label('settings.storage.restart') })).toBeNull()
    fireEvent.click(cancelMoveButton())
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: label('settings.storage.pendingTitle') })
      ).toBeNull()
    )
    expect(api.cancelStorageMove).toHaveBeenCalledTimes(1)
    expect(screen.getByText(label('settings.storage.envNotice'))).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: label('settings.storage.chooseFolder') })
    ).toBeNull()
    expect(liveText()).toBe(label('settings.storage.pendingMissing'))
  })

  it('disables both pending actions while restarting and re-enables with an alert on failure', async () => {
    await renderLoaded(storageInfo({ pendingMove: pendingMove() }))
    const restart = deferred<void>()
    api.restartApp.mockReturnValueOnce(restart.promise)
    fireEvent.click(restartButton())
    await waitFor(() => expect(api.restartApp).toHaveBeenCalledTimes(1))
    const restarting = button(label('settings.storage.restarting'))
    expect(restarting.disabled).toBe(true)
    expect(cancelMoveButton().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.restarting'))
    fireEvent.click(restarting)
    expect(api.restartApp).toHaveBeenCalledTimes(1)
    await act(async () => {
      restart.reject(new Error('restart refused'))
    })
    expect((await screen.findByRole('alert')).textContent).toContain('restart refused')
    expect(useAppStore.getState().storageOperation).toBeNull()
    expect(restartButton().disabled).toBe(false)
    expect(cancelMoveButton().disabled).toBe(false)
  })

  it('keeps the restart lock and both actions disabled after restartApp resolves', async () => {
    await renderLoaded(storageInfo({ pendingMove: pendingMove() }))
    api.restartApp.mockResolvedValueOnce(undefined)
    fireEvent.click(restartButton())
    await waitFor(() => expect(api.restartApp).toHaveBeenCalledTimes(1))
    const restarting = button(label('settings.storage.restarting'))
    expect(restarting.disabled).toBe(true)
    expect(useAppStore.getState().storageOperation).toBe('restart')
    expect(cancelMoveButton().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.restarting'))
  })

  it('disables both pending actions while cancelling, then renders returned info and focus', async () => {
    await renderLoaded(storageInfo({ pendingMove: pendingMove({ from: 'C:\\Old', to: TARGET }) }))
    const cancelPending = deferred<StorageInfo>()
    api.cancelStorageMove.mockReturnValueOnce(cancelPending.promise)
    fireEvent.click(cancelMoveButton())
    await waitFor(() => expect(api.cancelStorageMove).toHaveBeenCalledTimes(1))
    const cancelling = button(label('settings.storage.cancelling'))
    expect(cancelling.disabled).toBe(true)
    expect(restartButton().disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.cancelling'))
    fireEvent.click(cancelling)
    expect(api.cancelStorageMove).toHaveBeenCalledTimes(1)
    await act(async () => {
      cancelPending.resolve(storageInfo())
    })
    const choose = await screen.findByRole('button', {
      name: label('settings.storage.chooseFolder')
    })
    await waitFor(() => expect(document.activeElement).toBe(choose))
    expect(liveText()).toBe(label('settings.storage.pendingMissing'))
  })

  it('keeps pending details with an alert on cancel failure and retries', async () => {
    await renderLoaded(storageInfo({ pendingMove: pendingMove({ from: 'C:\\Old', to: TARGET }) }))
    api.cancelStorageMove.mockRejectedValueOnce(new Error('write refused'))
    api.storageInfo.mockResolvedValueOnce(
      storageInfo({ pendingMove: pendingMove({ from: 'C:\\Old', to: TARGET }) })
    )
    fireEvent.click(cancelMoveButton())
    expect((await screen.findByRole('alert')).textContent).toContain('write refused')
    expect(pendingHeading()).toBeTruthy()
    expect(cancelMoveButton().disabled).toBe(false)
    expect(api.storageInfo).toHaveBeenCalledTimes(2)
    api.cancelStorageMove.mockResolvedValueOnce(storageInfo())
    fireEvent.click(cancelMoveButton())
    await screen.findByRole('button', { name: label('settings.storage.chooseFolder') })
    expect(api.cancelStorageMove).toHaveBeenCalledTimes(2)
  })

  it('returns to idle and announces when cancel refresh shows no pending move', async () => {
    await renderLoaded(storageInfo({ pendingMove: pendingMove({ from: 'C:\\Old', to: TARGET }) }))
    api.cancelStorageMove.mockRejectedValueOnce(new Error('already cleared'))
    api.storageInfo.mockResolvedValueOnce(storageInfo())
    fireEvent.click(cancelMoveButton())
    await screen.findByRole('button', { name: label('settings.storage.chooseFolder') })
    expect(
      screen.queryByRole('heading', { name: label('settings.storage.pendingTitle') })
    ).toBeNull()
    expect(screen.getByText('already cleared')).toBeTruthy()
    expect(liveText()).toBe(label('settings.storage.pendingMissing'))
  })
})

describe('Storage settings errors and remounts', () => {
  it('falls back for an empty request rejection and retries the direct request', async () => {
    await renderLoaded()
    api.chooseWorkspaceFolder.mockResolvedValueOnce('D:\\picked')
    api.requestStorageMove.mockRejectedValueOnce(new Error(''))
    api.storageInfo.mockResolvedValueOnce(storageInfo())
    fireEvent.click(chooseButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.storage.errorFallback'))
    expect(chooseButton().disabled).toBe(false)
    api.requestStorageMove.mockResolvedValueOnce(
      storageInfo({ pendingMove: pendingMove({ to: 'D:\\picked' }) })
    )
    fireEvent.click(retryButton())
    await waitFor(() => expect(api.requestStorageMove).toHaveBeenCalledTimes(2))
    await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
  })

  it('re-inspects on Retry and switches to the inline choice when the folder gained app data', async () => {
    await renderLoaded()
    api.chooseWorkspaceFolder.mockResolvedValueOnce('D:\\picked')
    api.requestStorageMove.mockRejectedValueOnce(new Error('target changed'))
    api.storageInfo.mockResolvedValueOnce(storageInfo())
    fireEvent.click(chooseButton())
    expect((await screen.findByRole('alert')).textContent).toContain('target changed')
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    api.inspectStorageTarget.mockResolvedValueOnce(
      inspection({ target: 'D:\\picked', hasAppData: true, entries: ['settings.json'] })
    )
    fireEvent.click(retryButton())
    await screen.findByRole('radiogroup', { name: label('settings.storage.choiceTitle') })
    expect(api.inspectStorageTarget).toHaveBeenCalledTimes(2)
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    const radios = screen.getAllByRole('radio') as HTMLInputElement[]
    for (const item of radios) expect(item.checked).toBe(false)
    expect(continueButton().disabled).toBe(true)
    fireEvent.click(radio(label('settings.storage.choiceUse')))
    api.requestStorageMove.mockResolvedValueOnce(
      storageInfo({ pendingMove: pendingMove({ to: 'D:\\picked', kind: 'adopt' }) })
    )
    fireEvent.click(continueButton())
    await waitFor(() =>
      expect(api.requestStorageMove).toHaveBeenLastCalledWith({
        target: 'D:\\picked',
        existingChoice: 'use'
      })
    )
  })

  it('does not duplicate a load across remounts and shows the returned info', async () => {
    const load = deferred<StorageInfo>()
    api.storageInfo.mockReturnValueOnce(load.promise)
    const first = render(<StorageSettings />)
    expect(api.storageInfo).toHaveBeenCalledTimes(1)
    first.unmount()
    render(<StorageSettings />)
    expect(api.storageInfo).toHaveBeenCalledTimes(1)
    await act(async () => {
      load.resolve(storageInfo({ current: 'F:\\Kept' }))
    })
    expect(await screen.findByText('F:\\Kept')).toBeTruthy()
  })

  it('keeps a move request lock across remounts and loses no result', async () => {
    api.chooseWorkspaceFolder.mockResolvedValueOnce('D:\\next')
    const requestPending = deferred<StorageInfo>()
    api.requestStorageMove.mockReturnValueOnce(requestPending.promise)
    const first = render(<StorageSettings />)
    fireEvent.click(
      await screen.findByRole('button', { name: label('settings.storage.chooseFolder') })
    )
    await waitFor(() => expect(api.requestStorageMove).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.requesting'))
    first.unmount()
    render(<StorageSettings />)
    expect(api.storageInfo).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe(label('settings.storage.requesting'))
    expect(chooseButton().disabled).toBe(true)
    fireEvent.click(chooseButton())
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
    await act(async () => {
      requestPending.resolve(
        storageInfo({ pendingMove: pendingMove({ from: 'C:\\Old', to: 'D:\\next' }) })
      )
    })
    expect(
      await screen.findByRole('heading', { name: label('settings.storage.pendingTitle') })
    ).toBeTruthy()
    expect(api.requestStorageMove).toHaveBeenCalledTimes(1)
  })
})
