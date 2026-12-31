// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import type { AcpProfile } from '../../../../shared/harness'
import { AcpProfilesSettings } from './acp-profiles-settings'

function profile(patch: Partial<AcpProfile> = {}): AcpProfile {
  return {
    id: 'agy',
    name: 'Antigravity',
    command: 'agy',
    args: ['acp'],
    env: {},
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
  getAcpProfiles: ReturnType<typeof vi.fn>
  setAcpProfiles: ReturnType<typeof vi.fn>
} {
  const api = {
    getAcpProfiles: vi.fn(async () => [] as AcpProfile[]),
    setAcpProfiles: vi.fn(async (input: { profiles: AcpProfile[] }) => input.profiles)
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

async function renderReady(profiles: AcpProfile[] = []): Promise<void> {
  api.getAcpProfiles.mockResolvedValueOnce(profiles)
  render(<AcpProfilesSettings />)
  await waitFor(() => expect(screen.queryByText(label('harnesses.acp.loading'))).toBeNull())
}

function field(name: 'name' | 'id' | 'command' | 'args' | 'env'): HTMLInputElement {
  return screen.getByLabelText(label(`harnesses.acp.${name}`)) as HTMLInputElement
}

function retryButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('settings.updates.retry') }) as HTMLButtonElement
}

function addButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('harnesses.acp.add') }) as HTMLButtonElement
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.acp.save')
  }) as HTMLButtonElement
}

function applyButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('harnesses.acp.apply') }) as HTMLButtonElement
}

function editButton(name: string): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('harnesses.acp.edit', { name })
  }) as HTMLButtonElement
}

describe('AcpProfilesSettings loading states', () => {
  it('shows a loading status, then the empty state with Add', async () => {
    const pending = deferred<AcpProfile[]>()
    api.getAcpProfiles.mockReturnValueOnce(pending.promise)
    const { container } = render(<AcpProfilesSettings />)

    expect(screen.getByRole('region', { name: label('harnesses.acp.title') })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(label('harnesses.acp.loading'))
    expect(screen.queryByRole('button', { name: label('harnesses.acp.add') })).toBeNull()
    expect(container.querySelector('[class*="@container/acp"]')).toBeTruthy()

    pending.resolve([])
    await screen.findByText(label('harnesses.acp.empty'))
    expect(container.querySelector('[class*="@[480px]/acp:flex-row"]')).toBeTruthy()
    expect(addButton()).toBeTruthy()
    expect(addButton().disabled).toBe(false)
    expect(saveButton().disabled).toBe(true)
  })

  it('shows a load failure alert with Retry focus handoff', async () => {
    api.getAcpProfiles.mockRejectedValueOnce(new Error('disk unavailable'))
    render(<AcpProfilesSettings />)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('harnesses.acp.loadError'))
    expect(alert.textContent).toContain('disk unavailable')
    expect(screen.queryByLabelText(label('harnesses.acp.name'))).toBeNull()

    const pending = deferred<AcpProfile[]>()
    api.getAcpProfiles.mockReturnValueOnce(pending.promise)
    fireEvent.click(retryButton())
    await waitFor(() => expect(api.getAcpProfiles).toHaveBeenCalledTimes(2))
    const statusHost = screen.getByRole('status').parentElement as HTMLElement
    expect(statusHost.tabIndex).toBe(-1)
    await waitFor(() => expect(document.activeElement).toBe(statusHost))

    pending.resolve([])
    await screen.findByText(label('harnesses.acp.empty'))
    expect(document.activeElement).toBe(statusHost)
  })
})

