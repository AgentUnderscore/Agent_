// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import type { MemoryRecord } from '../../../../shared/memory'
import type { MemorySettingsState } from '../../../../shared/memory-settings'
import { useAppStore } from '@/stores/app-store'
import { candidateContext } from './memory-candidates-model'
import { MemorySettingsCandidates } from './memory-settings-candidates'
import { MemorySettings as MemorySettingsPage } from './memory-settings'

const initialAppState = useAppStore.getState()
const UPDATED_AT = 1_735_689_600_000
const UNAVAILABLE = label('settings.memory.candidateUnavailable')
const BASE_SETTINGS = {
  endpoint: 'https://example.test/v1/embeddings',
  model: 'embed-model',
  dimensions: 1024,
  batchSize: 64,
  embeddingsEnabled: true
}

function memoryState(): MemorySettingsState {
  return {
    settings: BASE_SETTINGS,
    apiKeyConfigured: true,
    keySource: 'stored',
    fingerprint: 'fingerprint',
    activeIndex: null,
    rebuildPending: false,
    recordCount: 0,
    embeddingCount: 0,
    jobs: { pending: 0, failing: 0 },
    lexicalBackend: 'fts5',
    vectorBackend: 'sqlite-vec',
    status: 'ready',
    degradedReason: null
  }
}

function candidate(patch: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    seq: 1,
    id: 'mem-1',
    scope: 'session',
    scopeId: 'session-1',
    kind: 'fact',
    text: 'Remember the deploy order.',
    author: { kind: 'user', id: 'user-1' },
    status: 'proposed',
    contentHash: 'hash',
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
    ...patch
  }
}

interface CandidateApiMock {
  getMemorySettings: ReturnType<typeof vi.fn>
  saveMemorySettings: ReturnType<typeof vi.fn>
  memoryListCandidates: ReturnType<typeof vi.fn>
  memoryPromote: ReturnType<typeof vi.fn>
  memoryArchive: ReturnType<typeof vi.fn>
}

