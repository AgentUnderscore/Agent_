// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  RemoteProfile,
  RemoteProfileCredentialState,
  RemoteProfilesState
} from '../../../../shared/harness'
import { label } from '../../../../shared/labels'
import { DEFAULT_REMOTE_CARD_PATH, MAX_REMOTE_PROFILES } from './remote-profiles-model'
import { RemoteParticipantsSettings } from './remote-profiles-settings'

type OpenCodeProfile = Extract<RemoteProfile, { kind: 'opencode' }>
type A2aProfile = Extract<RemoteProfile, { kind: 'a2a' }>

const FIELD_KEYS = {
  name: 'harnesses.remote.name',
  id: 'harnesses.remote.id',
  baseUrl: 'harnesses.remote.baseUrl',
  cardPath: 'harnesses.remote.cardPath'
} as const

const CONFIGURED: RemoteProfileCredentialState = { configured: true, persisted: true }
const NOT_CONFIGURED: RemoteProfileCredentialState = { configured: false, persisted: false }

function opencodeProfile(patch: Partial<OpenCodeProfile> = {}): OpenCodeProfile {
  return {
    kind: 'opencode',
    id: 'box',
    name: 'Build box',
    baseUrl: 'http://127.0.0.1:4096',
    auth: 'none',
    ...patch
  }
}

function a2aProfile(patch: Partial<A2aProfile> = {}): A2aProfile {
  return {
    kind: 'a2a',
    id: 'eve',
    name: 'Eve',
    baseUrl: 'https://agent.example',
    cardPath: DEFAULT_REMOTE_CARD_PATH,
    auth: 'none',
    ...patch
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
  getRemoteProfiles: ReturnType<typeof vi.fn>
  setRemoteProfiles: ReturnType<typeof vi.fn>
  setRemoteProfileCredential: ReturnType<typeof vi.fn>
} {
  const api = {
    getRemoteProfiles: vi.fn(async (): Promise<RemoteProfilesState> => ({
      profiles: [],
      credentials: {}
    })),
    setRemoteProfiles: vi.fn(async (input: { profiles: RemoteProfile[] }) => input.profiles),
    setRemoteProfileCredential: vi.fn(
      async (): Promise<RemoteProfileCredentialState> => NOT_CONFIGURED
    )
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

let api: ReturnType<typeof installApi>

beforeEach(() => {
  api = installApi()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function renderReady(
  profiles: RemoteProfile[] = [],
  credentials: Record<string, RemoteProfileCredentialState> = {}
): Promise<ReturnType<typeof render>> {
  api.getRemoteProfiles.mockResolvedValueOnce({ profiles, credentials })
  const view = render(<RemoteParticipantsSettings />)
  await waitFor(() => expect(screen.queryByText(label('harnesses.remote.loading'))).toBeNull())
  return view
}

function section(): HTMLElement {
  return screen.getByRole('region', { name: label('harnesses.remote.title') })
}

function editorForm(): HTMLElement {
  const heading = screen.getByRole('heading', { level: 3 })
  const form = heading.closest('form')
  if (!form) throw new Error('remote profile editor form not found')
  return form
}

function field(name: keyof typeof FIELD_KEYS): HTMLInputElement {
  return screen.getByLabelText(label(FIELD_KEYS[name])) as HTMLInputElement
}

function errorText(input: HTMLInputElement): string | null {
  const id = input
    .getAttribute('aria-describedby')
    ?.split(' ')
    .find((value) => value.endsWith('-error'))
  return id ? (document.getElementById(id)?.textContent ?? null) : null
}

function addButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('harnesses.remote.add') }) as HTMLButtonElement
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.remote.save')
  }) as HTMLButtonElement
}

function cancelChangesButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.remote.cancelChanges')
  }) as HTMLButtonElement
}

function refreshButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.remote.refresh')
  }) as HTMLButtonElement
}

function retryButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('settings.updates.retry') }) as HTMLButtonElement
}

function applyButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.remote.apply')
  }) as HTMLButtonElement
}

function cancelEditButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.remote.cancelEdit')
  }) as HTMLButtonElement
}

function editButton(name: string): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.remote.edit', { name })
  }) as HTMLButtonElement
}

function removeButton(name: string): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.remote.remove', { name })
  }) as HTMLButtonElement
}

function kindSelect(): HTMLElement {
  return screen.getByRole('combobox', { name: label('harnesses.remote.kind') })
}

function authSelect(): HTMLElement {
  return screen.getByRole('combobox', { name: label('harnesses.remote.auth') })
}