describe('AcpProfilesSettings editor', () => {
  it('opens a blank editor with first-field focus, validates and applies locally', async () => {
    await renderReady([])
    fireEvent.click(addButton())

    expect(screen.getByRole('heading', { name: label('harnesses.acp.newProfile') })).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(field('name')))
    expect(screen.getByText(label('harnesses.acp.argsFormat'))).toBeTruthy()
    expect(screen.getByText(label('harnesses.acp.envFormat'))).toBeTruthy()

    fireEvent.click(applyButton())
    const nameInput = field('name')
    expect(nameInput.getAttribute('aria-invalid')).toBe('true')
    const nameError = document.getElementById(nameInput.getAttribute('aria-describedby') ?? '')
    expect(nameError?.textContent).toBe(label('harnesses.acp.nameError'))
    expect(field('id').getAttribute('aria-invalid')).toBe('true')
    expect(field('command').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(3)

    fireEvent.change(nameInput, { target: { value: 'Agent One' } })
    fireEvent.change(field('id'), { target: { value: 'agent-one' } })
    fireEvent.change(field('command'), { target: { value: 'agent --acp' } })
    fireEvent.click(applyButton())

    expect(screen.queryByRole('heading', { name: label('harnesses.acp.newProfile') })).toBeNull()
    const rowEdit = editButton('Agent One')
    await waitFor(() => expect(document.activeElement).toBe(rowEdit))
    expect(screen.getByText('agent-one')).toBeTruthy()
    expect(saveButton().disabled).toBe(false)
    expect(api.setAcpProfiles).not.toHaveBeenCalled()
  })

  it('rejects a duplicate id after trimming and keeps the editor open', async () => {
    await renderReady([profile()])
    fireEvent.click(addButton())
    fireEvent.change(field('name'), { target: { value: 'Other' } })
    fireEvent.change(field('id'), { target: { value: '  agy  ' } })
    fireEvent.change(field('command'), { target: { value: 'other --acp' } })
    fireEvent.click(applyButton())

    const idInput = field('id')
    expect(idInput.getAttribute('aria-invalid')).toBe('true')
    const idError = document.getElementById(idInput.getAttribute('aria-describedby') ?? '')
    expect(idError?.textContent).toBe(label('harnesses.acp.idDuplicate'))
    expect(screen.getByRole('heading', { name: label('harnesses.acp.newProfile') })).toBeTruthy()
    expect(screen.getAllByText('Antigravity')).toHaveLength(1)
  })

  it('edits a copy, cancels back to the row action and saves the exact list', async () => {
    await renderReady([profile()])
    fireEvent.click(editButton('Antigravity'))
    expect(screen.getByRole('heading', { name: label('harnesses.acp.editProfile') })).toBeTruthy()
    expect(field('name').value).toBe('Antigravity')
    expect(field('id').value).toBe('agy')
    expect(JSON.parse(field('args').value)).toEqual(['acp'])
    expect(JSON.parse(field('env').value)).toEqual({})

    fireEvent.change(field('name'), { target: { value: 'Discarded' } })
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.acp.cancelEdit') }))
    await waitFor(() => expect(document.activeElement).toBe(editButton('Antigravity')))
    expect(screen.queryByText('Discarded')).toBeNull()

    fireEvent.click(editButton('Antigravity'))
    fireEvent.change(field('name'), { target: { value: 'Antigravity CLI' } })
    fireEvent.click(applyButton())
    expect(editButton('Antigravity CLI')).toBeTruthy()
    expect(api.setAcpProfiles).not.toHaveBeenCalled()

    const pending = deferred<AcpProfile[]>()
    api.setAcpProfiles.mockReturnValueOnce(pending.promise)
    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setAcpProfiles).toHaveBeenCalledTimes(1))
    expect(api.setAcpProfiles).toHaveBeenCalledWith({
      profiles: [profile({ name: 'Antigravity CLI' })]
    })
    const saving = screen.getByRole('button', {
      name: label('harnesses.acp.saving')
    }) as HTMLButtonElement
    expect(saving.disabled).toBe(true)
    expect(saving.getAttribute('aria-busy')).toBe('true')
    expect(addButton().disabled).toBe(true)
    expect(
      (
        screen.getByRole('button', {
          name: label('harnesses.acp.cancelChanges')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)

    const returned = [profile({ name: 'Antigravity CLI', args: ['acp', '--stdio'] })]
    pending.resolve(returned)
    const announcement = await screen.findByText(label('harnesses.acp.saved'))
    expect(announcement.getAttribute('aria-live')).toBe('polite')
    expect(await screen.findByText('Antigravity CLI')).toBeTruthy()
    expect(saveButton().disabled).toBe(true)
  })

  it('retains changes on save failure, then Cancel changes restores the baseline', async () => {
    await renderReady([profile()])
    fireEvent.click(editButton('Antigravity'))
    fireEvent.change(field('name'), { target: { value: 'Changed' } })
    fireEvent.click(applyButton())

    api.setAcpProfiles.mockRejectedValueOnce(new Error('permission denied'))
    fireEvent.click(saveButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('harnesses.acp.saveError'))
    expect(alert.textContent).toContain('permission denied')
    expect(screen.getByText('Changed')).toBeTruthy()
    expect(saveButton().disabled).toBe(false)
    expect(screen.queryByText(label('harnesses.acp.saved'))).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: label('harnesses.acp.cancelChanges') }))
    expect(screen.getByText('Antigravity')).toBeTruthy()
    expect(screen.queryByText('Changed')).toBeNull()
    expect(saveButton().disabled).toBe(true)
  })

  it('removes profiles with row or Add focus and saves an empty list', async () => {
    await renderReady([profile(), profile({ id: 'second', name: 'Second', command: 'second' })])
    const list = screen.getByRole('list')

    fireEvent.click(
      within(list).getByRole('button', {
        name: label('harnesses.acp.remove', { name: 'Antigravity' })
      })
    )
    await waitFor(() => expect(document.activeElement).toBe(addButton()))
    expect(screen.queryByText('Antigravity')).toBeNull()

    fireEvent.click(
      screen.getByRole('button', { name: label('harnesses.acp.remove', { name: 'Second' }) })
    )
    await waitFor(() => expect(document.activeElement).toBe(addButton()))
    expect(screen.getByText(label('harnesses.acp.empty'))).toBeTruthy()
    expect(saveButton().disabled).toBe(false)

    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setAcpProfiles).toHaveBeenCalledWith({ profiles: [] }))
  })

  it('keeps a long unbroken profile name inside the row actions', async () => {
    const longName = 'A'.repeat(80)
    await renderReady([profile({ name: longName })])
    const row = screen.getAllByRole('listitem')[0] as HTMLElement
    expect(row.className).toContain('@[480px]/acp:flex-row')
    expect((row.children[0] as HTMLElement).className).toContain('min-w-0')
    expect(screen.getByText(longName).className).toContain('break-words')
    const edit = editButton(longName)
    expect(edit.textContent).toBe(label('harnesses.acp.edit', { name: longName }))
    expect(edit.className).toContain('whitespace-normal')
    expect(edit.className).toContain('wrap-anywhere')
    expect(edit.className).toContain('max-w-full')
    expect(edit.className).toContain('min-w-0')
    expect(edit.className).toContain('shrink')
    const editLabel = edit.firstElementChild as HTMLElement
    expect(editLabel.tagName).toBe('SPAN')
    expect(editLabel.className).toBe('min-w-0')
    expect(editLabel.textContent).toBe(label('harnesses.acp.edit', { name: longName }))
    const remove = screen.getByRole('button', {
      name: label('harnesses.acp.remove', { name: longName })
    })
    expect(remove.className).toContain('whitespace-normal')
    expect(remove.className).toContain('wrap-anywhere')
    expect(remove.className).toContain('max-w-full')
    const removeLabel = remove.firstElementChild as HTMLElement
    expect(removeLabel.tagName).toBe('SPAN')
    expect(removeLabel.className).toBe('min-w-0')
    expect(removeLabel.textContent).toBe(label('harnesses.acp.remove', { name: longName }))
  })

  it('preserves an own __proto__ environment entry through Apply and Save', async () => {
    await renderReady([profile()])
    fireEvent.click(editButton('Antigravity'))
    fireEvent.change(field('env'), {
      target: { value: '{"__proto__":"value","OK":"yes"}' }
    })
    fireEvent.click(applyButton())

    fireEvent.click(editButton('Antigravity'))
    const appliedEnv = JSON.parse(field('env').value) as Record<string, string>
    expect(Object.hasOwn(appliedEnv, '__proto__')).toBe(true)
    expect(appliedEnv['__proto__']).toBe('value')
    expect(appliedEnv.OK).toBe('yes')
    fireEvent.click(screen.getByRole('button', { name: label('harnesses.acp.cancelEdit') }))

    fireEvent.click(saveButton())
    await waitFor(() => expect(api.setAcpProfiles).toHaveBeenCalledTimes(1))
    const saved = api.setAcpProfiles.mock.calls[0]?.[0]?.profiles as AcpProfile[]
    expect(saved).toHaveLength(1)
    const savedEnv = saved[0]?.env as Record<string, string>
    expect(Object.hasOwn(savedEnv, '__proto__')).toBe(true)
    expect(savedEnv['__proto__']).toBe('value')
    expect(savedEnv.OK).toBe('yes')
    expect(Object.getPrototypeOf(savedEnv)).toBe(Object.prototype)
  })
})