function installApi(): CandidateApiMock {
  const api = {
    getMemorySettings: vi.fn(async () => memoryState()),
    saveMemorySettings: vi.fn(async () => ({ saved: true, state: memoryState() })),
    memoryListCandidates: vi.fn(async (): Promise<MemoryRecord[]> => []),
    memoryPromote: vi.fn(async (input: { id: string }) => candidate({ id: input.id })),
    memoryArchive: vi.fn(async (input: { id: string }) => candidate({ id: input.id }))
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

let api: CandidateApiMock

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

function section(): HTMLElement {
  return screen.getByRole('region', { name: label('settings.memory.candidatesHeading') })
}

function heading(): HTMLElement {
  return screen.getByRole('heading', {
    level: 3,
    name: label('settings.memory.candidatesHeading')
  })
}

function liveText(): string {
  return section().querySelector('[aria-live="polite"]')?.textContent ?? ''
}

function rowFor(text: string): HTMLElement {
  return screen.getByText(text).closest('li') as HTMLElement
}

function actionButton(record: MemoryRecord, kind: 'promote' | 'archive'): HTMLButtonElement {
  const context = candidateContext({ id: record.id, text: record.text })
  const name = label(
    kind === 'promote'
      ? 'settings.memory.candidatePromoteName'
      : 'settings.memory.candidateArchiveName',
    { context }
  )
  return screen.getByRole('button', { name }) as HTMLButtonElement
}

async function renderCandidates(records: MemoryRecord[]): Promise<void> {
  api.memoryListCandidates.mockResolvedValueOnce(records)
  render(<MemorySettingsCandidates />)
  if (records.length > 0) {
    await waitFor(() =>
      expect(within(section()).getAllByRole('listitem')).toHaveLength(records.length)
    )
  } else {
    await screen.findByText(label('settings.memory.candidatesEmpty'))
  }
}

describe('Proposed memories section composition', () => {
  it('loads independently while settings are pending and keeps the section when settings fail', async () => {
    const settings = deferred<MemorySettingsState>()
    api.getMemorySettings.mockReturnValueOnce(settings.promise)
    const first = candidate()
    api.memoryListCandidates.mockResolvedValueOnce([first])
    render(<MemorySettingsPage />)

    expect(await screen.findByText(first.text)).toBeTruthy()
    expect(screen.queryByLabelText(label('settings.memory.endpoint'))).toBeNull()
    expect(api.memoryListCandidates).toHaveBeenCalledWith({ limit: 200 })

    await act(async () => {
      settings.resolve(memoryState())
    })
    expect(await screen.findByLabelText(label('settings.memory.endpoint'))).toBeTruthy()

    cleanup()
    api.getMemorySettings.mockRejectedValueOnce(new Error('settings offline'))
    api.memoryListCandidates.mockResolvedValueOnce([first])
    render(<MemorySettingsPage />)

    expect(await screen.findByText(first.text)).toBeTruthy()
    expect(screen.getByText(label('settings.memory.loadError'))).toBeTruthy()
  })

  it('keeps settings usable while candidates are pending or fail', async () => {
    const pending = deferred<MemoryRecord[]>()
    api.memoryListCandidates.mockReturnValueOnce(pending.promise)
    render(<MemorySettingsPage />)

    const endpoint = (await screen.findByLabelText(
      label('settings.memory.endpoint')
    )) as HTMLInputElement
    expect(within(section()).getByRole('status').textContent).toBe(
      label('settings.memory.candidatesLoading')
    )
    fireEvent.change(endpoint, { target: { value: 'https://edited.test/embed' } })
    expect(endpoint.value).toBe('https://edited.test/embed')

    await act(async () => {
      pending.reject(new Error('candidate backend detail'))
    })
    const alert = await within(section()).findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.candidatesLoadError'))
    expect(alert.textContent).not.toContain('candidate backend detail')
    expect(endpoint.value).toBe('https://edited.test/embed')
  })
})

describe('Proposed memories loading states', () => {
  it('shows a loading status, then empty state and refresh control', async () => {
    const pending = deferred<MemoryRecord[]>()
    api.memoryListCandidates.mockReturnValueOnce(pending.promise)
    render(<MemorySettingsCandidates />)

    expect(screen.getByRole('heading', { level: 3 })).toBeTruthy()
    expect(within(section()).getByRole('status').textContent).toBe(
      label('settings.memory.candidatesLoading')
    )
    expect(
      within(section()).queryByRole('button', {
        name: label('settings.memory.candidatesRefresh')
      })
    ).toBeTruthy()

    await act(async () => {
      pending.resolve([])
    })
    expect(
      await within(section()).findByText(label('settings.memory.candidatesEmpty'))
    ).toBeTruthy()
    expect(within(section()).queryByRole('list')).toBeNull()
    expect(liveText()).toBe('')
  })

  it('shows a generic load error with Retry and retries with the full limit', async () => {
    api.memoryListCandidates.mockRejectedValueOnce(new Error('leaked backend detail'))
    render(<MemorySettingsCandidates />)

    const alert = await within(section()).findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.candidatesLoadError'))
    expect(alert.textContent).not.toContain('leaked backend detail')
    const retry = within(section()).getByRole('button', {
      name: label('settings.memory.candidatesRetry')
    })
    const first = candidate()
    api.memoryListCandidates.mockResolvedValueOnce([first])
    fireEvent.click(retry)
    expect(await screen.findByText(first.text)).toBeTruthy()
    expect(api.memoryListCandidates).toHaveBeenCalledTimes(2)
    expect(api.memoryListCandidates.mock.calls[1][0]).toEqual({ limit: 200 })
  })

  it('moves focus from Retry to the candidate heading when retrying an error', async () => {
    api.memoryListCandidates.mockRejectedValueOnce(new Error('leaked backend detail'))
    render(<MemorySettingsCandidates />)
    await within(section()).findByRole('alert')
    const retry = within(section()).getByRole('button', {
      name: label('settings.memory.candidatesRetry')
    }) as HTMLButtonElement
    const pending = deferred<MemoryRecord[]>()
    api.memoryListCandidates.mockReturnValueOnce(pending.promise)
    retry.focus()
    fireEvent.click(retry)
    await waitFor(() =>
      expect(within(section()).getByRole('status').textContent).toBe(
        label('settings.memory.candidatesLoading')
      )
    )
    expect(document.activeElement).toBe(heading())
    expect(document.activeElement).not.toBe(document.body)
  })

  it('shows the limit notice when exactly 200 candidates are returned', async () => {
    const records = Array.from({ length: 200 }, (_, index) =>
      candidate({ id: `mem-${index}`, text: `Candidate ${index}` })
    )
    api.memoryListCandidates.mockResolvedValueOnce(records)
    render(<MemorySettingsCandidates />)

    expect(await within(section()).findByRole('list')).toBeTruthy()
    expect(within(section()).getAllByRole('listitem')).toHaveLength(200)
    expect(screen.getByText(label('settings.memory.candidatesLimit'))).toBeTruthy()
    expect(api.memoryListCandidates).toHaveBeenCalledWith({ limit: 200 })
  })

  it('ignores out-of-order load responses and keeps the newest result', async () => {
    await renderCandidates([])
    const first = deferred<MemoryRecord[]>()
    const second = deferred<MemoryRecord[]>()
    api.memoryListCandidates.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const refresh = within(section()).getByRole('button', {
      name: label('settings.memory.candidatesRefresh')
    })
    fireEvent.click(refresh)
    fireEvent.click(
      within(section()).getByRole('button', { name: label('settings.memory.candidatesRefresh') })
    )
    const newest = candidate({ id: 'newest', text: 'Newest candidate' })
    const stale = candidate({ id: 'stale', text: 'Stale candidate' })

    await act(async () => {
      second.resolve([newest])
    })
    expect(await screen.findByText(newest.text)).toBeTruthy()
    await act(async () => {
      first.resolve([stale])
    })
    expect(screen.queryByText(stale.text)).toBeNull()
    expect(screen.getByText(newest.text)).toBeTruthy()
  })
})

describe('Proposed memories row content', () => {
  it('renders full metadata, source fields, feedback counts and localized formats', async () => {
    const record = candidate({
      kind: 'decision',
      scope: 'project',
      scopeId: 'project-1',
      author: { kind: 'agent', id: 'agent-1' },
      confidence: 0.75,
      source: {
        kind: 'file',
        id: 'source-1',
        path: '/tmp/memory.md',
        url: 'https://example.test/memory'
      },
      metadata: { feedback: { helpful: 4, unhelpful: 2 } }
    })
    await renderCandidates([record])
    const row = rowFor(record.text)
    const text = row.textContent ?? ''

    expect(text).toContain(label('settings.memory.candidateKindDecision'))
    expect(text).toContain(label('settings.memory.candidateScopeProject'))
    expect(text).toContain('project-1')
    expect(text).toContain(label('settings.memory.candidateAuthorAgent'))
    expect(text).toContain('agent-1')
    expect(text).toContain((0.75).toLocaleString([], { style: 'percent' }))
    expect(text).toContain(label('settings.memory.candidateSourceFile'))
    expect(text).toContain('source-1')
    expect(text).toContain('/tmp/memory.md')
    expect(text).toContain('https://example.test/memory')
    expect(text).toContain(label('settings.memory.candidateHelpful'))
    expect(text).toContain('4')
    expect(text).toContain(label('settings.memory.candidateUnhelpful'))
    expect(text).toContain('2')
    const time = row.querySelector('time')
    expect(time?.getAttribute('dateTime')).toBe(new Date(UPDATED_AT).toISOString())
    expect(time?.textContent).toBe(
      new Date(UPDATED_AT).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    )
  })

  it('omits absent optional fields and shows unavailable for malformed values', async () => {
    const minimal = candidate({
      id: 'minimal',
      text: 'Minimal candidate',
      author: { kind: 'system' }
    })
    const malformed = candidate({
      id: 'malformed',
      text: 'Malformed candidate',
      confidence: 2,
      updatedAt: Number.NaN,
      source: { kind: 'file' },
      metadata: { feedback: { helpful: 'many', unhelpful: -1 } }
    })
    await renderCandidates([minimal, malformed])
    const minimalText = rowFor(minimal.text).textContent ?? ''
    expect(minimalText).not.toContain(label('settings.memory.candidateConfidence'))
    expect(minimalText).not.toContain(label('settings.memory.candidateSource'))
    expect(minimalText).not.toContain(label('settings.memory.candidateHelpful'))
    expect(minimalText).not.toContain(label('settings.memory.candidateUnhelpful'))
    const malformedRow = rowFor(malformed.text)
    expect(malformedRow.textContent).toContain(label('settings.memory.candidateConfidence'))
    expect(malformedRow.textContent).toContain(UNAVAILABLE)
    expect(malformedRow.querySelector('time')).toBeNull()
    expect(malformedRow.textContent?.match(new RegExp(UNAVAILABLE, 'g'))?.length).toBeGreaterThan(2)
  })

  it('renders the complete long text in a focusable bounded scroll region', async () => {
    const longText = `First line\n${'longword '.repeat(400)}last`
    const record = candidate({ id: 'long', text: longText })
    await renderCandidates([record])
    const region = screen.getByRole('region', {
      name: label('settings.memory.candidateText')
    }) as HTMLElement
    const row = region.closest('li') as HTMLElement

    expect(region.textContent).toBe(longText)
    expect(region.tabIndex).toBe(0)
    expect(region.className).toContain('max-h-')
    expect(region.className).toContain('overflow-y-auto')
    expect(region.className).toContain('whitespace-pre-wrap')
    expect(region.className).toContain('break-words')
    const actions = within(row).getByRole('button', {
      name: label('settings.memory.candidatePromoteName', {
        context: candidateContext({ id: record.id, text: record.text })
      })
    }).parentElement
    expect(actions?.className).toContain('flex-wrap')
  })

  it('names the list from the heading and gives each action distinct row context', async () => {
    const first = candidate({ id: 'mem-1', text: 'Shared text' })
    const second = candidate({ id: 'mem-2', text: 'Shared text' })
    await renderCandidates([first, second])

    expect(heading()).toBeTruthy()
    const list = within(section()).getByRole('list', {
      name: label('settings.memory.candidatesHeading')
    })
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    const firstPromote = actionButton(first, 'promote')
    const secondPromote = actionButton(second, 'promote')
    expect(firstPromote.getAttribute('aria-label')).toContain('mem-1')
    expect(secondPromote.getAttribute('aria-label')).toContain('mem-2')
    expect(firstPromote.getAttribute('aria-label')).not.toBe(
      secondPromote.getAttribute('aria-label')
    )
  })
})

describe('Proposed memories actions', () => {
  it('promotes one candidate, removes only that row and announces contextual success', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    fireEvent.click(actionButton(first, 'promote'))

    expect(api.memoryPromote).toHaveBeenCalledWith({ id: first.id })
    expect(api.memoryArchive).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByText(first.text)).toBeNull())
    expect(screen.getByText(second.text)).toBeTruthy()
    expect(liveText()).toBe(
      label('settings.memory.candidatePromoted', {
        context: candidateContext({ id: first.id, text: first.text })
      })
    )
  })

  it('archives one candidate and announces archival rather than deletion', async () => {
    const record = candidate({ id: 'mem-1', text: 'Archive me' })
    await renderCandidates([record])
    fireEvent.click(actionButton(record, 'archive'))

    expect(api.memoryArchive).toHaveBeenCalledWith({ id: record.id })
    await waitFor(() => expect(screen.queryByText(record.text)).toBeNull())
    expect(liveText()).toBe(
      label('settings.memory.candidateArchived', {
        context: candidateContext({ id: record.id, text: record.text })
      })
    )
  })

  it('clears the announcement when a new action starts so repeated outcomes announce again', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    fireEvent.click(actionButton(first, 'promote'))
    await waitFor(() =>
      expect(liveText()).toBe(
        label('settings.memory.candidatePromoted', {
          context: candidateContext({ id: first.id, text: first.text })
        })
      )
    )
    const pending = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(pending.promise)
    fireEvent.click(actionButton(second, 'promote'))
    await waitFor(() => expect(liveText()).toBe(''))
    await act(async () => {
      pending.resolve(candidate({ id: second.id }))
    })
    await waitFor(() =>
      expect(liveText()).toBe(
        label('settings.memory.candidatePromoted', {
          context: candidateContext({ id: second.id, text: second.text })
        })
      )
    )
  })

  it('locks only the pending row, prevents duplicate submission and shows the progress label', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    const pending = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(pending.promise)
    const promote = actionButton(first, 'promote')
    const archive = actionButton(first, 'archive')
    act(() => {
      fireEvent.click(promote)
      fireEvent.click(promote)
    })
    expect(api.memoryPromote).toHaveBeenCalledTimes(1)
    expect(promote.disabled).toBe(true)
    expect(promote.textContent).toBe(label('settings.memory.candidatePromoting'))
    expect(archive.disabled).toBe(true)
    expect(archive.textContent).toBe(label('settings.memory.candidateArchive'))
    const otherPromote = actionButton(second, 'promote')
    const otherArchive = actionButton(second, 'archive')
    expect(otherPromote.disabled).toBe(false)
    expect(otherArchive.disabled).toBe(false)

    await act(async () => {
      pending.resolve(candidate({ id: first.id }))
    })
    await waitFor(() => expect(screen.queryByText(first.text)).toBeNull())
  })

  it('retains the row and shows a generic associated error on rejection, then clears it on retry', async () => {
    const record = candidate({ id: 'mem-1', text: 'Rejected candidate' })
    await renderCandidates([record])
    const pending = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(pending.promise)
    fireEvent.click(actionButton(record, 'promote'))
    await act(async () => {
      pending.reject(new Error('backend leaked secret'))
    })
    const row = rowFor(record.text)
    const alert = await within(row).findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.candidateActionError'))
    expect(alert.textContent).not.toContain('backend leaked secret')
    expect(liveText()).toBe('')
    const promote = actionButton(record, 'promote')
    const archive = actionButton(record, 'archive')
    expect(promote.disabled).toBe(false)
    expect(archive.disabled).toBe(false)
    expect(promote.getAttribute('aria-describedby')).toBe(alert.id)
    expect(archive.getAttribute('aria-describedby')).toBe(alert.id)

    const retry = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(retry.promise)
    fireEvent.click(promote)
    expect(within(row).queryByRole('alert')).toBeNull()
    expect(promote.disabled).toBe(true)
    await act(async () => {
      retry.resolve(candidate({ id: record.id }))
    })
    await waitFor(() => expect(screen.queryByText(record.text)).toBeNull())
  })

  it('stale candidate rejection keeps row, shows generic error and Refresh removes it after reconciliation', async () => {
    const stale = candidate({ id: 'mem-1', text: 'Stale candidate' })
    const fresh = candidate({ id: 'mem-2', text: 'Fresh candidate', seq: 2 })
    await renderCandidates([stale, fresh])
    api.memoryPromote.mockRejectedValueOnce(new Error('candidate is no longer proposed'))
    fireEvent.click(actionButton(stale, 'promote'))
    const row = rowFor(stale.text)
    const alert = await within(row).findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.candidateActionError'))
    expect(alert.textContent).not.toContain('no longer proposed')
    expect(screen.getByText(stale.text)).toBeTruthy()
    expect(liveText()).toBe('')
    const refresh = within(section()).getByRole('button', {
      name: label('settings.memory.candidatesRefresh')
    }) as HTMLButtonElement
    expect(refresh.disabled).toBe(false)
    api.memoryListCandidates.mockResolvedValueOnce([fresh])
    fireEvent.click(refresh)
    await waitFor(() => expect(screen.queryByText(stale.text)).toBeNull())
    expect(screen.getByText(fresh.text)).toBeTruthy()
    expect(within(section()).queryByRole('alert')).toBeNull()
  })

  it('clears a stale row error when Refresh returns the candidate again', async () => {
    const record = candidate({ id: 'mem-1', text: 'Retryable candidate' })
    await renderCandidates([record])
    api.memoryPromote.mockRejectedValueOnce(new Error('candidate is no longer proposed'))
    fireEvent.click(actionButton(record, 'promote'))
    const alert = await within(rowFor(record.text)).findByRole('alert')
    expect(alert.textContent).toBe(label('settings.memory.candidateActionError'))
    expect(actionButton(record, 'promote').getAttribute('aria-describedby')).toBe(alert.id)
    const refresh = within(section()).getByRole('button', {
      name: label('settings.memory.candidatesRefresh')
    }) as HTMLButtonElement
    api.memoryListCandidates.mockResolvedValueOnce([record])
    fireEvent.click(refresh)
    await waitFor(() => expect(screen.getByText(record.text)).toBeTruthy())
    const row = rowFor(record.text)
    expect(within(row).queryByRole('alert')).toBeNull()
    expect(actionButton(record, 'promote').getAttribute('aria-describedby')).toBeNull()
    expect(actionButton(record, 'archive').getAttribute('aria-describedby')).toBeNull()
  })

  it('supports concurrent actions on different rows', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    const firstPending = deferred<MemoryRecord>()
    const secondPending = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(firstPending.promise)
    api.memoryArchive.mockReturnValueOnce(secondPending.promise)
    fireEvent.click(actionButton(first, 'promote'))
    fireEvent.click(actionButton(second, 'archive'))
    expect(api.memoryPromote).toHaveBeenCalledWith({ id: first.id })
    expect(api.memoryArchive).toHaveBeenCalledWith({ id: second.id })

    await act(async () => {
      secondPending.resolve(candidate({ id: second.id }))
    })
    await waitFor(() => expect(screen.queryByText(second.text)).toBeNull())
    expect(screen.getByText(first.text)).toBeTruthy()
    await act(async () => {
      firstPending.resolve(candidate({ id: first.id }))
    })
    await waitFor(() => expect(screen.queryByText(first.text)).toBeNull())
  })

  it('announces both concurrent outcomes when actions resolve in the same batch', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    const firstPending = deferred<MemoryRecord>()
    const secondPending = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(firstPending.promise)
    api.memoryArchive.mockReturnValueOnce(secondPending.promise)
    fireEvent.click(actionButton(first, 'promote'))
    fireEvent.click(actionButton(second, 'archive'))
    await act(async () => {
      firstPending.resolve(candidate({ id: first.id }))
      secondPending.resolve(candidate({ id: second.id }))
    })
    await waitFor(() => expect(within(section()).queryAllByRole('listitem')).toHaveLength(0))
    const firstMessage = label('settings.memory.candidatePromoted', {
      context: candidateContext({ id: first.id, text: first.text })
    })
    const secondMessage = label('settings.memory.candidateArchived', {
      context: candidateContext({ id: second.id, text: second.text })
    })
    await waitFor(() => expect(liveText()).toContain(firstMessage))
    expect(liveText()).toContain(secondMessage)
  })

  it('does not reinsert a decided candidate from a load started before success', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    const action = deferred<MemoryRecord>()
    const staleLoad = deferred<MemoryRecord[]>()
    api.memoryPromote.mockReturnValueOnce(action.promise)
    fireEvent.click(actionButton(first, 'promote'))
    api.memoryListCandidates.mockReturnValueOnce(staleLoad.promise)
    fireEvent.click(
      within(section()).getByRole('button', { name: label('settings.memory.candidatesRefresh') })
    )
    await act(async () => {
      action.resolve(candidate({ id: first.id }))
    })
    await act(async () => {
      staleLoad.resolve([first, second])
    })
    await waitFor(() => expect(screen.getByText(second.text)).toBeTruthy())
    expect(screen.queryByText(first.text)).toBeNull()
  })

  it('ignores load and action completions after unmount', async () => {
    const load = deferred<MemoryRecord[]>()
    api.memoryListCandidates.mockReturnValueOnce(load.promise)
    const view = render(<MemorySettingsCandidates />)
    view.unmount()
    await act(async () => {
      load.resolve([candidate()])
    })

    const record = candidate({ id: 'mem-1', text: 'Pending action candidate' })
    await renderCandidates([record])
    const action = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(action.promise)
    fireEvent.click(actionButton(record, 'promote'))
    cleanup()
    await act(async () => {
      action.resolve(candidate({ id: record.id }))
    })
    expect(document.body.textContent).not.toContain('Pending action candidate')
  })
})