function secretInput(auth: 'password' | 'token'): HTMLInputElement {
  const key = auth === 'password' ? 'harnesses.remote.password' : 'harnesses.remote.token'
  return screen.getByLabelText(label(key)) as HTMLInputElement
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

async function openOptions(select: HTMLElement): Promise<string[]> {
  select.focus()
  const user = userEvent.setup()
  await user.keyboard('{ArrowDown}')
  const options = await screen.findAllByRole('option')
  return options.map((option) => option.textContent ?? '')
}

describe('RemoteParticipantsSettings loading', () => {
  it('shows a loading status, then the empty state with Add and disabled save actions', async () => {
    const pending = deferred<RemoteProfilesState>()
    api.getRemoteProfiles.mockReturnValueOnce(pending.promise)
    const { container } = render(<RemoteParticipantsSettings />)

    expect(section()).toBeTruthy()
    expect(container.querySelector('[class*="@container/remote"]')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(label('harnesses.remote.loading'))
    expect(screen.queryByRole('button', { name: label('harnesses.remote.add') })).toBeNull()
    expect(screen.queryByText(label('harnesses.remote.empty'))).toBeNull()

    await act(async () => {
      pending.resolve({ profiles: [], credentials: {} })
    })
    await screen.findByText(label('harnesses.remote.empty'))
    expect(addButton().disabled).toBe(false)
    expect(saveButton().disabled).toBe(true)
    expect(cancelChangesButton().disabled).toBe(true)
    expect(screen.queryByRole('list')).toBeNull()
    expect(container.querySelector('[class*="@[480px]/remote:flex-row"]')).toBeTruthy()
  })

  it('shows a load failure alert with Retry focus handoff', async () => {
    api.getRemoteProfiles.mockRejectedValueOnce(new Error('disk unavailable'))
    render(<RemoteParticipantsSettings />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('harnesses.remote.loadError'))
    expect(alert.textContent).toContain('disk unavailable')
    expect(screen.queryByRole('button', { name: label('harnesses.remote.add') })).toBeNull()
    expect(screen.queryByLabelText(label('harnesses.remote.name'))).toBeNull()

    const pending = deferred<RemoteProfilesState>()
    api.getRemoteProfiles.mockReturnValueOnce(pending.promise)
    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getRemoteProfiles).toHaveBeenCalledTimes(2))
    const statusHost = screen.getByRole('status').parentElement as HTMLElement
    expect(statusHost.tabIndex).toBe(-1)
    expect(statusHost.getAttribute('aria-label')).toBe(label('harnesses.remote.title'))
    await waitFor(() => expect(document.activeElement).toBe(statusHost))

    await act(async () => {
      pending.resolve({ profiles: [], credentials: {} })
    })
    await screen.findByText(label('harnesses.remote.empty'))
    expect(document.activeElement).toBe(statusHost)
  })

  it('disables Add at the 20 profile limit and explains the limit', async () => {
    const profiles = Array.from({ length: MAX_REMOTE_PROFILES }, (_, index) =>
      opencodeProfile({ id: `box-${index}`, name: `Build box ${index}` })
    )
    await renderReady(profiles)

    expect(addButton().disabled).toBe(true)
    expect(screen.getByText(label('harnesses.remote.limit'))).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(MAX_REMOTE_PROFILES)

    fireEvent.click(removeButton('Build box 0'))
    await waitFor(() => expect(addButton().disabled).toBe(false))
    expect(screen.queryByText(label('harnesses.remote.limit'))).toBeNull()
  })
})

