// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label, type LabelKey } from '../../../../shared/labels'
import type { MemoryRecord } from '../../../../shared/memory'
import type {
  MemorySettings as MemoryConfig,
  MemorySettingsSaveInput,
  MemorySettingsSaveResult,
  MemorySettingsState
} from '../../../../shared/memory-settings'
import { useAppStore } from '@/stores/app-store'
import { MemoryRebuildDialog } from './memory-rebuild-dialog'
import { MemorySettings as MemorySettingsPage } from './memory-settings'
import { shortFingerprint } from './memory-settings-model'
import { SettingsNav } from './settings-nav'
import { SettingsPane } from './settings-pane'

const initialAppState = useAppStore.getState()
const BASE_SETTINGS: MemoryConfig = {
  endpoint: 'https://example.test/v1/embeddings',
  model: 'embed-model',
  dimensions: 1024,
  batchSize: 64,
  embeddingsEnabled: true
}
const FULL_FINGERPRINT = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const UPDATED_AT = 1_735_689_600_000
const CONSENT_RESULT: MemorySettingsSaveResult = {
  saved: false,
  consentRequired: true,
  rebuildCount: 7,
  oldFingerprint: 'old-fingerprint',
  newFingerprint: 'new-fingerprint'
}

function memoryState(
  patch: Partial<MemorySettingsState> = {},
  settings: Partial<MemoryConfig> = {}
): MemorySettingsState {
  const mergedSettings = { ...BASE_SETTINGS, ...settings }
  return {
    settings: mergedSettings,
    apiKeyConfigured: true,
    keySource: 'stored',
    fingerprint: FULL_FINGERPRINT,
    activeIndex: {
      fingerprint: FULL_FINGERPRINT,
      endpoint: mergedSettings.endpoint,
      model: mergedSettings.model,
      dim: mergedSettings.dimensions,
      updatedAt: UPDATED_AT
    },
    rebuildPending: false,
    recordCount: 12,
    embeddingCount: 12,
    jobs: { pending: 0, failing: 0 },
    lexicalBackend: 'fts5',
    vectorBackend: 'sqlite-vec',
    status: 'ready',
    degradedReason: null,
    ...patch
  }
}

interface MemoryApiMock {
  getMemorySettings: ReturnType<typeof vi.fn>
  saveMemorySettings: ReturnType<typeof vi.fn>
  memoryListCandidates: ReturnType<typeof vi.fn>
  memoryPromote: ReturnType<typeof vi.fn>
  memoryArchive: ReturnType<typeof vi.fn>
}

function savedFor(input: MemorySettingsSaveInput): MemorySettingsSaveResult {
  const settings = input.settings ?? BASE_SETTINGS
  return { saved: true, state: memoryState({}, settings) }
}