describe('Proposed memories focus handling', () => {
  it('moves focus to the next row action, then previous row, then the heading', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    const third = candidate({ id: 'mem-3', text: 'Third candidate', seq: 3 })
    await renderCandidates([first, second, third])

    const firstPromote = actionButton(first, 'promote')
    firstPromote.focus()
    fireEvent.click(firstPromote)
    await waitFor(() => expect(screen.queryByText(first.text)).toBeNull())
    const secondPromote = actionButton(second, 'promote')
    await waitFor(() => expect(document.activeElement).toBe(secondPromote))

    const secondPromoteAgain = actionButton(second, 'promote')
    secondPromoteAgain.focus()
    fireEvent.click(secondPromoteAgain)
    await waitFor(() => expect(screen.queryByText(second.text)).toBeNull())
    const thirdPromote = actionButton(third, 'promote')
    await waitFor(() => expect(document.activeElement).toBe(thirdPromote))

    const thirdPromoteAgain = actionButton(third, 'promote')
    thirdPromoteAgain.focus()
    fireEvent.click(thirdPromoteAgain)
    await waitFor(() => expect(screen.queryByText(third.text)).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(heading()))
  })

  it('falls back to the previous row action when the last row is removed', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    const secondArchive = actionButton(second, 'archive')
    secondArchive.focus()
    fireEvent.click(secondArchive)
    await waitFor(() => expect(screen.queryByText(second.text)).toBeNull())
    const firstPromote = actionButton(first, 'promote')
    await waitFor(() => expect(document.activeElement).toBe(firstPromote))
  })

  it('does not steal focus when the user moved elsewhere during a pending action', async () => {
    const first = candidate({ id: 'mem-1', text: 'First candidate' })
    const second = candidate({ id: 'mem-2', text: 'Second candidate', seq: 2 })
    await renderCandidates([first, second])
    const pending = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(pending.promise)
    const promote = actionButton(first, 'promote')
    promote.focus()
    fireEvent.click(promote)
    const refresh = within(section()).getByRole('button', {
      name: label('settings.memory.candidatesRefresh')
    })
    refresh.focus()
    await act(async () => {
      pending.resolve(candidate({ id: first.id }))
    })
    await waitFor(() => expect(screen.queryByText(first.text)).toBeNull())
    expect(document.activeElement).toBe(refresh)
  })

  it('keeps focus sensible on action failure', async () => {
    const record = candidate({ id: 'mem-1', text: 'Failing candidate' })
    await renderCandidates([record])
    const pending = deferred<MemoryRecord>()
    api.memoryPromote.mockReturnValueOnce(pending.promise)
    const promote = actionButton(record, 'promote')
    promote.focus()
    fireEvent.click(promote)
    await act(async () => {
      pending.reject(new Error('failed'))
    })
    await within(rowFor(record.text)).findByRole('alert')
    const retry = actionButton(record, 'promote')
    await waitFor(() => expect(document.activeElement).toBe(retry))
  })
})