describe('RemoteParticipantsSettings editor', () => {
  it('opens a blank Remote OpenCode editor with name focus and reports every invalid field', async () => {
    await renderReady([])
    fireEvent.click(addButton())

    expect(screen.getByRole('heading', { name: label('harnesses.remote.newProfile') })).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(field('name')))
    expect(kindSelect().textContent).toContain(label('harnesses.remote.openCode'))
    expect(authSelect().textContent).toContain(label('harnesses.remote.authNone'))
    expect(screen.queryByLabelText(label('harnesses.remote.cardPath'))).toBeNull()
    expect(screen.getByText(label('harnesses.remote.baseUrlHint'))).toBeTruthy()
    expect(screen.getByText(label('harnesses.remote.credentialSaveFirst'))).toBeTruthy()

    fireEvent.click(applyButton())

    expect(field('name').getAttribute('aria-invalid')).toBe('true')
    expect(errorText(field('name'))).toBe(label('harnesses.remote.nameError'))
    expect(errorText(field('id'))).toBe(label('harnesses.remote.idError'))
    expect(errorText(field('baseUrl'))).toBe(label('harnesses.remote.urlError'))
    await waitFor(() => expect(document.activeElement).toBe(field('name')))
    expect(screen.getByRole('heading', { name: label('harnesses.remote.newProfile') })).toBeTruthy()
    expect(api.setRemoteProfiles).not.toHaveBeenCalled()
  })

  it('stages a new profile and returns focus to its row Edit action', async () => {
    await renderReady([])
    fireEvent.click(addButton())
    fireEvent.change(field('name'), { target: { value: '  Build box  ' } })
    fireEvent.change(field('id'), { target: { value: '  build-box  ' } })
    fireEvent.change(field('baseUrl'), { target: { value: '  http://127.0.0.1:4096/  ' } })
    fireEvent.click(applyButton())

    expect(screen.queryByRole('heading', { name: label('harnesses.remote.newProfile') })).toBeNull()
    const edit = editButton('Build box')
    await waitFor(() => expect(document.activeElement).toBe(edit))
    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(within(row).getByText('Build box')).toBeTruthy()
    expect(within(row).getByText(label('harnesses.remote.openCode'))).toBeTruthy()
    expect(within(row).getByText('build-box')).toBeTruthy()
    expect(within(row).getByText(label('harnesses.remote.credentialUnknown'))).toBeTruthy()
    expect(saveButton().disabled).toBe(false)
    expect(api.setRemoteProfiles).not.toHaveBeenCalled()
  })

  it('prefills a saved profile and locks its id and kind', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' })], { box: NOT_CONFIGURED })
    fireEvent.click(editButton('Build box'))

    expect(
      screen.getByRole('heading', { name: label('harnesses.remote.editProfile') })
    ).toBeTruthy()
    expect(field('name').value).toBe('Build box')
    expect(field('id').value).toBe('box')
    expect(field('id').readOnly).toBe(true)
    expect(field('id').getAttribute('aria-readonly')).toBe('true')
    expect(kindSelect().hasAttribute('disabled')).toBe(true)
    expect(authSelect().textContent).toContain(label('harnesses.remote.authBasic'))
    expect(screen.getByText(label('harnesses.remote.identityLocked'))).toBeTruthy()
    expect(screen.getByText(label('harnesses.remote.basicUsername'))).toBeTruthy()
    expect(screen.getByText(label('harnesses.remote.authRequired'))).toBeTruthy()

    fireEvent.change(field('name'), { target: { value: 'Build box two' } })
    fireEvent.click(applyButton())
    expect(editButton('Build box two')).toBeTruthy()
    expect(api.setRemoteProfiles).not.toHaveBeenCalled()
  })

  it('keeps id and kind editable for a staged profile that is not saved yet', async () => {
    const user = userEvent.setup()
    await renderReady([])
    fireEvent.click(addButton())
    fireEvent.change(field('name'), { target: { value: 'Build box' } })
    fireEvent.change(field('id'), { target: { value: 'box' } })
    fireEvent.change(field('baseUrl'), { target: { value: 'http://127.0.0.1:4096' } })
    fireEvent.click(applyButton())

    fireEvent.click(editButton('Build box'))
    expect(field('id').readOnly).toBe(false)
    expect(kindSelect().hasAttribute('disabled')).toBe(false)
    expect(screen.queryByText(label('harnesses.remote.identityLocked'))).toBeNull()

    await chooseOption(user, kindSelect(), label('harnesses.remote.a2a'))
    const cardPath = screen.getByLabelText(label('harnesses.remote.cardPath')) as HTMLInputElement
    expect(cardPath.value).toBe(DEFAULT_REMOTE_CARD_PATH)
    fireEvent.click(applyButton())

    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(within(row).getByText(label('harnesses.remote.a2a'))).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
    expect(api.setRemoteProfiles).not.toHaveBeenCalled()
  })

  it('offers kind-specific auth choices and presets the A2A card path when switching kind', async () => {
    const user = userEvent.setup()
    await renderReady([])
    fireEvent.click(addButton())

    expect(await openOptions(kindSelect())).toEqual([
      label('harnesses.remote.openCode'),
      label('harnesses.remote.a2a')
    ])
    await user.click(await screen.findByRole('option', { name: label('harnesses.remote.a2a') }))

    const cardPath = screen.getByLabelText(label('harnesses.remote.cardPath')) as HTMLInputElement
    expect(cardPath.value).toBe(DEFAULT_REMOTE_CARD_PATH)
    expect(await openOptions(authSelect())).toEqual([
      label('harnesses.remote.authNone'),
      label('harnesses.remote.authBearer')
    ])
    await user.click(
      await screen.findByRole('option', { name: label('harnesses.remote.authBearer') })
    )
    expect(authSelect().textContent).toContain(label('harnesses.remote.authBearer'))

    await chooseOption(user, kindSelect(), label('harnesses.remote.openCode'))
    expect(screen.queryByLabelText(label('harnesses.remote.cardPath'))).toBeNull()
    expect(authSelect().textContent).toContain(label('harnesses.remote.authNone'))
    expect(await openOptions(authSelect())).toEqual([
      label('harnesses.remote.authNone'),
      label('harnesses.remote.authBasic')
    ])
    await user.click(
      await screen.findByRole('option', { name: label('harnesses.remote.authBasic') })
    )
    expect(screen.getByText(label('harnesses.remote.basicUsername'))).toBeTruthy()
  })

  it('cancels an edit back to the row action and a new draft back to Add', async () => {
    await renderReady([opencodeProfile(), a2aProfile()])
    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Discarded' } })
    fireEvent.click(cancelEditButton())
    await waitFor(() => expect(document.activeElement).toBe(editButton('Build box')))
    expect(screen.queryByText('Discarded')).toBeNull()
    expect(
      screen.queryByRole('heading', { name: label('harnesses.remote.editProfile') })
    ).toBeNull()

    fireEvent.click(addButton())
    await waitFor(() => expect(document.activeElement).toBe(field('name')))
    fireEvent.click(cancelEditButton())
    await waitFor(() => expect(document.activeElement).toBe(addButton()))
    expect(screen.queryByRole('heading', { name: label('harnesses.remote.newProfile') })).toBeNull()
    expect(saveButton().disabled).toBe(true)
  })

  it('rejects a duplicate id against a saved profile and keeps the editor open', async () => {
    await renderReady([opencodeProfile()])
    fireEvent.click(addButton())
    fireEvent.change(field('name'), { target: { value: 'Other' } })
    fireEvent.change(field('id'), { target: { value: '  box  ' } })
    fireEvent.change(field('baseUrl'), { target: { value: 'http://127.0.0.1:5000' } })
    fireEvent.click(applyButton())

    expect(errorText(field('id'))).toBe(label('harnesses.remote.idDuplicate'))
    await waitFor(() => expect(document.activeElement).toBe(field('id')))
    expect(screen.getByRole('heading', { name: label('harnesses.remote.newProfile') })).toBeTruthy()
    expect(screen.getAllByText('Build box')).toHaveLength(1)
  })

  it('enables Save and Cancel changes only for a changed staged list and locks them while editing', async () => {
    await renderReady([opencodeProfile()])
    expect(saveButton().disabled).toBe(true)
    expect(cancelChangesButton().disabled).toBe(true)

    fireEvent.click(editButton('Build box'))
    expect(saveButton().disabled).toBe(true)
    fireEvent.click(applyButton())
    await waitFor(() => expect(document.activeElement).toBe(editButton('Build box')))
    expect(saveButton().disabled).toBe(true)
    expect(cancelChangesButton().disabled).toBe(true)

    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Renamed' } })
    fireEvent.click(applyButton())
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    expect(cancelChangesButton().disabled).toBe(false)

    fireEvent.click(editButton('Renamed'))
    expect(saveButton().disabled).toBe(true)
    expect(cancelChangesButton().disabled).toBe(true)
    expect(addButton().disabled).toBe(true)
    fireEvent.click(cancelEditButton())
    await waitFor(() => expect(saveButton().disabled).toBe(false))

    fireEvent.click(cancelChangesButton())
    await waitFor(() => expect(saveButton().disabled).toBe(true))
    expect(editButton('Build box')).toBeTruthy()
    expect(screen.queryByText('Renamed')).toBeNull()
  })

  it('saves the staged list with pending disabled states and announces success', async () => {
    await renderReady([opencodeProfile()])
    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Build box two' } })
    fireEvent.click(applyButton())

    const pending = deferred<RemoteProfile[]>()
    api.setRemoteProfiles.mockReturnValueOnce(pending.promise)
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setRemoteProfiles).toHaveBeenCalledTimes(1))
    expect(api.setRemoteProfiles).toHaveBeenCalledWith({
      profiles: [opencodeProfile({ name: 'Build box two' })]
    })

    const saving = screen.getByRole('button', {
      name: label('harnesses.remote.saving')
    }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    expect(saving.getAttribute('aria-busy')).toBe('true')
    expect(addButton().disabled).toBe(true)
    expect(cancelChangesButton().disabled).toBe(true)
    expect(editButton('Build box two').disabled).toBe(true)
    expect(removeButton('Build box two').disabled).toBe(true)
    expect(screen.queryByText(label('harnesses.remote.saved'))).toBeNull()

    const returned = [opencodeProfile({ name: 'Build box from server' })]
    await act(async () => {
      pending.resolve(returned)
    })

    const announcement = await screen.findByText(label('harnesses.remote.saved'))
    expect(announcement.getAttribute('aria-live')).toBe('polite')
    await waitFor(() => expect(api.getRemoteProfiles).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Build box from server')).toBeTruthy()
    expect(screen.queryByText('Build box two')).toBeNull()
    expect(saveButton().disabled).toBe(true)
  })

  it('shows a rejected save as uncertain, keeps staged changes and offers Refresh profiles', async () => {
    await renderReady([opencodeProfile()])
    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Changed' } })
    fireEvent.click(applyButton())

    api.setRemoteProfiles.mockRejectedValueOnce(new Error('disk full'))
    fireEvent.click(saveButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe(label('harnesses.remote.saveUncertain'))
    expect(screen.getByText('Changed')).toBeTruthy()
    expect(screen.queryByText(label('harnesses.remote.saved'))).toBeNull()
    expect(saveButton().disabled).toBe(true)
    expect(refreshButton().disabled).toBe(false)

    fireEvent.click(saveButton())
    expect(api.setRemoteProfiles).toHaveBeenCalledTimes(1)
  })

  it('keeps staged edits across Refresh profiles and explains that saving replaces the list', async () => {
    await renderReady([opencodeProfile()])
    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Changed' } })
    fireEvent.click(applyButton())
    api.setRemoteProfiles.mockRejectedValueOnce(new Error('disk full'))
    fireEvent.click(saveButton())
    await screen.findByText(label('harnesses.remote.saveUncertain'))

    const pending = deferred<RemoteProfilesState>()
    api.getRemoteProfiles.mockReturnValueOnce(pending.promise)
    fireEvent.click(refreshButton())
    await waitFor(() => expect(api.getRemoteProfiles).toHaveBeenCalledTimes(2))
    expect(refreshButton().getAttribute('aria-busy')).toBe('true')
    expect(refreshButton().disabled).toBe(true)
    expect(addButton().disabled).toBe(true)
    expect(saveButton().disabled).toBe(true)

    await act(async () => {
      pending.resolve({
        profiles: [opencodeProfile({ name: 'Server name' })],
        credentials: {}
      })
    })

    expect(await screen.findByText(label('harnesses.remote.reconcile'))).toBeTruthy()
    expect(screen.getByText('Changed')).toBeTruthy()
    expect(screen.queryByText('Server name')).toBeNull()
    expect(screen.queryByText(label('harnesses.remote.saveUncertain'))).toBeNull()
    expect(screen.queryByRole('button', { name: label('harnesses.remote.refresh') })).toBeNull()
    expect(saveButton().disabled).toBe(false)
  })

  it('reports a failed refresh with Retry while the uncertain save stays visible', async () => {
    await renderReady([opencodeProfile()])
    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Changed' } })
    fireEvent.click(applyButton())
    api.setRemoteProfiles.mockRejectedValueOnce(new Error('disk full'))
    fireEvent.click(saveButton())
    await screen.findByText(label('harnesses.remote.saveUncertain'))

    api.getRemoteProfiles.mockRejectedValueOnce(new Error('still offline'))
    fireEvent.click(refreshButton())
    await screen.findByText(label('harnesses.remote.refreshError'))
    expect(screen.getByText(label('harnesses.remote.saveUncertain'))).toBeTruthy()
    expect(api.getRemoteProfiles).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: label('harnesses.remote.refresh') })).toBeNull()
    expect(screen.queryByText(/still offline/)).toBeNull()

    api.getRemoteProfiles.mockResolvedValueOnce({
      profiles: [opencodeProfile({ name: 'Server name' })],
      credentials: {}
    })
    fireEvent.click(retryButton())
    await screen.findByText(label('harnesses.remote.reconcile'))
    expect(screen.queryByText(label('harnesses.remote.refreshError'))).toBeNull()
    expect(screen.queryByText(label('harnesses.remote.saveUncertain'))).toBeNull()
    expect(screen.getByText('Changed')).toBeTruthy()
  })

  it('keeps a long unbroken profile name and its row actions inside the container', async () => {
    const longName = 'A'.repeat(80)
    await renderReady([opencodeProfile({ name: longName })])
    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(row.className).toContain('@[480px]/remote:flex-row')
    expect((row.children[0] as HTMLElement).className).toContain('min-w-0')
    expect(screen.getByText(longName).className).toContain('break-words')
    expect(within(row).getByText(label('harnesses.remote.openCode')).className).toContain(
      'break-words'
    )
    expect(addButton().parentElement?.className).toContain('@[480px]/remote:flex-row')

    const edit = editButton(longName)
    expect(edit.textContent).toBe(label('harnesses.remote.edit', { name: longName }))
    expect(edit.className).toContain('whitespace-normal')
    expect(edit.className).toContain('wrap-anywhere')
    expect(edit.className).toContain('max-w-full')
    expect(edit.className).toContain('min-w-0')
    expect(edit.className).toContain('shrink')
    const editLabel = edit.firstElementChild as HTMLElement
    expect(editLabel.tagName).toBe('SPAN')
    expect(editLabel.className).toBe('min-w-0')
    expect(editLabel.textContent).toBe(label('harnesses.remote.edit', { name: longName }))

    const remove = removeButton(longName)
    expect(remove.className).toContain('whitespace-normal')
    expect(remove.className).toContain('wrap-anywhere')
    expect(remove.className).toContain('max-w-full')
    const removeLabel = remove.firstElementChild as HTMLElement
    expect(removeLabel.tagName).toBe('SPAN')
    expect(removeLabel.className).toBe('min-w-0')
    expect(removeLabel.textContent).toBe(label('harnesses.remote.remove', { name: longName }))
  })
})