function installApi(): MemoryApiMock {
  const api = {
    getMemorySettings: vi.fn(async () => memoryState()),
    saveMemorySettings: vi.fn(async (input: MemorySettingsSaveInput) => savedFor(input)),
    memoryListCandidates: vi.fn(async (): Promise<MemoryRecord[]> => []),
    memoryPromote: vi.fn(),
    memoryArchive: vi.fn()
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

let api: MemoryApiMock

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

beforeEach(() => {
  useAppStore.setState(initialAppState, true)
  api = installApi()
})

afterEach(() => {
  cleanup()
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function input(nameKey: LabelKey): HTMLInputElement {
  return screen.getByLabelText(label(nameKey)) as HTMLInputElement
}

function button(nameKey: LabelKey): HTMLButtonElement {
  return screen.getByRole('button', { name: label(nameKey) }) as HTMLButtonElement
}

function saveButton(): HTMLButtonElement {
  return button('settings.memory.save')
}

function discardButton(): HTMLButtonElement {
  return button('settings.memory.discard')
}

function recallSwitch(): HTMLButtonElement {
  return screen.getByRole('switch', {
    name: label('settings.memory.semanticRecall')
  }) as HTMLButtonElement
}

function changeField(nameKey: LabelKey, value: string): void {
  fireEvent.change(input(nameKey), { target: { value } })
}

function liveText(): string {
  const regions = Array.from(document.querySelectorAll('[aria-live="polite"]'))
  const settingsRegion = regions.find((node) => node.closest('[tabindex="-1"]') === null)
  return settingsRegion?.textContent ?? ''
}

async function renderLoaded(state?: MemorySettingsState): Promise<void> {
  if (state) api.getMemorySettings.mockResolvedValueOnce(state)
  render(<MemorySettingsPage />)
  await screen.findByLabelText(label('settings.memory.endpoint'))
}

function openConsent(payloadPatch: Partial<MemoryConfig> = {}): void {
  changeField('settings.memory.endpoint', payloadPatch.endpoint ?? 'https://new.test/embed')
  if (payloadPatch.model !== undefined) changeField('settings.memory.model', payloadPatch.model)
  api.saveMemorySettings.mockResolvedValueOnce(CONSENT_RESULT)
  fireEvent.click(saveButton())
}

describe('Memory settings loading and page composition', () => {
  it('shows the loading status with no editable form until settings arrive', async () => {
    const load = deferred<MemorySettingsState>()
    api.getMemorySettings.mockReturnValueOnce(load.promise)
    render(<MemorySettingsPage />)

    const loadingStatus = screen.getByText(label('settings.memory.loading'))
    expect(loadingStatus.getAttribute('role')).toBe('status')
    expect(screen.queryByLabelText(label('settings.memory.endpoint'))).toBeNull()
    expect(screen.queryByRole('button', { name: label('settings.memory.save') })).toBeNull()

    await act(async () => {
      load.resolve(memoryState())
    })
    expect(await screen.findByLabelText(label('settings.memory.endpoint'))).toBeTruthy()
  })

  it('shows a load error with Retry and presents the loaded form after retry succeeds', async () => {
    api.getMemorySettings.mockRejectedValueOnce(new Error('bridge offline'))
    render(<MemorySettingsPage />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('settings.memory.loadError'))
    expect(alert.textContent).toContain('bridge offline')
    expect(screen.queryByLabelText(label('settings.memory.endpoint'))).toBeNull()

    api.getMemorySettings.mockResolvedValueOnce(memoryState({}, { model: 'retried-model' }))
    fireEvent.click(button('settings.memory.retry'))
    const model = (await screen.findByLabelText(label('settings.memory.model'))) as HTMLInputElement
    expect(model.value).toBe('retried-model')
    expect(api.getMemorySettings).toHaveBeenCalledTimes(2)
  })

  it('renders saved fields, descriptions, credential status and disabled clean actions', async () => {
    await renderLoaded()

    expect(input('settings.memory.endpoint').value).toBe(BASE_SETTINGS.endpoint)
    expect(input('settings.memory.model').value).toBe(BASE_SETTINGS.model)
    expect(input('settings.memory.dimensions').value).toBe('1024')
    expect(input('settings.memory.batchSize').value).toBe('64')
    const key = input('settings.memory.apiKey')
    expect(key.type).toBe('password')
    expect(key.value).toBe('')
    expect(recallSwitch().getAttribute('aria-checked')).toBe('true')
    expect(saveButton().disabled).toBe(true)
    expect(discardButton().disabled).toBe(true)
    expect(screen.getByText(label('settings.memory.provider'))).toBeTruthy()
    expect(screen.getByText(label('settings.memory.statusHeading'))).toBeTruthy()
    expect(screen.getByText(label('settings.memory.keyConfigured'))).toBeTruthy()
    const describedBy = recallSwitch().getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    expect(document.getElementById(describedBy ?? '')?.textContent).toContain(
      label('settings.memory.semanticRecallDetail')
    )
  })

  it('renders the Memory nav item after Updates and renders the page from the pane', async () => {
    const select = vi.fn()
    render(<SettingsNav tab="memory" onSelect={select} />)
    const buttons = screen.getAllByRole('button')
    const index = buttons.findIndex((item) => item.textContent === label('settings.tabs.memory'))
    expect(index).toBeGreaterThan(-1)
    expect(buttons[index - 1].textContent).toBe(label('settings.tabs.updates'))
    expect(buttons[index - 2].textContent).toBe(label('settings.tabs.storage'))
    expect(buttons[index - 3].textContent).toBe(label('settings.tabs.general'))
    expect(buttons[index + 1].textContent).toBe(label('settings.tabs.appearance'))
    expect(buttons[index].getAttribute('aria-current')).toBe('page')
    fireEvent.click(buttons[index])
    expect(select).toHaveBeenCalledWith('memory')

    cleanup()
    useAppStore.setState({ settingsSection: 'memory' })
    render(<SettingsPane />)
    expect(await screen.findByRole('region', { name: label('settings.memory.title') })).toBeTruthy()
    expect(await screen.findByLabelText(label('settings.memory.endpoint'))).toBeTruthy()
  })

  it('discards an unsaved draft including a typed key and reloads settings on remount', async () => {
    await renderLoaded()
    changeField('settings.memory.model', 'unsaved-model')
    changeField('settings.memory.apiKey', 'typed-secret')
    expect(input('settings.memory.model').value).toBe('unsaved-model')

    cleanup()
    api.getMemorySettings.mockResolvedValueOnce(memoryState({}, { model: 'fresh-model' }))
    render(<MemorySettingsPage />)
    const model = (await screen.findByLabelText(label('settings.memory.model'))) as HTMLInputElement
    expect(model.value).toBe('fresh-model')
    expect(input('settings.memory.apiKey').value).toBe('')
    expect(document.body.textContent).not.toContain('typed-secret')
    expect(api.getMemorySettings).toHaveBeenCalledTimes(2)
  })

  it('reconciles a remounted form when an in-flight save completes', async () => {
    await renderLoaded()
    changeField('settings.memory.model', 'saved-model')
    const pendingSave = deferred<MemorySettingsSaveResult>()
    api.saveMemorySettings.mockReturnValueOnce(pendingSave.promise)
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledTimes(1))
    expect(useAppStore.getState().memorySettingsSaving).toBe(true)

    cleanup()
    api.getMemorySettings.mockResolvedValueOnce(memoryState())
    render(<MemorySettingsPage />)
    const staleModel = (await screen.findByLabelText(
      label('settings.memory.model')
    )) as HTMLInputElement
    expect(staleModel.value).toBe(BASE_SETTINGS.model)
    expect(staleModel.disabled).toBe(true)

    const saved = memoryState({ recordCount: 21 }, { model: 'saved-model' })
    await act(async () => {
      pendingSave.resolve({ saved: true, state: saved })
    })
    await waitFor(() =>
      expect((input('settings.memory.model') as HTMLInputElement).value).toBe('saved-model')
    )
    expect(screen.getByText('21')).toBeTruthy()

    changeField('settings.memory.endpoint', 'https://followup.test/embed')
    api.saveMemorySettings.mockResolvedValueOnce({
      saved: true,
      state: memoryState({}, { model: 'saved-model', endpoint: 'https://followup.test/embed' })
    })
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledTimes(2))
    expect(api.saveMemorySettings.mock.calls[1][0]).toEqual({
      settings: {
        ...BASE_SETTINGS,
        model: 'saved-model',
        endpoint: 'https://followup.test/embed'
      }
    })
  })

  it('shows a save failure that happened away from the page after remount and clears it on edit', async () => {
    await renderLoaded()
    changeField('settings.memory.model', 'will-fail')
    const pendingSave = deferred<MemorySettingsSaveResult>()
    api.saveMemorySettings.mockReturnValueOnce(pendingSave.promise)
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledTimes(1))
    expect(useAppStore.getState().memorySettingsSaving).toBe(true)

    cleanup()
    api.getMemorySettings.mockResolvedValueOnce(memoryState())
    render(<MemorySettingsPage />)
    const model = (await screen.findByLabelText(label('settings.memory.model'))) as HTMLInputElement
    expect(model.value).toBe(BASE_SETTINGS.model)
    expect(model.disabled).toBe(true)

    await act(async () => {
      pendingSave.reject(new Error('save failed while away'))
    })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.saveError'))
    expect(input('settings.memory.model').disabled).toBe(false)
    expect(input('settings.memory.model').value).toBe(BASE_SETTINGS.model)
    expect(saveButton().disabled).toBe(true)
    expect(discardButton().disabled).toBe(true)

    changeField('settings.memory.model', 'retry-model')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(saveButton().disabled).toBe(false)
    expect(useAppStore.getState().memorySettingsSaveError).toBeNull()
  })
})

describe('Memory settings editing, validation and save', () => {
  it('enables Discard after an edit and restores the loaded settings, key and errors', async () => {
    await renderLoaded()
    changeField('settings.memory.endpoint', 'https://changed.test/embed')
    changeField('settings.memory.apiKey', 'typed-key')
    expect(saveButton().disabled).toBe(false)
    expect(discardButton().disabled).toBe(false)

    fireEvent.click(discardButton())
    expect(input('settings.memory.endpoint').value).toBe(BASE_SETTINGS.endpoint)
    expect(input('settings.memory.apiKey').value).toBe('')
    expect(saveButton().disabled).toBe(true)
    expect(discardButton().disabled).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('validates touched fields, keeps invalid text visible and blocks saving', async () => {
    await renderLoaded()
    changeField('settings.memory.endpoint', '')
    changeField('settings.memory.dimensions', 'abc')
    changeField('settings.memory.batchSize', '257')
    changeField('settings.memory.apiKey', '   ')

    const endpointError = screen
      .getByText(label('settings.memory.endpointInvalid'))
      .closest('[role="alert"]') as HTMLElement
    expect(input('settings.memory.endpoint').getAttribute('aria-invalid')).toBe('true')
    expect(input('settings.memory.endpoint').getAttribute('aria-describedby')).toBe(
      endpointError.id
    )
    expect(input('settings.memory.dimensions').value).toBe('abc')
    expect(input('settings.memory.batchSize').value).toBe('257')
    expect(input('settings.memory.apiKey').value).toBe('   ')
    const alerts = screen.getAllByRole('alert').map((node) => node.textContent ?? '')
    expect(alerts.some((text) => text.includes(label('settings.memory.endpointInvalid')))).toBe(
      true
    )
    expect(alerts.some((text) => text.includes(label('settings.memory.dimensionsInvalid')))).toBe(
      true
    )
    expect(alerts.some((text) => text.includes(label('settings.memory.batchSizeInvalid')))).toBe(
      true
    )
    expect(alerts.some((text) => text.includes(label('settings.memory.keyInvalid')))).toBe(true)
    expect(saveButton().disabled).toBe(true)
    expect(discardButton().disabled).toBe(false)

    changeField('settings.memory.endpoint', 'https://valid.test/embed')
    expect(screen.queryByText(label('settings.memory.endpointInvalid'))).toBeNull()
  })

  it('saves changed settings only, clears the key and announces success', async () => {
    await renderLoaded()
    changeField('settings.memory.model', 'new-model')
    changeField('settings.memory.apiKey', 'key-to-save')
    const saved = memoryState({ recordCount: 77 }, { model: 'new-model' })
    api.saveMemorySettings.mockResolvedValueOnce({ saved: true, state: saved })

    fireEvent.click(saveButton())
    await waitFor(() =>
      expect(api.saveMemorySettings).toHaveBeenCalledWith({
        settings: { ...BASE_SETTINGS, model: 'new-model' },
        apiKey: 'key-to-save'
      })
    )
    await waitFor(() => expect(liveText()).toBe(label('settings.memory.saved')))
    expect(input('settings.memory.apiKey').value).toBe('')
    expect(document.body.textContent).not.toContain('key-to-save')
    expect(screen.getByText('77')).toBeTruthy()
    expect(saveButton().disabled).toBe(true)
  })

  it('clears the live region when a new save starts so consecutive saves announce again', async () => {
    await renderLoaded()
    changeField('settings.memory.model', 'first-model')
    api.saveMemorySettings.mockResolvedValueOnce({
      saved: true,
      state: memoryState({}, { model: 'first-model' })
    })
    fireEvent.click(saveButton())
    await waitFor(() => expect(liveText()).toBe(label('settings.memory.saved')))

    changeField('settings.memory.model', 'second-model')
    const pendingSave = deferred<MemorySettingsSaveResult>()
    api.saveMemorySettings.mockReturnValueOnce(pendingSave.promise)
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(liveText()).toBe(''))

    await act(async () => {
      pendingSave.resolve({ saved: true, state: memoryState({}, { model: 'second-model' }) })
    })
    await waitFor(() => expect(liveText()).toBe(label('settings.memory.saved')))
  })

  it('shows a generic save error, keeps the draft, and clears the error on the next edit', async () => {
    await renderLoaded()
    changeField('settings.memory.model', 'draft-model')
    changeField('settings.memory.apiKey', 'super-secret-key')
    api.saveMemorySettings.mockRejectedValueOnce(new Error('upstream leaked super-secret-key'))

    fireEvent.click(saveButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.saveError'))
    expect(alert.textContent).not.toContain('super-secret-key')
    expect(input('settings.memory.model').value).toBe('draft-model')
    expect(input('settings.memory.apiKey').value).toBe('super-secret-key')

    changeField('settings.memory.model', 'draft-model-2')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(saveButton().disabled).toBe(false)
  })

  it('sends a toggle change as settings without assuming a rebuild', async () => {
    await renderLoaded()
    fireEvent.click(recallSwitch())
    expect(recallSwitch().getAttribute('aria-checked')).toBe('false')
    api.saveMemorySettings.mockResolvedValueOnce({
      saved: true,
      state: memoryState({}, { embeddingsEnabled: false })
    })
    fireEvent.click(saveButton())
    await waitFor(() =>
      expect(api.saveMemorySettings).toHaveBeenCalledWith({
        settings: { ...BASE_SETTINGS, embeddingsEnabled: false }
      })
    )
    const call = api.saveMemorySettings.mock.calls[0][0] as MemorySettingsSaveInput
    expect(call).not.toHaveProperty('confirmRebuild')
    await waitFor(() => expect(recallSwitch().getAttribute('aria-checked')).toBe('false'))

    fireEvent.click(recallSwitch())
    expect(recallSwitch().getAttribute('aria-checked')).toBe('true')
    expect(saveButton().disabled).toBe(false)
    api.saveMemorySettings.mockResolvedValueOnce({
      saved: true,
      state: memoryState({}, { embeddingsEnabled: true })
    })
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledTimes(2))
  })
})

describe('Memory settings API key handling', () => {
  it('sends only apiKey for key-only rotation and never includes settings', async () => {
    await renderLoaded()
    changeField('settings.memory.apiKey', '  rotated-key  ')
    api.saveMemorySettings.mockResolvedValueOnce({
      saved: true,
      state: memoryState({ apiKeyConfigured: true, keySource: 'stored' })
    })
    fireEvent.click(saveButton())
    await waitFor(() =>
      expect(api.saveMemorySettings).toHaveBeenCalledWith({ apiKey: 'rotated-key' })
    )
    const call = api.saveMemorySettings.mock.calls[0][0] as MemorySettingsSaveInput
    expect(call).not.toHaveProperty('settings')
    await waitFor(() => expect(liveText()).toBe(label('settings.memory.saved')))
    expect(input('settings.memory.apiKey').value).toBe('')
    expect(document.body.textContent).not.toContain('rotated-key')
  })

  it('offers clear only for a stored key, arms it by emptying the input and sends clearApiKey only', async () => {
    await renderLoaded(memoryState({ keySource: 'stored' }))
    changeField('settings.memory.apiKey', 'typed')
    const clear = button('settings.memory.clearKey')
    fireEvent.click(clear)
    expect(input('settings.memory.apiKey').value).toBe('')
    expect(button('settings.memory.keepKey')).toBeTruthy()
    expect(screen.getByText(label('settings.memory.clearKeyArmed'))).toBeTruthy()

    api.saveMemorySettings.mockResolvedValueOnce({
      saved: true,
      state: memoryState({ keySource: 'none', apiKeyConfigured: false })
    })
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledWith({ clearApiKey: true }))
    const call = api.saveMemorySettings.mock.calls[0][0] as MemorySettingsSaveInput
    expect(call).not.toHaveProperty('settings')
    expect(call).not.toHaveProperty('apiKey')
    await waitFor(() => expect(liveText()).toBe(label('settings.memory.saved')))
    expect(screen.queryByRole('button', { name: label('settings.memory.clearKey') })).toBeNull()
  })

  it.each(['env', 'opencode-session', 'none'] as const)(
    'hides the clear stored key control when the source is %s',
    async (keySource) => {
      await renderLoaded(memoryState({ keySource }))
      expect(screen.queryByRole('button', { name: label('settings.memory.clearKey') })).toBeNull()
    }
  )

  it('typing a key disarms clear-key and keeps both key operations mutually exclusive', async () => {
    await renderLoaded(memoryState({ keySource: 'stored' }))
    fireEvent.click(button('settings.memory.clearKey'))
    expect(button('settings.memory.keepKey')).toBeTruthy()
    fireEvent.click(button('settings.memory.keepKey'))
    expect(button('settings.memory.clearKey')).toBeTruthy()
    expect(screen.queryByText(label('settings.memory.clearKeyArmed'))).toBeNull()

    fireEvent.click(button('settings.memory.clearKey'))
    changeField('settings.memory.apiKey', 'replacement')
    expect(button('settings.memory.clearKey')).toBeTruthy()
    expect(screen.queryByText(label('settings.memory.clearKeyArmed'))).toBeNull()

    api.saveMemorySettings.mockResolvedValueOnce({ saved: true, state: memoryState() })
    fireEvent.click(saveButton())
    await waitFor(() =>
      expect(api.saveMemorySettings).toHaveBeenCalledWith({ apiKey: 'replacement' })
    )
    const call = api.saveMemorySettings.mock.calls[0][0] as MemorySettingsSaveInput
    expect(call).not.toHaveProperty('clearApiKey')
    expect(call).not.toHaveProperty('settings')
  })

  it('treats a whitespace-only key as invalid rather than clearing the stored key', async () => {
    await renderLoaded(memoryState({ keySource: 'stored' }))
    changeField('settings.memory.apiKey', '   ')
    expect(await screen.findByText(label('settings.memory.keyInvalid'))).toBeTruthy()
    expect(saveButton().disabled).toBe(true)
    expect(screen.queryByText(label('settings.memory.clearKeyArmed'))).toBeNull()
    expect(api.saveMemorySettings).not.toHaveBeenCalled()
  })

  it('disables fields, key controls and both actions while saving and guards duplicates', async () => {
    await renderLoaded(memoryState({ keySource: 'stored' }))
    changeField('settings.memory.model', 'pending-model')
    fireEvent.click(button('settings.memory.clearKey'))
    const pendingSave = deferred<MemorySettingsSaveResult>()
    api.saveMemorySettings.mockReturnValueOnce(pendingSave.promise)

    act(() => {
      fireEvent.click(saveButton())
      fireEvent.click(saveButton())
    })
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledTimes(1))

    const saving = button('settings.memory.saving')
    expect(saving.disabled).toBe(true)
    expect(discardButton().disabled).toBe(true)
    expect(input('settings.memory.endpoint').disabled).toBe(true)
    expect(input('settings.memory.model').disabled).toBe(true)
    expect(input('settings.memory.dimensions').disabled).toBe(true)
    expect(input('settings.memory.batchSize').disabled).toBe(true)
    expect(input('settings.memory.apiKey').disabled).toBe(true)
    expect(recallSwitch().disabled).toBe(true)
    expect(button('settings.memory.keepKey').disabled).toBe(true)

    await act(async () => {
      pendingSave.resolve({
        saved: true,
        state: memoryState({}, { model: 'pending-model' })
      })
    })
    await waitFor(() => expect(liveText()).toBe(label('settings.memory.saved')))
    expect(api.saveMemorySettings).toHaveBeenCalledTimes(1)
  })
})