describe('RemoteParticipantsSettings credential', () => {
  it('shows the credential block only for a saved profile with a clean draft', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' }), a2aProfile({ auth: 'bearer' })], {
      box: NOT_CONFIGURED,
      eve: NOT_CONFIGURED
    })

    fireEvent.click(editButton('Build box'))
    expect(screen.getByText(label('harnesses.remote.credentialImmediate'))).toBeTruthy()
    expect(within(editorForm()).getByText(label('harnesses.remote.credentialMissing'))).toBeTruthy()
    expect(secretInput('password').value).toBe('')
    expect(screen.getByText(label('harnesses.remote.authRequired'))).toBeTruthy()

    fireEvent.change(field('name'), { target: { value: 'Build box edited' } })
    expect(screen.getByText(label('harnesses.remote.credentialSaveFirst'))).toBeTruthy()
    expect(screen.queryByLabelText(label('harnesses.remote.password'))).toBeNull()

    fireEvent.change(field('name'), { target: { value: 'Build box' } })
    expect(secretInput('password')).toBeTruthy()
    fireEvent.click(cancelEditButton())

    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Staged' } })
    fireEvent.click(applyButton())

    fireEvent.click(editButton('Eve'))
    expect(screen.getByText(label('harnesses.remote.credentialSaveFirst'))).toBeTruthy()
    expect(screen.queryByLabelText(label('harnesses.remote.token'))).toBeNull()
  })

  it('shows the save-first hint for a new draft even when it needs a credential', async () => {
    const user = userEvent.setup()
    await renderReady([opencodeProfile({ auth: 'basic' })], { box: NOT_CONFIGURED })
    fireEvent.click(addButton())

    expect(screen.getByText(label('harnesses.remote.credentialSaveFirst'))).toBeTruthy()
    expect(screen.queryByLabelText(label('harnesses.remote.password'))).toBeNull()

    await chooseOption(user, authSelect(), label('harnesses.remote.authBasic'))
    expect(screen.getByText(label('harnesses.remote.authRequired'))).toBeTruthy()
    expect(screen.getByText(label('harnesses.remote.credentialSaveFirst'))).toBeTruthy()
    expect(screen.queryByLabelText(label('harnesses.remote.password'))).toBeNull()

    fireEvent.click(cancelEditButton())
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
    expect(editButton('Build box')).toBeTruthy()
  })

  it('shows an unknown credential status instead of not configured when the status is missing', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' })], {})
    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(within(row).getByText(label('harnesses.remote.credentialUnknown'))).toBeTruthy()
    expect(within(row).queryByText(label('harnesses.remote.credentialMissing'))).toBeNull()

    fireEvent.click(editButton('Build box'))
    expect(within(editorForm()).getByText(label('harnesses.remote.credentialUnknown'))).toBeTruthy()
    expect(within(editorForm()).queryByText(label('harnesses.remote.credentialMissing'))).toBeNull()
  })

  it('sets, replaces and clears the credential with exact untrimmed values and pending locks', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' })], { box: NOT_CONFIGURED })
    fireEvent.click(editButton('Build box'))

    const input = secretInput('password')
    expect(input.type).toBe('password')
    expect(input.getAttribute('autocomplete')).toBe('new-password')
    expect(input.getAttribute('spellcheck')).toBe('false')
    expect(input.value).toBe('')
    expect(
      within(editorForm()).queryByRole('button', { name: label('harnesses.remote.clearPassword') })
    ).toBeNull()

    fireEvent.change(input, { target: { value: '  s3cret  ' } })
    const pendingSet = deferred<RemoteProfileCredentialState>()
    api.setRemoteProfileCredential.mockReturnValueOnce(pendingSet.promise)
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    await waitFor(() => expect(api.setRemoteProfileCredential).toHaveBeenCalledTimes(1))
    expect(api.setRemoteProfileCredential).toHaveBeenLastCalledWith({
      profileId: 'box',
      value: '  s3cret  '
    })

    const setting = screen.getByRole('button', {
      name: label('harnesses.remote.settingCredential')
    }) as HTMLButtonElement
    expect(setting.disabled).toBe(true)
    expect(setting.getAttribute('aria-busy')).toBe('true')
    expect(secretInput('password').disabled).toBe(true)
    expect(applyButton().disabled).toBe(true)
    expect(cancelEditButton().disabled).toBe(true)
    expect(addButton().disabled).toBe(true)
    expect(saveButton().disabled).toBe(true)

    await act(async () => {
      pendingSet.resolve(CONFIGURED)
    })
    await screen.findByText(label('harnesses.remote.credentialSet'))
    expect(secretInput('password').value).toBe('')
    expect(secretInput('password').disabled).toBe(false)
    expect(
      within(editorForm()).getByText(label('harnesses.remote.credentialPersisted'))
    ).toBeTruthy()
    expect(screen.queryByText(label('harnesses.remote.authRequired'))).toBeNull()
    expect(
      screen.getByRole('button', { name: label('harnesses.remote.clearPassword') })
    ).toBeTruthy()

    fireEvent.change(secretInput('password'), { target: { value: 'updated' } })
    api.setRemoteProfileCredential.mockResolvedValueOnce({ configured: true, persisted: false })
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    await waitFor(() =>
      expect(api.setRemoteProfileCredential).toHaveBeenLastCalledWith({
        profileId: 'box',
        value: 'updated'
      })
    )
    expect(
      await within(editorForm()).findByText(label('harnesses.remote.credentialSession'))
    ).toBeTruthy()

    const pendingClear = deferred<RemoteProfileCredentialState>()
    api.setRemoteProfileCredential.mockReturnValueOnce(pendingClear.promise)
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.clearPassword') }))
    await waitFor(() =>
      expect(api.setRemoteProfileCredential).toHaveBeenLastCalledWith({
        profileId: 'box',
        value: null
      })
    )
    const clearing = screen.getByRole('button', {
      name: label('harnesses.remote.clearingCredential')
    }) as HTMLButtonElement
    expect(clearing.disabled).toBe(true)
    expect(clearing.getAttribute('aria-busy')).toBe('true')

    await act(async () => {
      pendingClear.resolve(NOT_CONFIGURED)
    })
    await screen.findByText(label('harnesses.remote.credentialCleared'))
    expect(within(editorForm()).getByText(label('harnesses.remote.credentialMissing'))).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: label('harnesses.remote.clearPassword') })
    ).toBeNull()
  })

  it('manages the A2A bearer token through the editor with the token controls', async () => {
    await renderReady([a2aProfile({ auth: 'bearer' })], { eve: NOT_CONFIGURED })
    fireEvent.click(editButton('Eve'))

    const input = secretInput('token')
    expect(input.type).toBe('password')
    expect(input.value).toBe('')

    fireEvent.change(input, { target: { value: 'agent-token' } })
    api.setRemoteProfileCredential.mockResolvedValueOnce(CONFIGURED)
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setToken') }))
    await waitFor(() =>
      expect(api.setRemoteProfileCredential).toHaveBeenLastCalledWith({
        profileId: 'eve',
        value: 'agent-token'
      })
    )
    await screen.findByText(label('harnesses.remote.credentialSet'))
    expect(secretInput('token').value).toBe('')
    const clear = await within(editorForm()).findByRole('button', {
      name: label('harnesses.remote.clearToken')
    })
    expect(
      within(editorForm()).getByText(label('harnesses.remote.credentialPersisted'))
    ).toBeTruthy()

    fireEvent.click(clear)
    await waitFor(() =>
      expect(api.setRemoteProfileCredential).toHaveBeenLastCalledWith({
        profileId: 'eve',
        value: null
      })
    )
    await screen.findByText(label('harnesses.remote.credentialCleared'))
    expect(
      within(editorForm()).queryByRole('button', { name: label('harnesses.remote.clearToken') })
    ).toBeNull()
    expect(within(editorForm()).getByText(label('harnesses.remote.credentialMissing'))).toBeTruthy()
  })

  it('blocks an empty or over-long credential and accepts exactly 4096 characters', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' })], { box: NOT_CONFIGURED })
    fireEvent.click(editButton('Build box'))

    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    await waitFor(() =>
      expect(errorText(secretInput('password'))).toBe(label('harnesses.remote.credentialInvalid'))
    )
    expect(api.setRemoteProfileCredential).not.toHaveBeenCalled()

    const longest = 'a'.repeat(4096)
    api.setRemoteProfileCredential.mockResolvedValueOnce(CONFIGURED)
    fireEvent.change(secretInput('password'), { target: { value: longest } })
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    await waitFor(() =>
      expect(api.setRemoteProfileCredential).toHaveBeenLastCalledWith({
        profileId: 'box',
        value: longest
      })
    )
    await waitFor(() => expect(errorText(secretInput('password'))).toBeNull())

    fireEvent.change(secretInput('password'), { target: { value: `${longest}b` } })
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    await waitFor(() => expect(secretInput('password').value).toBe(''))
    expect(api.setRemoteProfileCredential).toHaveBeenCalledTimes(1)
    expect(errorText(secretInput('password'))).toBe(label('harnesses.remote.credentialInvalid'))
  })

  it('clears the typed credential and shows a localized error on a failed write', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' })], { box: NOT_CONFIGURED })
    fireEvent.click(editButton('Build box'))
    fireEvent.change(secretInput('password'), { target: { value: 'hunter2' } })
    api.setRemoteProfileCredential.mockRejectedValueOnce(new Error('keychain locked hunter2'))

    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    await waitFor(() =>
      expect(errorText(secretInput('password'))).toBe(label('harnesses.remote.credentialError'))
    )
    expect(secretInput('password').value).toBe('')
    expect(screen.queryByText(/keychain locked/)).toBeNull()
    expect(screen.queryByText(/hunter2/)).toBeNull()
    expect(screen.queryByText(label('harnesses.remote.credentialSet'))).toBeNull()
    expect(within(editorForm()).getByText(label('harnesses.remote.credentialMissing'))).toBeTruthy()

    expect(refreshButton().disabled).toBe(true)
    fireEvent.click(cancelEditButton())
    await waitFor(() => expect(refreshButton().disabled).toBe(false))

    api.getRemoteProfiles.mockResolvedValueOnce({
      profiles: [opencodeProfile({ auth: 'basic' })],
      credentials: { box: CONFIGURED }
    })
    fireEvent.click(refreshButton())
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: label('harnesses.remote.refresh') })).toBeNull()
    )
    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(within(row).getByText(label('harnesses.remote.credentialPersisted'))).toBeTruthy()
  })

  it('discards a typed secret on cancel, on reopening and on unmount', async () => {
    const view = await renderReady([opencodeProfile({ auth: 'basic' })], { box: NOT_CONFIGURED })
    fireEvent.click(editButton('Build box'))
    fireEvent.change(secretInput('password'), { target: { value: 'typed-only' } })
    expect(secretInput('password').value).toBe('typed-only')
    fireEvent.click(cancelEditButton())

    fireEvent.click(editButton('Build box'))
    expect(secretInput('password').value).toBe('')
    fireEvent.change(secretInput('password'), { target: { value: 'second-typing' } })
    view.unmount()

    api.getRemoteProfiles.mockResolvedValueOnce({
      profiles: [opencodeProfile({ auth: 'basic' })],
      credentials: { box: NOT_CONFIGURED }
    })
    render(<RemoteParticipantsSettings />)
    await waitFor(() => expect(screen.queryByText(label('harnesses.remote.loading'))).toBeNull())
    fireEvent.click(editButton('Build box'))
    expect(secretInput('password').value).toBe('')
    expect(api.setRemoteProfileCredential).not.toHaveBeenCalled()
  })

  it('keeps a completed credential write when Cancel changes reverts the staged list', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' })], { box: NOT_CONFIGURED })
    fireEvent.click(editButton('Build box'))
    fireEvent.change(secretInput('password'), { target: { value: 'kept' } })
    api.setRemoteProfileCredential.mockResolvedValueOnce(CONFIGURED)
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.remote.setPassword') }))
    await screen.findByText(label('harnesses.remote.credentialSet'))

    fireEvent.change(field('name'), { target: { value: 'Renamed' } })
    fireEvent.click(applyButton())
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    fireEvent.click(cancelChangesButton())

    await waitFor(() => expect(editButton('Build box')).toBeTruthy())
    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(within(row).getByText(label('harnesses.remote.credentialPersisted'))).toBeTruthy()
    expect(row.textContent).not.toContain('Renamed')
    expect(saveButton().disabled).toBe(true)
    expect(api.setRemoteProfileCredential).toHaveBeenCalledTimes(1)
    expect(api.setRemoteProfileCredential).not.toHaveBeenCalledWith({
      profileId: 'box',
      value: null
    })

    fireEvent.click(editButton('Build box'))
    expect(screen.getByText(label('harnesses.remote.credentialImmediate'))).toBeTruthy()
    expect(secretInput('password').value).toBe('')
    expect(
      within(editorForm()).getByText(label('harnesses.remote.credentialPersisted'))
    ).toBeTruthy()
  })

  it('marks credential status unknown when the post-save reload fails and Retry recovers', async () => {
    await renderReady([opencodeProfile({ auth: 'basic' })], { box: CONFIGURED })
    fireEvent.click(editButton('Build box'))
    fireEvent.change(field('name'), { target: { value: 'Renamed' } })
    fireEvent.click(applyButton())

    const returned = [opencodeProfile({ auth: 'basic', name: 'Renamed' })]
    api.setRemoteProfiles.mockResolvedValueOnce(returned)
    api.getRemoteProfiles.mockRejectedValueOnce(new Error('secret store offline'))
    fireEvent.click(saveButton())

    await screen.findByText(label('harnesses.remote.refreshError'))
    expect(await screen.findByText(label('harnesses.remote.saved'))).toBeTruthy()
    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(within(row).getByText(label('harnesses.remote.credentialUnknown'))).toBeTruthy()
    expect(within(row).queryByText(label('harnesses.remote.credentialPersisted'))).toBeNull()
    expect(screen.queryByText(/secret store offline/)).toBeNull()

    api.getRemoteProfiles.mockResolvedValueOnce({
      profiles: returned,
      credentials: { box: CONFIGURED }
    })
    fireEvent.click(retryButton())
    await waitFor(() =>
      expect(screen.queryByText(label('harnesses.remote.refreshError'))).toBeNull()
    )
    expect(
      within(screen.getAllByRole('listitem')[0] as HTMLElement).getByText(
        label('harnesses.remote.credentialPersisted')
      )
    ).toBeTruthy()
  })

  it('warns before save that a removal, endpoint or card path change deletes the credential', async () => {
    const user = userEvent.setup()
    await renderReady([opencodeProfile(), a2aProfile({ auth: 'bearer' })], {
      box: CONFIGURED,
      eve: CONFIGURED
    })
    expect(screen.queryByText(label('harnesses.remote.credentialDrop'))).toBeNull()

    fireEvent.click(removeButton('Build box'))
    expect(await screen.findByText(label('harnesses.remote.credentialDrop'))).toBeTruthy()
    fireEvent.click(cancelChangesButton())
    await waitFor(() =>
      expect(screen.queryByText(label('harnesses.remote.credentialDrop'))).toBeNull()
    )

    fireEvent.click(editButton('Eve'))
    fireEvent.change(field('baseUrl'), { target: { value: 'https://agent.example/v2' } })
    fireEvent.click(applyButton())
    expect(await screen.findByText(label('harnesses.remote.credentialDrop'))).toBeTruthy()
    fireEvent.click(cancelChangesButton())
    await waitFor(() =>
      expect(screen.queryByText(label('harnesses.remote.credentialDrop'))).toBeNull()
    )

    fireEvent.click(editButton('Eve'))
    fireEvent.change(field('cardPath'), { target: { value: '/a2a/other.json' } })
    fireEvent.click(applyButton())
    expect(await screen.findByText(label('harnesses.remote.credentialDrop'))).toBeTruthy()
    fireEvent.click(cancelChangesButton())
    await waitFor(() =>
      expect(screen.queryByText(label('harnesses.remote.credentialDrop'))).toBeNull()
    )

    fireEvent.click(editButton('Eve'))
    fireEvent.change(field('baseUrl'), { target: { value: 'https://agent.example/' } })
    fireEvent.click(applyButton())
    await waitFor(() => expect(screen.queryByRole('heading', { level: 3 })).toBeNull())
    expect(saveButton().disabled).toBe(true)
    expect(screen.queryByText(label('harnesses.remote.credentialDrop'))).toBeNull()

    fireEvent.click(editButton('Eve'))
    await chooseOption(user, authSelect(), label('harnesses.remote.authNone'))
    fireEvent.click(applyButton())
    await waitFor(() => expect(saveButton().disabled).toBe(false))
    expect(screen.queryByText(label('harnesses.remote.credentialDrop'))).toBeNull()
  })
})