describe('Memory settings rebuild consent', () => {
  it('shows frozen old and new provider summaries without credentials and cancels without writing', async () => {
    await renderLoaded()
    changeField('settings.memory.endpoint', 'https://new.test/embed')
    changeField('settings.memory.model', 'new-model')
    changeField('settings.memory.dimensions', '2048')
    changeField('settings.memory.apiKey', 'secret-should-not-show')
    api.saveMemorySettings.mockResolvedValueOnce(CONSENT_RESULT)
    fireEvent.click(saveButton())

    const dialog = await screen.findByRole('dialog')
    const text = dialog.textContent ?? ''
    expect(
      screen.getByRole('heading', { name: label('settings.memory.consentTitle') })
    ).toBeTruthy()
    expect(text).toContain(label('settings.memory.consentDescription', { count: 7 }))
    expect(text).toContain(label('settings.memory.consentOld'))
    expect(text).toContain(label('settings.memory.consentNew'))
    expect(text).toContain(
      label('settings.memory.consentEndpoint', { endpoint: BASE_SETTINGS.endpoint })
    )
    expect(text).toContain(
      label('settings.memory.consentEndpoint', { endpoint: 'https://new.test/embed' })
    )
    expect(text).toContain(label('settings.memory.consentModel', { model: 'new-model' }))
    expect(text).toContain(label('settings.memory.consentDimensions', { dimensions: 2048 }))
    expect(text).toContain(label('settings.memory.consentCancelDetail'))
    expect(text).not.toContain('secret-should-not-show')

    const cancel = within(dialog).getByRole('button', {
      name: label('settings.memory.consentCancel')
    }) as HTMLButtonElement
    await waitFor(() => expect(document.activeElement).toBe(cancel))
    fireEvent.click(cancel)

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(input('settings.memory.endpoint').value).toBe('https://new.test/embed')
    expect(api.saveMemorySettings).toHaveBeenCalledTimes(1)
    expect(api.saveMemorySettings.mock.calls[0][0]).not.toHaveProperty('confirmRebuild')
    await waitFor(() => expect(document.activeElement).toBe(saveButton()))
  })

  it('closes on Escape while consent is idle, retaining the draft', async () => {
    await renderLoaded()
    openConsent()
    await screen.findByRole('dialog')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(input('settings.memory.endpoint').value).toBe('https://new.test/embed')
    expect(api.saveMemorySettings).toHaveBeenCalledTimes(1)
  })

  it('confirms the frozen payload with confirmRebuild, adopts saved state, clears the key and announces', async () => {
    await renderLoaded()
    changeField('settings.memory.endpoint', 'https://new.test/embed')
    changeField('settings.memory.model', 'new-model')
    changeField('settings.memory.apiKey', 'frozen-key')
    api.saveMemorySettings.mockResolvedValueOnce(CONSENT_RESULT)
    fireEvent.click(saveButton())

    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', {
      name: label('settings.memory.consentConfirm')
    }) as HTMLButtonElement
    const saved = memoryState(
      { recordCount: 9 },
      { endpoint: 'https://new.test/embed', model: 'new-model' }
    )
    api.saveMemorySettings.mockResolvedValueOnce({ saved: true, state: saved })
    fireEvent.click(confirm)

    await waitFor(() =>
      expect(api.saveMemorySettings).toHaveBeenLastCalledWith({
        settings: {
          ...BASE_SETTINGS,
          endpoint: 'https://new.test/embed',
          model: 'new-model'
        },
        apiKey: 'frozen-key',
        confirmRebuild: true
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(input('settings.memory.apiKey').value).toBe('')
    expect(document.body.textContent).not.toContain('frozen-key')
    expect(liveText()).toBe(label('settings.memory.saved'))
    const region = screen.getByRole('region', { name: label('settings.memory.title') })
    expect(within(region).getByText('9')).toBeTruthy()
    const focusBody = region.querySelector('[tabindex="-1"]')
    await waitFor(() => expect(document.activeElement).toBe(focusBody))
  })

  it('blocks Escape and duplicate confirmation while consent is pending, then completes', async () => {
    await renderLoaded()
    openConsent()
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', {
      name: label('settings.memory.consentConfirm')
    }) as HTMLButtonElement
    const pendingSave = deferred<MemorySettingsSaveResult>()
    api.saveMemorySettings.mockReturnValueOnce(pendingSave.promise)
    fireEvent.click(confirm)
    await waitFor(() => expect(api.saveMemorySettings).toHaveBeenCalledTimes(2))

    const pending = within(dialog).getByRole('button', {
      name: label('settings.memory.consentPending')
    }) as HTMLButtonElement
    const cancel = within(dialog).getByRole('button', {
      name: label('settings.memory.consentCancel')
    }) as HTMLButtonElement
    expect(pending.disabled).toBe(true)
    expect(cancel.disabled).toBe(true)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(pending)
    fireEvent.click(cancel)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(api.saveMemorySettings).toHaveBeenCalledTimes(2)

    await act(async () => {
      pendingSave.resolve({
        saved: true,
        state: memoryState({}, { endpoint: 'https://new.test/embed' })
      })
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(liveText()).toBe(label('settings.memory.saved'))
  })

  it('keeps consent open with a generic error, preserves the frozen payload and retries', async () => {
    await renderLoaded()
    changeField('settings.memory.endpoint', 'https://new.test/embed')
    changeField('settings.memory.apiKey', 'retry-key')
    api.saveMemorySettings.mockResolvedValueOnce(CONSENT_RESULT)
    fireEvent.click(saveButton())
    const dialog = await screen.findByRole('dialog')
    api.saveMemorySettings.mockRejectedValueOnce(new Error('backend echoed retry-key'))
    fireEvent.click(
      within(dialog).getByRole('button', { name: label('settings.memory.consentConfirm') })
    )

    const alert = await within(dialog).findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.consentError'))
    expect(alert.textContent).not.toContain('retry-key')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(input('settings.memory.endpoint').value).toBe('https://new.test/embed')
    const retry = within(dialog).getByRole('button', {
      name: label('settings.memory.consentConfirm')
    }) as HTMLButtonElement
    expect(retry.disabled).toBe(false)

    api.saveMemorySettings.mockResolvedValueOnce({
      saved: true,
      state: memoryState({}, { endpoint: 'https://new.test/embed' })
    })
    fireEvent.click(retry)
    await waitFor(() =>
      expect(api.saveMemorySettings).toHaveBeenLastCalledWith({
        settings: { ...BASE_SETTINGS, endpoint: 'https://new.test/embed' },
        apiKey: 'retry-key',
        confirmRebuild: true
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(liveText()).toBe(label('settings.memory.saved'))
  })

  it('keeps consent open with an unexpected-result warning instead of claiming success', async () => {
    await renderLoaded()
    openConsent()
    const dialog = await screen.findByRole('dialog')
    api.saveMemorySettings.mockResolvedValueOnce(CONSENT_RESULT)
    fireEvent.click(
      within(dialog).getByRole('button', { name: label('settings.memory.consentConfirm') })
    )
    const alert = await within(dialog).findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.consentUnexpected'))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(liveText()).not.toBe(label('settings.memory.saved'))
  })

  it('renders the exported consent wrapper independently', () => {
    render(
      <MemoryRebuildDialog
        open
        count={3}
        oldSettings={BASE_SETTINGS}
        newSettings={{ ...BASE_SETTINGS, endpoint: 'https://new.test/embed' }}
        pending={false}
        error={null}
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    )
    expect(screen.getByRole('dialog').textContent).toContain(
      label('settings.memory.consentDescription', { count: 3 })
    )
  })

  it('bounds a long-endpoint consent to the viewport with only the body scrolling and actions fixed', async () => {
    await renderLoaded()
    const prefix = 'https://example.test/'
    const longEndpoint = `${prefix}${'a'.repeat(2048 - prefix.length)}`
    expect(longEndpoint).toHaveLength(2048)
    changeField('settings.memory.endpoint', longEndpoint)
    api.saveMemorySettings.mockResolvedValueOnce(CONSENT_RESULT)
    fireEvent.click(saveButton())

    const dialog = await screen.findByRole('dialog')
    expect(dialog.className).toContain('max-h-[calc(100vh-2rem)]')
    expect(dialog.className).toContain('overflow-hidden')
    const header = dialog.querySelector('[data-slot="dialog-header"]') as HTMLElement
    const body = dialog.querySelector('[data-slot="confirm-body"]') as HTMLElement
    const footer = dialog.querySelector('[data-slot="dialog-footer"]') as HTMLElement
    expect(header).toBeTruthy()
    expect(header.className).toContain('shrink-0')
    expect(body).toBeTruthy()
    expect(body.className).toContain('overflow-y-auto')
    expect(body.className).toContain('min-h-0')
    expect(body.className).toContain('flex-1')
    expect(footer).toBeTruthy()
    expect(footer.className).toContain('shrink-0')
    expect(body.contains(header)).toBe(false)
    expect(body.contains(footer)).toBe(false)
    expect(body.textContent).toContain(longEndpoint)
    const confirm = within(dialog).getByRole('button', {
      name: label('settings.memory.consentConfirm')
    })
    const cancel = within(dialog).getByRole('button', {
      name: label('settings.memory.consentCancel')
    })
    expect(body.contains(confirm)).toBe(false)
    expect(body.contains(cancel)).toBe(false)
  })
})

describe('Memory settings diagnostics', () => {
  it.each<[MemorySettingsState['status'], LabelKey]>([
    ['ready', 'settings.memory.statusReady'],
    ['degraded', 'settings.memory.statusDegraded'],
    ['rebuilding', 'settings.memory.statusRebuilding'],
    ['disabled', 'settings.memory.statusDisabled']
  ])('maps the %s recall status', async (status, key) => {
    await renderLoaded(memoryState({ status, degradedReason: null }))
    expect(screen.getByText(label(key))).toBeTruthy()
    if (status === 'degraded') {
      expect(screen.getByText(label('settings.memory.degradedReason'))).toBeTruthy()
    } else {
      expect(screen.queryByText(label('settings.memory.degradedReason'))).toBeNull()
    }
  })

  it('maps the allowlisted no-credential code without deriving it from other fields', async () => {
    await renderLoaded(
      memoryState({
        status: 'degraded',
        apiKeyConfigured: true,
        keySource: 'none',
        degradedReason: 'no-credential'
      })
    )
    expect(screen.getByText(label('settings.memory.statusDegraded'))).toBeTruthy()
    expect(screen.getByText(label('settings.memory.degradedReason'))).toBeTruthy()
    expect(screen.getByText(label('settings.memory.reasonNoCredential'))).toBeTruthy()
    expect(screen.queryByText('no-credential')).toBeNull()
  })

  it('maps the allowlisted jobs-failing code without deriving it from other fields', async () => {
    await renderLoaded(
      memoryState({
        status: 'degraded',
        apiKeyConfigured: false,
        jobs: { pending: 0, failing: 2 },
        degradedReason: 'jobs-failing'
      })
    )
    expect(screen.getByText(label('settings.memory.reasonJobsFailing'))).toBeTruthy()
    expect(screen.queryByText('jobs-failing')).toBeNull()
  })

  it('shows the generic allowlisted reason when no degraded code is present', async () => {
    await renderLoaded(
      memoryState({
        status: 'degraded',
        apiKeyConfigured: false,
        jobs: { pending: 0, failing: 2 },
        degradedReason: null
      })
    )
    expect(screen.getByText(label('settings.memory.reasonGeneric'))).toBeTruthy()
  })

  it('never renders an unknown degraded value and falls back to the generic reason', async () => {
    const leaked = 'parser error: malformed response quoted sk-secret-token-123'
    await renderLoaded(
      memoryState({
        status: 'degraded',
        degradedReason: leaked as MemorySettingsState['degradedReason']
      })
    )
    expect(screen.getByText(label('settings.memory.reasonGeneric'))).toBeTruthy()
    expect(screen.queryByText(leaked)).toBeNull()
    expect(document.body.textContent).not.toContain('sk-secret-token-123')
  })

  it.each<[MemorySettingsState['keySource'], LabelKey]>([
    ['stored', 'settings.memory.keySourceStored'],
    ['env', 'settings.memory.keySourceEnv'],
    ['opencode-session', 'settings.memory.keySourceSession'],
    ['none', 'settings.memory.keySourceNone']
  ])('maps the %s credential source', async (keySource, key) => {
    await renderLoaded(memoryState({ keySource }))
    expect(screen.getByText(label(key))).toBeTruthy()
  })

  it('keeps configured status and key source independent', async () => {
    await renderLoaded(
      memoryState({ keySource: 'stored', apiKeyConfigured: false, status: 'degraded' })
    )
    expect(screen.getByText(label('settings.memory.keyNotConfigured'))).toBeTruthy()
    expect(screen.getByText(label('settings.memory.keySourceStored'))).toBeTruthy()
  })

  it.each<
    [
      MemorySettingsState['vectorBackend'],
      LabelKey,
      MemorySettingsState['lexicalBackend'],
      LabelKey
    ]
  >([
    ['sqlite-vec', 'settings.memory.vectorSqliteVec', 'fts5', 'settings.memory.lexicalFts'],
    ['cosine', 'settings.memory.vectorCosine', 'like', 'settings.memory.lexicalLike']
  ])(
    'maps the %s vector and %s lexical backends',
    async (vectorBackend, vectorKey, lexicalBackend, lexicalKey) => {
      await renderLoaded(memoryState({ vectorBackend, lexicalBackend }))
      expect(screen.getByText(label(vectorKey))).toBeTruthy()
      expect(screen.getByText(label(lexicalKey))).toBeTruthy()
    }
  )

  it('shows counts, pending and failing jobs, and rebuild pending yes or no', async () => {
    await renderLoaded(
      memoryState({
        recordCount: 41,
        embeddingCount: 42,
        jobs: { pending: 43, failing: 44 },
        rebuildPending: true
      })
    )
    expect(screen.getByText('41')).toBeTruthy()
    expect(screen.getByText('42')).toBeTruthy()
    expect(screen.getByText('43')).toBeTruthy()
    expect(screen.getByText('44')).toBeTruthy()
    expect(screen.getByText(label('settings.memory.yes'))).toBeTruthy()

    cleanup()
    api.getMemorySettings.mockResolvedValueOnce(memoryState({ rebuildPending: false }))
    await renderLoaded()
    expect(screen.getByText(label('settings.memory.no'))).toBeTruthy()
  })

  it('shows present active index model, dimensions, short fingerprint, full value and localized time', async () => {
    const full = FULL_FINGERPRINT
    await renderLoaded(
      memoryState({
        activeIndex: {
          fingerprint: full,
          endpoint: BASE_SETTINGS.endpoint,
          model: 'index-model',
          dim: 1536,
          updatedAt: UPDATED_AT
        }
      })
    )
    expect(screen.getByText(label('settings.memory.indexModel'))).toBeTruthy()
    expect(screen.getByText('index-model')).toBeTruthy()
    expect(screen.getByText(label('settings.memory.indexDimensions'))).toBeTruthy()
    expect(screen.getByText('1536')).toBeTruthy()
    const short = screen.getByText(shortFingerprint(full))
    expect(short.getAttribute('title')).toBe(full)
    expect(screen.getByText(full).className).toContain('sr-only')
    const time = document.querySelector('time')
    expect(time?.getAttribute('dateTime')).toBe(new Date(UPDATED_AT).toISOString())
    expect(time?.textContent).toBe(
      new Date(UPDATED_AT).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    )
    expect(screen.queryByText(label('settings.memory.indexNotBuilt'))).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows Not built yet for an absent active index without treating it as an error', async () => {
    await renderLoaded(memoryState({ activeIndex: null }))
    expect(screen.getByText(label('settings.memory.activeIndex'))).toBeTruthy()
    expect(screen.getByText(label('settings.memory.indexNotBuilt'))).toBeTruthy()
    expect(screen.queryByText(label('settings.memory.indexModel'))).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('wraps long values without truncation or an inner page scrollbar', async () => {
    const longText = `https://example.test/${'segment'.repeat(40)}`
    const longIndexModel = `index-${'m'.repeat(200)}`
    await renderLoaded(
      memoryState(
        {
          activeIndex: {
            fingerprint: FULL_FINGERPRINT,
            endpoint: BASE_SETTINGS.endpoint,
            model: longIndexModel,
            dim: BASE_SETTINGS.dimensions,
            updatedAt: UPDATED_AT
          }
        },
        { endpoint: longText, model: 'm'.repeat(200) }
      )
    )
    expect(input('settings.memory.endpoint').value).toBe(longText)
    expect(input('settings.memory.endpoint').closest('[class*="max-w-xl"]')).not.toBeNull()
    const longValue = screen.getByText(longIndexModel)
    expect(longValue.className).toContain('break-words')
    expect(longValue.className).toContain('min-w-0')
    expect(longValue.className).not.toContain('truncate')
    const region = screen.getByRole('region', { name: label('settings.memory.title') })
    expect(region.querySelector('.overflow-y-auto')).toBeNull()
  })
})
