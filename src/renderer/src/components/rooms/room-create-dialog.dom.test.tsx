// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { CODE_ROOM_PROFILE, snapshotRoomProfile } from '../../../../shared/harness/profiles'
import type {
  CreateRoomInput,
  PostRoomMessageResult,
  Room,
  RoomAdapterInfo,
  RoomSnapshot
} from '../../../../shared/harness/room'
import type { RuntimeCapabilities } from '../../../../shared/harness/runtime'
import type { Task } from '../../../../shared/harness/domain'
import type { Project } from '../../../../shared/project-types'
import type { CreateProjectInput } from '../../../../shared/project-contracts'
import { useAppStore } from '@/stores/app-store'
import { useProjectStore } from '@/stores/project-store'
import { stopRoomsStore, useRoomsStore } from '@/stores/rooms-store'
import { RoomCreateDialog } from './room-create-dialog'

const BASE_CAPABILITIES: RuntimeCapabilities = {
  steer: true,
  queue: true,
  approvals: true,
  questions: true,
  resume: true,
  modelSelection: false,
  reasoningEffort: false,
  fastMode: false,
  modes: [],
  configOptions: {},
  compact: true,
  fork: true,
  diff: true,
  streaming: 'token',
  sandbox: 'host'
}

function adapter(
  id: string,
  capabilities: Partial<RuntimeCapabilities> = {},
  models?: RoomAdapterInfo['models']
): RoomAdapterInfo {
  return {
    id,
    capabilities: { ...BASE_CAPABILITIES, ...capabilities },
    ...(models ? { models } : {})
  }
}

const OPENCODE_ADAPTER = adapter('opencode', { modelSelection: true })
const CODEX_ADAPTER = adapter(
  'codex',
  { modelSelection: true, reasoningEffort: true, fastMode: true },
  [
    {
      id: 'gpt-5',
      name: 'GPT-5',
      reasoningEfforts: ['low', 'high'],
      defaultReasoningEffort: 'low',
      serviceTiers: [{ id: 'priority', name: 'Fast' }]
    },
    {
      id: 'gpt-5-mini',
      name: 'GPT-5 mini',
      reasoningEfforts: ['low'],
      serviceTiers: [{ id: 'standard', name: 'Standard' }]
    }
  ]
)
const FAKE_ADAPTER = adapter('fake', { fastMode: true })
const ACP_NAMED_ADAPTER: RoomAdapterInfo = {
  ...adapter('acp:agy'),
  name: ' Antigravity CLI '
}
const ACP_BLANK_ADAPTER: RoomAdapterInfo = {
  ...adapter('acp:blank'),
  name: '   '
}

const initialAppState = useAppStore.getState()
const initialRoomsState = useRoomsStore.getState()
const initialProjectState = useProjectStore.getState()

function project(id = 'project-1', patch: Partial<Project> = {}): Project {
  return {
    id,
    name: `Project ${id}`,
    folder: `/repo/${id}`,
    brief: '',
    participants: [],
    createdAt: 1,
    updatedAt: 1,
    ...patch
  }
}

function room(id = 'room-1', patch: Partial<Room> = {}): Room {
  return {
    id,
    name: `Room ${id}`,
    mode: 'peer',
    policy: snapshotRoomProfile(CODE_ROOM_PROFILE),
    workspace: { path: `/workspace/${id}`, kind: 'worktree' },
    participants: [],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1,
    ...patch
  }
}

function snapshot(roomId = 'room-1'): RoomSnapshot {
  return {
    room: room(roomId),
    participants: [],
    messages: [],
    tasks: [],
    events: []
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

interface FakeApi {
  api: {
    onRoomChanged: ReturnType<typeof vi.fn>
    listRooms: ReturnType<typeof vi.fn>
    getRoomSnapshot: ReturnType<typeof vi.fn>
    createRoom: ReturnType<typeof vi.fn>
    postRoomMessage: ReturnType<typeof vi.fn>
    cancelRoomTask: ReturnType<typeof vi.fn>
    listRoomAdapters: ReturnType<typeof vi.fn>
    respondRoom: ReturnType<typeof vi.fn>
    listProjects: ReturnType<typeof vi.fn>
    createProject: ReturnType<typeof vi.fn>
    chooseWorkspaceFolder: ReturnType<typeof vi.fn>
  }
}

function installApi(): FakeApi {
  const api = {
    onRoomChanged: vi.fn(() => () => {}),
    listRooms: vi.fn(async () => [] as Room[]),
    getRoomSnapshot: vi.fn(async (roomId: string) => snapshot(roomId)),
    createRoom: vi.fn(async (input: CreateRoomInput) => room('created', { name: input.name })),
    postRoomMessage: vi.fn(async (): Promise<PostRoomMessageResult> => ({
      messages: [],
      taskIds: []
    })),
    cancelRoomTask: vi.fn(async () => [] as Task[]),
    listRoomAdapters: vi.fn(async () => [OPENCODE_ADAPTER] as RoomAdapterInfo[]),
    respondRoom: vi.fn(async () => null),
    listProjects: vi.fn(async () => [] as Project[]),
    createProject: vi.fn(async (input: CreateProjectInput) =>
      project('created', {
        name: input.name,
        folder: input.folder ?? `/repo/${input.name}`
      })
    ),
    chooseWorkspaceFolder: vi.fn(async () => null as string | null)
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api }
}

let api: FakeApi['api']

beforeEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useProjectStore.setState(initialProjectState, true)
  useAppStore.setState({ harnessOrchestrator: true })
  api = installApi().api
  useRoomsStore.setState({ adapters: [OPENCODE_ADAPTER] })
})

afterEach(() => {
  cleanup()
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useProjectStore.setState(initialProjectState, true)
  vi.restoreAllMocks()
})

function renderDialog(onOpenChange = vi.fn()): ReturnType<typeof render> {
  return render(<RoomCreateDialog open onOpenChange={onOpenChange} />)
}

function nameInput(): HTMLInputElement {
  return screen.getByLabelText(label('rooms.create.name')) as HTMLInputElement
}

function folderSelect(): HTMLButtonElement {
  const names = [label('rooms.create.folder'), label('rooms.create.folderRequiredLabel')]
  return screen.getByRole('combobox', {
    name: (name: string) => names.includes(name)
  }) as HTMLButtonElement
}

function profileSelect(): HTMLButtonElement {
  return screen.getByRole('combobox', {
    name: label('rooms.create.profile')
  }) as HTMLButtonElement
}

async function chooseContentProfile(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await chooseOption(user, profileSelect(), label('rooms.profile.content'))
}

function browseFolderButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('rooms.create.browseFolder')
  }) as HTMLButtonElement
}

function createProjectButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('rooms.create.createProject')
  }) as HTMLButtonElement
}

function retryProjectsButton(): HTMLButtonElement {
  return screen.getByRole('button', {
    name: label('rooms.create.retryProjects')
  }) as HTMLButtonElement
}

function projectOptionLabel(name: string, path: string): string {
  return label('rooms.create.projectOption', { name, path })
}

function projectNameInput(): HTMLInputElement {
  return screen.getByLabelText(label('projects.name')) as HTMLInputElement
}

function projectSubmitButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('common.create') }) as HTMLButtonElement
}

async function chooseFolderOption(
  user: ReturnType<typeof userEvent.setup>,
  name: string
): Promise<void> {
  await chooseOption(user, folderSelect(), name)
}

async function browseTo(path: string): Promise<void> {
  api.chooseWorkspaceFolder.mockResolvedValueOnce(path)
  fireEvent.click(browseFolderButton())
  await waitFor(() =>
    expect(
      screen.getByText(label('rooms.create.folderSelected', { path }))
    ).toBeTruthy()
  )
}

function participantNameInput(number = 1): HTMLInputElement {
  return screen.getByLabelText(
    label('rooms.create.participantName', { number })
  ) as HTMLInputElement
}

function handleInput(number = 1): HTMLInputElement {
  return screen.getByLabelText(label('rooms.create.handle', { number })) as HTMLInputElement
}

function submitButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('rooms.create.submit') }) as HTMLButtonElement
}

function describedByText(input: HTMLElement): string {
  const id = input.getAttribute('aria-describedby')
  expect(id).toBeTruthy()
  return document.getElementById(id as string)?.textContent ?? ''
}

function describedByTexts(input: HTMLElement): string[] {
  const ids = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
  return ids.map((id) => document.getElementById(id)?.textContent ?? '')
}

function adapterSelect(number = 1): HTMLButtonElement {
  return screen.getByRole('combobox', {
    name: label('rooms.create.adapter', { number })
  }) as HTMLButtonElement
}

function modelSelect(number = 1): HTMLButtonElement | null {
  return screen.queryByRole('combobox', {
    name: label('rooms.create.model', { number })
  }) as HTMLButtonElement | null
}

function reasoningSelect(number = 1): HTMLButtonElement | null {
  return screen.queryByRole('combobox', {
    name: label('rooms.create.reasoning', { number })
  }) as HTMLButtonElement | null
}

function fastSwitch(number = 1): HTMLButtonElement | null {
  return screen.queryByRole('switch', {
    name: label('rooms.create.fastMode', { number })
  }) as HTMLButtonElement | null
}

async function chooseOption(
  user: ReturnType<typeof userEvent.setup>,
  trigger: HTMLButtonElement,
  name: string
): Promise<void> {
  trigger.focus()
  await user.keyboard('{ArrowDown}')
  await user.click(await screen.findByRole('option', { name }))
}

describe('RoomCreateDialog validation', () => {
  it('keeps submit disabled for an empty or whitespace name and allows zero participants', async () => {
    const user = userEvent.setup()
    renderDialog()
    await chooseContentProfile(user)
    expect(submitButton().disabled).toBe(true)

    fireEvent.change(nameInput(), { target: { value: '   ' } })
    expect(nameInput().getAttribute('aria-invalid')).toBe('true')
    expect(submitButton().disabled).toBe(true)

    fireEvent.change(nameInput(), { target: { value: 'Alpha' } })
    expect(nameInput().getAttribute('aria-invalid')).toBeNull()
    expect(submitButton().disabled).toBe(false)

    fireEvent.click(
      screen.getByRole('button', { name: label('rooms.create.removeParticipant', { number: 1 }) })
    )
    expect(screen.getByText(label('rooms.create.participantsEmpty'))).toBeTruthy()
    expect(submitButton().disabled).toBe(false)
  })

  it('shows an inline handle error and blocks submit until the handle is valid', async () => {
    const user = userEvent.setup()
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.change(nameInput(), { target: { value: 'Alpha' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    fireEvent.change(handleInput(), { target: { value: 'Bad_Handle' } })

    expect(handleInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(handleInput())).toBe(label('rooms.create.handleInvalid'))
    expect(screen.getByRole('alert').textContent).toBe(label('rooms.create.handleInvalid'))
    expect(submitButton().disabled).toBe(true)

    fireEvent.change(handleInput(), { target: { value: 'builder-1' } })
    expect(handleInput().getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('shows field-level name and folder errors with aria descriptions', async () => {
    const user = userEvent.setup()
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.blur(nameInput())
    expect(nameInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(nameInput())).toBe(label('rooms.create.nameRequired'))

    fireEvent.change(nameInput(), { target: { value: 'a'.repeat(81) } })
    expect(nameInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(nameInput())).toBe(label('rooms.create.nameTooLong'))
    expect(submitButton().disabled).toBe(true)

    fireEvent.change(nameInput(), { target: { value: 'Alpha' } })
    expect(nameInput().getAttribute('aria-invalid')).toBeNull()
    expect(nameInput().getAttribute('aria-describedby')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)

    const tooLong = '/repo/' + 'f'.repeat(1000)
    api.chooseWorkspaceFolder.mockResolvedValueOnce(tooLong)
    fireEvent.click(browseFolderButton())
    await waitFor(() => expect(folderSelect().getAttribute('aria-invalid')).toBe('true'))
    expect(describedByText(folderSelect())).toBe(label('rooms.create.folderTooLong'))
    expect(submitButton().disabled).toBe(true)

    await browseTo('/repo')
    expect(folderSelect().getAttribute('aria-invalid')).toBeNull()
    expect(folderSelect().getAttribute('aria-describedby')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('shows handle-without-name and blurred participant name errors with descriptions', async () => {
    const user = userEvent.setup()
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.change(nameInput(), { target: { value: 'Alpha' } })
    expect(submitButton().disabled).toBe(false)

    fireEvent.change(handleInput(), { target: { value: 'builder' } })
    expect(handleInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(handleInput())).toBe(
      label('rooms.create.handleNeedsName', { number: 1 })
    )
    expect(participantNameInput().getAttribute('aria-invalid')).toBeNull()
    expect(submitButton().disabled).toBe(true)

    fireEvent.blur(participantNameInput())
    expect(participantNameInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(participantNameInput())).toBe(
      label('rooms.create.participantNameRequired', { number: 1 })
    )

    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    expect(participantNameInput().getAttribute('aria-invalid')).toBeNull()
    expect(handleInput().getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('shows a participant name too-long error with a linked description', async () => {
    const user = userEvent.setup()
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.change(nameInput(), { target: { value: 'Alpha' } })
    fireEvent.change(participantNameInput(), { target: { value: 'P'.repeat(81) } })

    expect(participantNameInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(participantNameInput())).toBe(
      label('rooms.create.participantNameTooLong')
    )
    expect(submitButton().disabled).toBe(true)

    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    expect(participantNameInput().getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('treats a spaces-only participant row as blank, valid and omitted', async () => {
    const user = userEvent.setup()
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.change(nameInput(), { target: { value: 'Space room' } })
    fireEvent.change(participantNameInput(), { target: { value: '   ' } })
    expect(submitButton().disabled).toBe(false)

    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0]).toEqual({
      name: 'Space room',
      profileId: 'content',
      participants: []
    })
  })

  it('rejects a spaces-only participant name when a handle is present', async () => {
    const user = userEvent.setup()
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.change(nameInput(), { target: { value: 'Spaced' } })
    fireEvent.change(participantNameInput(), { target: { value: '   ' } })
    fireEvent.change(handleInput(), { target: { value: 'builder' } })
    expect(submitButton().disabled).toBe(true)

    fireEvent.blur(participantNameInput())
    expect(participantNameInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(participantNameInput())).toBe(
      label('rooms.create.participantNameRequired', { number: 1 })
    )
  })

  it('stops adding participants at 12 and allows adding again after a removal', () => {
    renderDialog()
    const addButton = (): HTMLButtonElement =>
      screen.getByRole('button', {
        name: label('rooms.create.addParticipant')
      }) as HTMLButtonElement

    for (let count = 1; count < 12; count += 1) fireEvent.click(addButton())

    expect(screen.getAllByLabelText(/Participant \d+ name/)).toHaveLength(12)
    expect(addButton().disabled).toBe(true)

    fireEvent.click(
      screen.getByRole('button', { name: label('rooms.create.removeParticipant', { number: 12 }) })
    )
    expect(screen.getAllByLabelText(/Participant \d+ name/)).toHaveLength(11)
    expect(addButton().disabled).toBe(false)
  })
})

describe('RoomCreateDialog pending and errors', () => {
  it('blocks dismissal and duplicate submit while create is pending', async () => {
    const user = userEvent.setup()
    const pending = deferred<Room>()
    api.createRoom.mockReturnValueOnce(pending.promise)
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Pending room' } })
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))

    const submit = screen.getByRole('button', {
      name: label('rooms.create.pending')
    }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    expect(nameInput().disabled).toBe(true)
    const cancel = screen.getByRole('button', {
      name: label('common.cancel')
    }) as HTMLButtonElement
    expect(cancel.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    const form = nameInput().closest('form') as HTMLFormElement
    fireEvent.submit(form)
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(api.createRoom).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog')).toBeTruthy()

    pending.resolve(room('created', { name: 'Pending room' }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(api.createRoom).toHaveBeenCalledTimes(1)
  })

  it('disables the profile picker while create is pending', async () => {
    const user = userEvent.setup()
    const pending = deferred<Room>()
    api.createRoom.mockReturnValueOnce(pending.promise)
    renderDialog()
    await chooseContentProfile(user)
    const profile = (): HTMLButtonElement =>
      screen.getByRole('combobox', {
        name: label('rooms.create.profile')
      }) as HTMLButtonElement

    expect(profile().disabled).toBe(false)
    fireEvent.change(nameInput(), { target: { value: 'Pending room' } })
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(profile().disabled).toBe(true)

    pending.resolve(room('created', { name: 'Pending room' }))
    await waitFor(() => expect(useRoomsStore.getState().createPending).toBe(false))
    expect(profile().disabled).toBe(false)
  })

  it('returns focus to the opener when the dialog closes', async () => {
    const onOpenChange = vi.fn()
    const view = (open: boolean): React.JSX.Element => (
      <>
        <button type="button">Open room</button>
        <RoomCreateDialog open={open} onOpenChange={onOpenChange} />
      </>
    )
    const rendered = render(view(false))
    const opener = screen.getByRole('button', { name: 'Open room' })
    opener.focus()
    expect(document.activeElement).toBe(opener)

    rendered.rerender(view(true))
    rendered.rerender(view(false))
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })

  it('creates the room, closes, selects it and does not retry create when snapshot loading fails', async () => {
    const created = room('created', { name: 'Room one' })
    api.createRoom.mockResolvedValueOnce(created)
    api.getRoomSnapshot.mockRejectedValueOnce(new Error('offline'))
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    fireEvent.change(nameInput(), { target: { value: 'Room one' } })
    await browseTo('/repo')
    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    fireEvent.change(handleInput(), { target: { value: 'builder-1' } })
    fireEvent.click(submitButton())

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(api.createRoom).toHaveBeenCalledTimes(1)
    expect(api.createRoom).toHaveBeenCalledWith({
      name: 'Room one',
      profileId: 'code',
      projectFolder: '/repo',
      participants: [{ name: 'Builder', handle: 'builder-1', adapterId: 'opencode' }]
    })
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(1)
    expect(api.getRoomSnapshot).toHaveBeenCalledWith('created')
    expect(useRoomsStore.getState().selectedRoomId).toBe('created')
    expect(useRoomsStore.getState().snapshotError).toBe(label('rooms.detailError'))
    expect(useRoomsStore.getState().createError).toBeNull()
    expect(useRoomsStore.getState().createPending).toBe(false)
    await waitFor(() => expect(nameInput().value).toBe(''))
  })

  it('shows the create error and keeps the dialog open for a retry', async () => {
    const user = userEvent.setup()
    api.createRoom.mockRejectedValueOnce(new Error('disk full'))
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Broken' } })
    fireEvent.click(submitButton())

    const alert = await screen.findByRole('alert')
    expect(
      within(alert).getByText(label('rooms.create.error', { error: 'disk full' }))
    ).toBeTruthy()
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(nameInput().disabled).toBe(false)
    expect(nameInput().value).toBe('Broken')
    expect(
      (screen.getByRole('button', { name: label('rooms.create.submit') }) as HTMLButtonElement)
        .disabled
    ).toBe(false)
    expect(api.createRoom).toHaveBeenCalledTimes(1)
  })

  it('autofocuses the room name and closes on Escape when not pending', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

    await waitFor(() => expect(document.activeElement).toBe(nameInput()))
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('keeps Tab focus inside the dialog and wraps backward from the first control', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = screen.getByRole('dialog')
    await waitFor(() => expect(document.activeElement).toBe(nameInput()))

    await user.tab({ shift: true })
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
    expect(document.activeElement).not.toBe(nameInput())
  })

  it('disables every participant control while create is pending', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [OPENCODE_ADAPTER, CODEX_ADAPTER] })
    const pending = deferred<Room>()
    api.createRoom.mockReturnValueOnce(pending.promise)
    renderDialog()
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Pending controls' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Coder' } })
    await chooseOption(user, adapterSelect(), label('rooms.adapter.codex'))
    await chooseOption(user, modelSelect()!, 'GPT-5')
    await chooseOption(user, reasoningSelect()!, 'high')
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))

    expect(participantNameInput().disabled).toBe(true)
    expect(handleInput().disabled).toBe(true)
    expect(adapterSelect().disabled).toBe(true)
    expect(modelSelect()!.disabled).toBe(true)
    expect(reasoningSelect()!.disabled).toBe(true)
    expect(fastSwitch()!.disabled).toBe(true)
    expect(
      (
        screen.getByRole('button', {
          name: label('rooms.create.removeParticipant', { number: 1 })
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)
    expect(
      (
        screen.getByRole('button', {
          name: label('rooms.create.addParticipant')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)

    pending.resolve(room('created', { name: 'Pending controls' }))
    await waitFor(() => expect(useRoomsStore.getState().createPending).toBe(false))
  })
})

describe('RoomCreateDialog adapter catalog', () => {
  it('shows loading status, keeps fields editable and allows blank participant creation', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: null, adaptersLoading: true, adaptersError: null })
    renderDialog()
    await chooseContentProfile(user)
    await waitFor(() => expect(screen.queryByText(label('rooms.create.projectsLoading'))).toBeNull())

    expect(screen.getByRole('status').textContent).toBe(label('rooms.create.adaptersLoading'))
    expect(nameInput().disabled).toBe(false)
    expect(adapterSelect().disabled).toBe(true)
    fireEvent.change(nameInput(), { target: { value: 'Loading room' } })
    expect(submitButton().disabled).toBe(false)
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0]).toEqual({
      name: 'Loading room',
      profileId: 'content',
      participants: []
    })
  })

  it('shows catalog error alert and retries while preserving typed drafts', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({
      adapters: null,
      adaptersLoading: false,
      adaptersError: label('rooms.create.adaptersError')
    })
    renderDialog()
    fireEvent.change(nameInput(), { target: { value: 'Retry room' } })
    await chooseContentProfile(user)

    expect(screen.getByRole('alert').textContent).toContain(label('rooms.create.adaptersError'))
    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    expect(submitButton().disabled).toBe(true)
    expect(api.listRoomAdapters).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: label('rooms.create.retryAdapters') }))
    await waitFor(() => expect(api.listRoomAdapters).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(adapterSelect().disabled).toBe(false))
    expect(participantNameInput().value).toBe('Builder')
    expect(nameInput().value).toBe('Retry room')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)

    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'opencode' }
    ])
  })

  it('shows a named empty catalog and blocks nonblank participants only', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [] })
    renderDialog()
    await chooseContentProfile(user)

    expect(screen.getAllByText(label('rooms.create.adaptersEmpty')).length).toBeGreaterThan(0)
    expect(adapterSelect().disabled).toBe(true)
    fireEvent.change(nameInput(), { target: { value: 'Blank room' } })
    expect(submitButton().disabled).toBe(false)
    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    expect(submitButton().disabled).toBe(true)
    fireEvent.change(participantNameInput(), { target: { value: '' } })
    expect(submitButton().disabled).toBe(false)
  })

  it.each<[string, RoomAdapterInfo[], string]>([
    ['OpenCode when present', [CODEX_ADAPTER, OPENCODE_ADAPTER], 'opencode'],
    ['first entry when OpenCode is absent', [CODEX_ADAPTER], 'codex']
  ])('resolves an untouched adapter to %s', async (_name, adapters, expected) => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters })
    renderDialog()
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Default adapter' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: expected }
    ])
  })

  it('shows an unavailable alert and requires a new selection when an adapter disappears', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [OPENCODE_ADAPTER, CODEX_ADAPTER] })
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.change(nameInput(), { target: { value: 'Missing adapter' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
    await chooseOption(user, adapterSelect(), label('rooms.adapter.codex'))
    expect(modelSelect()).toBeTruthy()

    act(() => {
      useRoomsStore.setState({ adapters: [OPENCODE_ADAPTER] })
    })
    expect(screen.getByRole('alert').textContent).toContain(label('rooms.create.adapterMissing'))
    expect(adapterSelect().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(adapterSelect())).toBe(label('rooms.create.adapterMissing'))
    expect(modelSelect()).toBeNull()
    expect(submitButton().disabled).toBe(true)

    await chooseOption(user, adapterSelect(), label('rooms.adapter.opencode'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'opencode' }
    ])
  })

  it('prefers a nonblank adapter name and falls back to the ACP label while keeping the id', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [ACP_NAMED_ADAPTER, ACP_BLANK_ADAPTER] })
    renderDialog()
    await chooseContentProfile(user)
    fireEvent.change(nameInput(), { target: { value: 'ACP room' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })

    adapterSelect().focus()
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('option', { name: 'Antigravity CLI' })).toBeTruthy()
    const blankOption = await screen.findByRole('option', { name: label('rooms.adapter.acp', { id: 'blank' }) })
    await user.click(blankOption)

    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'acp:blank' }
    ])
  })
})

describe('RoomCreateDialog participant runtime options', () => {
  it('creates mixed participants with exact supported settings', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [OPENCODE_ADAPTER, CODEX_ADAPTER] })
    renderDialog()
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Mixed room' } })
    fireEvent.change(participantNameInput(1), { target: { value: 'Coder' } })
    fireEvent.change(handleInput(1), { target: { value: 'coder' } })
    await chooseOption(user, adapterSelect(1), label('rooms.adapter.codex'))
    expect(modelSelect(1)).toBeTruthy()
    expect(reasoningSelect(1)).toBeNull()
    expect(fastSwitch(1)).toBeTruthy()
    expect(fastSwitch(1)!.disabled).toBe(true)
    expect(describedByText(fastSwitch(1)!)).toBe(label('rooms.create.fastUnavailable'))
    expect(modelSelect(1)!.textContent).toContain(label('rooms.create.default'))

    await chooseOption(user, modelSelect(1)!, 'GPT-5')
    expect(reasoningSelect(1)).toBeTruthy()
    expect(fastSwitch(1)!.disabled).toBe(false)
    expect(fastSwitch(1)!.getAttribute('aria-describedby')).toBeNull()
    await chooseOption(user, reasoningSelect(1)!, 'high')
    fireEvent.click(fastSwitch(1)!)
    expect(fastSwitch(1)!.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: label('rooms.create.addParticipant') }))
    fireEvent.change(participantNameInput(2), { target: { value: 'Helper' } })
    expect(modelSelect(2)).toBeNull()
    expect(reasoningSelect(2)).toBeNull()
    expect(fastSwitch(2)).toBeNull()
    expect(adapterSelect(2).textContent).toContain(label('rooms.adapter.opencode'))

    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0]).toEqual({
      name: 'Mixed room',
      profileId: 'content',
      participants: [
        {
          name: 'Coder',
          handle: 'coder',
          adapterId: 'codex',
          model: 'gpt-5',
          metadata: { reasoningEffort: 'high', fastMode: true }
        },
        { name: 'Helper', adapterId: 'opencode' }
      ]
    })
  })

  it('clears model, reasoning and fast mode on model and adapter changes', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({
      adapters: [OPENCODE_ADAPTER, CODEX_ADAPTER, FAKE_ADAPTER]
    })
    renderDialog()
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Reset room' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Coder' } })
    await chooseOption(user, adapterSelect(), label('rooms.adapter.codex'))
    await chooseOption(user, modelSelect()!, 'GPT-5')
    await chooseOption(user, reasoningSelect()!, 'high')
    fireEvent.click(fastSwitch()!)
    expect(fastSwitch()!.getAttribute('aria-checked')).toBe('true')

    await chooseOption(user, modelSelect()!, 'GPT-5 mini')
    expect(reasoningSelect()!.textContent).toContain(label('rooms.create.default'))
    expect(fastSwitch()!.getAttribute('aria-checked')).toBe('false')
    expect(fastSwitch()!.disabled).toBe(true)
    expect(describedByText(fastSwitch()!)).toBe(label('rooms.create.fastUnavailable'))

    await chooseOption(user, modelSelect()!, 'GPT-5')
    await chooseOption(user, reasoningSelect()!, 'high')
    fireEvent.click(fastSwitch()!)
    await chooseOption(user, adapterSelect(), label('rooms.adapter.fake'))
    expect(modelSelect()).toBeNull()
    expect(reasoningSelect()).toBeNull()
    expect(fastSwitch()!.disabled).toBe(false)
    expect(fastSwitch()!.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(fastSwitch()!)
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Coder', adapterId: 'fake', metadata: { fastMode: true } }
    ])
  })

  it('invalidates a selected model when the current catalog no longer offers it', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [CODEX_ADAPTER] })
    renderDialog()
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Stale model' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Coder' } })
    await chooseOption(user, adapterSelect(), label('rooms.adapter.codex'))
    await chooseOption(user, modelSelect()!, 'GPT-5')
    await chooseOption(user, reasoningSelect()!, 'high')
    expect(submitButton().disabled).toBe(false)

    const updated = adapter(
      'codex',
      { modelSelection: true, reasoningEffort: true, fastMode: true },
      [
        {
          id: 'gpt-5-mini',
          name: 'GPT-5 mini',
          reasoningEfforts: ['low'],
          serviceTiers: [{ id: 'standard', name: 'Standard' }]
        }
      ]
    )
    act(() => {
      useRoomsStore.setState({ adapters: [updated] })
    })
    expect(submitButton().disabled).toBe(true)
    expect(screen.getByText(label('rooms.create.modelUnavailable'))).toBeTruthy()
    const model = modelSelect()!
    expect(model.getAttribute('aria-invalid')).toBe('true')
    expect(describedByTexts(model)).toContain(label('rooms.create.modelUnavailable'))

    fireEvent.click(screen.getByRole('button', { name: label('rooms.create.resetUnavailable') }))
    expect(submitButton().disabled).toBe(false)
    expect(screen.queryByText(label('rooms.create.modelUnavailable'))).toBeNull()
    expect(modelSelect()!.textContent).toContain(label('rooms.create.default'))
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Coder', adapterId: 'codex' }
    ])
  })

  it('explains and resets stale reasoning and fast mode selections', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [CODEX_ADAPTER] })
    renderDialog()
    await chooseContentProfile(user)

    fireEvent.change(nameInput(), { target: { value: 'Stale runtime' } })
    fireEvent.change(participantNameInput(), { target: { value: 'Coder' } })
    await chooseOption(user, adapterSelect(), label('rooms.adapter.codex'))
    await chooseOption(user, modelSelect()!, 'GPT-5')
    await chooseOption(user, reasoningSelect()!, 'high')
    fireEvent.click(fastSwitch()!)
    expect(submitButton().disabled).toBe(false)

    const updated = adapter(
      'codex',
      { modelSelection: true, reasoningEffort: true, fastMode: true },
      [
        {
          id: 'gpt-5',
          name: 'GPT-5',
          reasoningEfforts: ['low'],
          serviceTiers: [{ id: 'standard', name: 'Standard' }]
        }
      ]
    )
    act(() => {
      useRoomsStore.setState({ adapters: [updated] })
    })
    expect(submitButton().disabled).toBe(true)
    expect(screen.getByText(label('rooms.create.reasoningUnavailable'))).toBeTruthy()
    expect(screen.getByText(label('rooms.create.fastReset'))).toBeTruthy()
    const reasoning = reasoningSelect()!
    expect(reasoning.getAttribute('aria-invalid')).toBe('true')
    expect(describedByTexts(reasoning)).toContain(label('rooms.create.reasoningUnavailable'))
    const fast = fastSwitch()!
    expect(fast.disabled).toBe(true)
    expect(describedByTexts(fast)).toContain(label('rooms.create.fastUnavailable'))
    expect(describedByTexts(fast)).toContain(label('rooms.create.fastReset'))

    fireEvent.click(screen.getByRole('button', { name: label('rooms.create.resetUnavailable') }))
    expect(submitButton().disabled).toBe(false)
    expect(screen.queryByText(label('rooms.create.reasoningUnavailable'))).toBeNull()
    expect(screen.queryByText(label('rooms.create.fastReset'))).toBeNull()
    expect(reasoningSelect()!.textContent).toContain(label('rooms.create.default'))
    expect(fastSwitch()!.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Coder', adapterId: 'codex', model: 'gpt-5' }
    ])
  })
})

describe('RoomCreateDialog project folder', () => {
  it('shows loading while projects load, selects the exact path, and clears it on request', async () => {
    const loading = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(loading.promise)
    renderDialog()

    expect(api.listProjects).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe(label('rooms.create.projectsLoading'))
    expect(folderSelect().disabled).toBe(true)
    expect(folderSelect().getAttribute('aria-required')).toBe('true')
    expect(nameInput().disabled).toBe(false)
    expect(browseFolderButton().disabled).toBe(false)
    expect(createProjectButton().disabled).toBe(false)
    fireEvent.change(nameInput(), { target: { value: 'Project room' } })
    expect(submitButton().disabled).toBe(true)
    expect(screen.queryByRole('alert')).toBeNull()

    loading.resolve([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    expect(screen.queryByRole('status')).toBeNull()

    const user = userEvent.setup()
    await chooseFolderOption(user, projectOptionLabel('Alpha', '/repo/alpha'))
    expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))).toBeTruthy()
    expect(folderSelect().textContent).toContain(projectOptionLabel('Alpha', '/repo/alpha'))
    expect(submitButton().disabled).toBe(false)
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0]).toEqual({
      name: 'Project room',
      profileId: 'code',
      projectFolder: '/repo/alpha',
      participants: []
    })

    api.createRoom.mockClear()
    fireEvent.change(nameInput(), { target: { value: 'No folder room' } })
    await waitFor(() => expect(nameInput().value).toBe('No folder room'))
    await chooseFolderOption(user, label('rooms.create.folderNone'))
    expect(screen.queryByText(/Selected folder:/)).toBeNull()
    expect(folderSelect().textContent).toContain(label('rooms.create.folderNone'))
    expect(folderSelect().getAttribute('aria-required')).toBe('true')
    expect(folderSelect().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(folderSelect())).toBe(label('rooms.create.folderRequired'))
    expect(submitButton().disabled).toBe(true)

    await chooseOption(user, profileSelect(), label('rooms.profile.content'))
    expect(folderSelect().getAttribute('aria-required')).toBeNull()
    expect(folderSelect().getAttribute('aria-invalid')).toBeNull()
    expect(folderSelect().getAttribute('aria-describedby')).toBeNull()
    expect(submitButton().disabled).toBe(false)
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0]).toEqual({
      name: 'No folder room',
      profileId: 'content',
      participants: []
    })
  })

  it('names the empty project list and keeps the room usable without a folder', async () => {
    const user = userEvent.setup()
    api.listProjects.mockResolvedValueOnce([])
    renderDialog()
    fireEvent.change(nameInput(), { target: { value: 'Empty project room' } })
    await chooseContentProfile(user)

    await waitFor(() => expect(screen.getByText(label('rooms.create.projectsEmpty'))).toBeTruthy())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('shows a load error with retry without treating it as empty and preserves the draft and selection', async () => {
    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    const user = userEvent.setup()
    await chooseFolderOption(user, projectOptionLabel('Alpha', '/repo/alpha'))
    fireEvent.change(nameInput(), { target: { value: 'Retry draft' } })

    api.listProjects.mockRejectedValueOnce(new Error('offline'))
    await act(async () => {
      await useProjectStore.getState().load()
    })
    expect(screen.getByRole('alert').textContent).toContain(label('rooms.create.projectsError'))
    expect(screen.queryByText(label('rooms.create.projectsEmpty'))).toBeNull()
    expect(nameInput().value).toBe('Retry draft')
    expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))).toBeTruthy()

    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    fireEvent.click(retryProjectsButton())
    await waitFor(() => expect(screen.queryByText(label('rooms.create.projectsError'))).toBeNull())
    expect(api.listProjects).toHaveBeenCalledTimes(3)
    expect(nameInput().value).toBe('Retry draft')
    expect(folderSelect().textContent).toContain(projectOptionLabel('Alpha', '/repo/alpha'))
  })

  it('keeps a removed project as a temporary path, says so, and restores it on retry', async () => {
    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Missing project room' } })
    const user = userEvent.setup()
    await chooseFolderOption(user, projectOptionLabel('Alpha', '/repo/alpha'))
    expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))).toBeTruthy()

    api.listProjects.mockResolvedValueOnce([])
    await act(async () => {
      await useProjectStore.getState().load()
    })
    expect(screen.getByRole('alert').textContent).toContain(label('rooms.create.projectMissing'))
    expect(retryProjectsButton()).toBeTruthy()
    expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))).toBeTruthy()
    expect(folderSelect().textContent).toContain('/repo/alpha')

    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    fireEvent.click(retryProjectsButton())
    await waitFor(() => expect(screen.queryByText(label('rooms.create.projectMissing'))).toBeNull())
    expect(folderSelect().textContent).toContain(projectOptionLabel('Alpha', '/repo/alpha'))
  })

  it('treats the same project id at a new folder as missing and submits the old path', async () => {
    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Moved project room' } })
    const user = userEvent.setup()
    await chooseFolderOption(user, projectOptionLabel('Alpha', '/repo/alpha'))
    expect(
      screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))
    ).toBeTruthy()

    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/moved' })])
    await act(async () => {
      await useProjectStore.getState().load()
    })
    expect(screen.getByRole('alert').textContent).toContain(label('rooms.create.projectMissing'))
    expect(retryProjectsButton()).toBeTruthy()
    expect(
      screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))
    ).toBeTruthy()
    expect(folderSelect().textContent).toContain('/repo/alpha')
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].projectFolder).toBe('/repo/alpha')
  })

  it('keeps duplicate project paths as distinct options and maps both to the same folder', async () => {
    api.listProjects.mockResolvedValueOnce([
      project('p1', { name: 'Alpha', folder: '/shared' }),
      project('p2', { name: 'Beta', folder: '/shared' })
    ])
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    const user = userEvent.setup()
    folderSelect().focus()
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('option', { name: projectOptionLabel('Alpha', '/shared') })).toBeTruthy()
    await user.click(await screen.findByRole('option', { name: projectOptionLabel('Beta', '/shared') }))
    expect(folderSelect().textContent).toContain(projectOptionLabel('Beta', '/shared'))
    expect(folderSelect().textContent).not.toContain('Alpha')
    expect(screen.getByText(label('rooms.create.folderSelected', { path: '/shared' }))).toBeTruthy()
    fireEvent.change(nameInput(), { target: { value: 'Duplicate path room' } })
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].projectFolder).toBe('/shared')
  })

  it('browses once while pending, blocks dismissal, maps registered folders, and keeps drafts on cancel or failure', async () => {
    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Browse room' } })

    const picking = deferred<string | null>()
    api.chooseWorkspaceFolder.mockReturnValueOnce(picking.promise)
    fireEvent.click(browseFolderButton())
    expect(api.chooseWorkspaceFolder).toHaveBeenCalledTimes(1)
    expect(browseFolderButton().disabled).toBe(true)
    expect(createProjectButton().disabled).toBe(true)
    expect(folderSelect().disabled).toBe(true)
    expect(submitButton().disabled).toBe(true)
    fireEvent.click(browseFolderButton())
    expect(api.chooseWorkspaceFolder).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(onOpenChange).not.toHaveBeenCalled()
    picking.resolve('/repo/alpha')
    await waitFor(() =>
      expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))).toBeTruthy()
    )
    expect(folderSelect().textContent).toContain(projectOptionLabel('Alpha', '/repo/alpha'))
    expect(submitButton().disabled).toBe(false)

    api.chooseWorkspaceFolder.mockResolvedValueOnce(null)
    fireEvent.click(browseFolderButton())
    await waitFor(() => expect(browseFolderButton().disabled).toBe(false))
    expect(nameInput().value).toBe('Browse room')
    expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))).toBeTruthy()

    api.chooseWorkspaceFolder.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(browseFolderButton())
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(label('rooms.create.browseFolderError'))
    )
    expect(nameInput().value).toBe('Browse room')
    expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))).toBeTruthy()

    api.chooseWorkspaceFolder.mockResolvedValueOnce('/unregistered')
    fireEvent.click(browseFolderButton())
    await waitFor(() =>
      expect(screen.getByText(label('rooms.create.folderSelected', { path: '/unregistered' }))).toBeTruthy()
    )
    expect(screen.queryByText(label('rooms.create.browseFolderError'))).toBeNull()
    expect(folderSelect().textContent).toContain('/unregistered')
  })

  it('clears a browse error when the room closes and reopens with a fresh field', async () => {
    const onOpenChange = vi.fn()
    const view = (open: boolean): React.JSX.Element => (
      <>
        <button type="button">Open room</button>
        <RoomCreateDialog open={open} onOpenChange={onOpenChange} />
      </>
    )
    api.chooseWorkspaceFolder.mockRejectedValueOnce(new Error('denied'))
    const rendered = render(view(true))
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.click(browseFolderButton())
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        label('rooms.create.browseFolderError')
      )
    )

    fireEvent.click(screen.getByRole('button', { name: label('common.cancel') }))
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    rendered.rerender(view(false))
    rendered.rerender(view(true))
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    expect(screen.queryByText(label('rooms.create.browseFolderError'))).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers a disabled Create profile control and a coming-soon note with no API call', () => {
    renderDialog()
    const createProfile = screen.getByRole('button', {
      name: label('rooms.create.createProfile')
    }) as HTMLButtonElement
    expect(createProfile.disabled).toBe(true)
    expect(screen.getByText(label('rooms.create.profileComingSoon'))).toBeTruthy()
    const dialogCount = screen.getAllByRole('dialog').length
    fireEvent.click(createProfile)
    expect(screen.getAllByRole('dialog')).toHaveLength(dialogCount)
    expect(api.listRoomAdapters).not.toHaveBeenCalled()
  })
})

describe('RoomCreateDialog project create handoff', () => {
  async function submitNewProject(path: string, name = 'New project'): Promise<void> {
    fireEvent.click(createProjectButton())
    await waitFor(() => expect(projectNameInput()).toBeTruthy())
    fireEvent.change(projectNameInput(), { target: { value: name } })
    fireEvent.click(screen.getByRole('button', { name: label('projects.mode.existing') }))
    api.chooseWorkspaceFolder.mockResolvedValueOnce(path)
    fireEvent.click(screen.getByRole('button', { name: label('projects.chooseFolder') }))
    await waitFor(() => expect(screen.getByText(path)).toBeTruthy())
  }

  it('hides the room form for one sibling project dialog and restores draft and focus on cancel', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Handoff room' } })
    fireEvent.click(createProjectButton())

    await waitFor(() => expect(projectNameInput()).toBeTruthy())
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.queryByLabelText(label('rooms.create.name'))).toBeNull()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.getByLabelText(label('rooms.create.name'))).toBeTruthy())
    await waitFor(() => expect(document.activeElement).toBe(createProjectButton()))
    expect(nameInput().value).toBe('Handoff room')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('selects and focuses the returned project folder after project creation succeeds', async () => {
    const created = project('p-new', { name: 'New project', folder: '/repo/new' })
    api.createProject.mockResolvedValueOnce(created)
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Room with project' } })
    fireEvent.click(createProjectButton())
    await waitFor(() => expect(projectNameInput()).toBeTruthy())
    fireEvent.change(projectNameInput(), { target: { value: 'New project' } })
    fireEvent.click(screen.getByRole('button', { name: label('projects.mode.existing') }))
    api.chooseWorkspaceFolder.mockResolvedValueOnce('/repo/new')
    fireEvent.click(screen.getByRole('button', { name: label('projects.chooseFolder') }))
    await waitFor(() => expect(screen.getByText('/repo/new')).toBeTruthy())
    fireEvent.click(projectSubmitButton())

    await waitFor(() => expect(api.createProject).toHaveBeenCalledTimes(1))
    expect(api.createProject.mock.calls[0]?.[0]).toEqual({
      name: 'New project',
      folder: '/repo/new',
      teams: undefined,
      agents: undefined
    })
    await waitFor(() =>
      expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/new' }))).toBeTruthy()
    )
    expect(folderSelect().textContent).toContain(projectOptionLabel('New project', '/repo/new'))
    await waitFor(() => expect(document.activeElement).toBe(folderSelect()))
    expect(nameInput().value).toBe('Room with project')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].projectFolder).toBe('/repo/new')
  })

  it('focuses the folder selector once a pending refresh finishes after reopen', async () => {
    api.listProjects.mockResolvedValueOnce([project('old', { name: 'Old', folder: '/repo/old' })])
    const created = project('p-new', { name: 'New project', folder: '/repo/new' })
    api.createProject.mockResolvedValueOnce(created)
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Room with project' } })
    await submitNewProject('/repo/new')

    const refresh = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(refresh.promise)
    fireEvent.click(projectSubmitButton())
    await waitFor(() => expect(screen.getByLabelText(label('rooms.create.name'))).toBeTruthy())
    expect(folderSelect().disabled).toBe(true)
    expect(
      screen.getByText(label('rooms.create.folderSelected', { path: '/repo/new' }))
    ).toBeTruthy()
    expect(document.activeElement).not.toBe(folderSelect())

    await act(async () => {
      refresh.resolve([created])
    })
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    await waitFor(() => expect(document.activeElement).toBe(folderSelect()))
    expect(folderSelect().textContent).toContain(projectOptionLabel('New project', '/repo/new'))
  })

  it('does not steal focus from a field the user is editing while the refresh finishes', async () => {
    api.listProjects.mockResolvedValueOnce([project('old', { name: 'Old', folder: '/repo/old' })])
    const created = project('p-new', { name: 'New project', folder: '/repo/new' })
    api.createProject.mockResolvedValueOnce(created)
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    await submitNewProject('/repo/new')

    const refresh = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(refresh.promise)
    fireEvent.click(projectSubmitButton())
    await waitFor(() => expect(screen.getByLabelText(label('rooms.create.name'))).toBeTruthy())
    expect(folderSelect().disabled).toBe(true)
    nameInput().focus()
    fireEvent.change(nameInput(), { target: { value: 'Typing meanwhile' } })

    await act(async () => {
      refresh.resolve([created])
    })
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    expect(document.activeElement).toBe(nameInput())
  })

  it('guards duplicate project submit, blocks dismissal and keeps the draft on failure', async () => {
    const pending = deferred<Project>()
    api.createProject.mockReturnValueOnce(pending.promise)
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Pending project room' } })
    fireEvent.click(createProjectButton())
    await waitFor(() => expect(projectNameInput()).toBeTruthy())
    fireEvent.change(projectNameInput(), { target: { value: 'Half done' } })
    fireEvent.click(screen.getByRole('button', { name: label('projects.mode.existing') }))
    api.chooseWorkspaceFolder.mockResolvedValueOnce('/repo/half')
    fireEvent.click(screen.getByRole('button', { name: label('projects.chooseFolder') }))
    await waitFor(() => expect(screen.getByText('/repo/half')).toBeTruthy())
    const form = projectNameInput().closest('form') as HTMLFormElement
    fireEvent.click(projectSubmitButton())
    await waitFor(() => expect(api.createProject).toHaveBeenCalledTimes(1))

    const pendingButton = screen.getByRole('button', {
      name: label('projects.create.pending')
    }) as HTMLButtonElement
    expect(pendingButton.disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(label('projects.create.pending'))
    expect(projectNameInput().disabled).toBe(true)
    expect(
      (screen.getByRole('button', { name: label('projects.mode.new') }) as HTMLButtonElement).disabled
    ).toBe(true)
    expect(
      (screen.getByRole('button', { name: label('projects.chooseFolder') }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
    expect(
      (screen.getByRole('button', { name: label('common.cancel') }) as HTMLButtonElement).disabled
    ).toBe(true)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.submit(form)
    expect(api.createProject).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(
      screen.getByRole('button', { name: label('projects.create.pending') })
    ).toBeTruthy()

    pending.reject(new Error('disk full'))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('disk full')
    expect(projectNameInput().value).toBe('Half done')
    expect(screen.getByText('/repo/half')).toBeTruthy()

    api.createProject.mockResolvedValueOnce(
      project('p-retry', { name: 'Half done', folder: '/repo/half' })
    )
    fireEvent.click(projectSubmitButton())
    await waitFor(() => expect(api.createProject).toHaveBeenCalledTimes(2))
    await waitFor(() =>
      expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/half' }))).toBeTruthy()
    )
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  })

  it('ignores an older project list response after a project is created during the load', async () => {
    const stale = deferred<Project[]>()
    api.listProjects.mockReturnValueOnce(stale.promise)
    api.createProject.mockResolvedValueOnce(
      project('p-fresh', { name: 'Fresh', folder: '/repo/fresh' })
    )
    renderDialog()
    expect(screen.getByRole('status').textContent).toBe(label('rooms.create.projectsLoading'))
    fireEvent.change(nameInput(), { target: { value: 'Stale room' } })
    fireEvent.click(createProjectButton())
    await waitFor(() => expect(projectNameInput()).toBeTruthy())
    fireEvent.change(projectNameInput(), { target: { value: 'Fresh' } })
    fireEvent.click(screen.getByRole('button', { name: label('projects.mode.existing') }))
    api.chooseWorkspaceFolder.mockResolvedValueOnce('/repo/fresh')
    fireEvent.click(screen.getByRole('button', { name: label('projects.chooseFolder') }))
    await waitFor(() => expect(screen.getByText('/repo/fresh')).toBeTruthy())
    fireEvent.click(projectSubmitButton())
    await waitFor(() =>
      expect(screen.getByText(label('rooms.create.folderSelected', { path: '/repo/fresh' }))).toBeTruthy()
    )

    await act(async () => {
      stale.resolve([])
    })
    await waitFor(() => expect(useProjectStore.getState().listLoading).toBe(false))
    expect(useProjectStore.getState().projects.map((item) => item.id)).toEqual(['p-fresh'])
    expect(folderSelect().textContent).toContain(projectOptionLabel('Fresh', '/repo/fresh'))
    expect(screen.queryByText(label('rooms.create.projectMissing'))).toBeNull()
    expect(screen.queryByText(label('rooms.create.projectsError'))).toBeNull()
  })

  it('suppresses room opener focus during handoff and restores it only when the room closes', async () => {
    const onOpenChange = vi.fn()
    const view = (open: boolean): React.JSX.Element => (
      <>
        <button type="button">Open room</button>
        <RoomCreateDialog open={open} onOpenChange={onOpenChange} />
      </>
    )
    const rendered = render(view(false))
    const opener = screen.getByRole('button', { name: 'Open room' })
    opener.focus()
    rendered.rerender(view(true))
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Focus handoff' } })
    fireEvent.click(createProjectButton())
    await waitFor(() => expect(projectNameInput()).toBeTruthy())
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(document.activeElement).not.toBe(opener)

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.getByLabelText(label('rooms.create.name'))).toBeTruthy())
    await waitFor(() => expect(document.activeElement).toBe(createProjectButton()))
    rendered.rerender(view(false))
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })

  it('dismisses the project handoff and resets the draft when the parent closes', async () => {
    const onOpenChange = vi.fn()
    const view = (open: boolean): React.JSX.Element => (
      <>
        <button type="button">Open room</button>
        <RoomCreateDialog open={open} onOpenChange={onOpenChange} />
      </>
    )
    const rendered = render(view(true))
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Handoff parent close' } })
    fireEvent.click(createProjectButton())
    await waitFor(() => expect(projectNameInput()).toBeTruthy())

    rendered.rerender(view(false))
    rendered.rerender(view(true))
    await waitFor(() => expect(screen.getByLabelText(label('rooms.create.name'))).toBeTruthy())
    await waitFor(() => expect(screen.queryByLabelText(label('projects.name'))).toBeNull())
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await waitFor(() => expect(nameInput().value).toBe(''))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('ignores a stale project creation completion after the parent closes and reopens', async () => {
    const onOpenChange = vi.fn()
    const view = (open: boolean): React.JSX.Element => (
      <>
        <button type="button">Open room</button>
        <RoomCreateDialog open={open} onOpenChange={onOpenChange} />
      </>
    )
    const pending = deferred<Project>()
    api.createProject.mockReturnValueOnce(pending.promise)
    const rendered = render(view(true))
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Stale project room' } })
    fireEvent.click(createProjectButton())
    await waitFor(() => expect(projectNameInput()).toBeTruthy())
    fireEvent.change(projectNameInput(), { target: { value: 'Stale project' } })
    fireEvent.click(screen.getByRole('button', { name: label('projects.mode.existing') }))
    api.chooseWorkspaceFolder.mockResolvedValueOnce('/repo/stale')
    fireEvent.click(screen.getByRole('button', { name: label('projects.chooseFolder') }))
    await waitFor(() => expect(screen.getByText('/repo/stale')).toBeTruthy())
    fireEvent.click(projectSubmitButton())
    await waitFor(() => expect(api.createProject).toHaveBeenCalledTimes(1))

    rendered.rerender(view(false))
    rendered.rerender(view(true))
    await waitFor(() => expect(screen.getByLabelText(label('rooms.create.name'))).toBeTruthy())
    await waitFor(() => expect(screen.queryByLabelText(label('projects.name'))).toBeNull())
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(nameInput().value).toBe('')
    expect(folderSelect().textContent).toContain(label('rooms.create.folderNone'))
    expect(screen.queryByRole('alert')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(nameInput()))

    pending.resolve(project('p-stale', { name: 'Stale project', folder: '/repo/stale' }))
    await act(async () => {
      await pending.promise
    })
    await waitFor(() => expect(api.createProject).toHaveBeenCalledTimes(1))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByLabelText(label('rooms.create.name'))).toBeTruthy()
    expect(nameInput().value).toBe('')
    expect(folderSelect().textContent).toContain(label('rooms.create.folderNone'))
    expect(
      screen.queryByText(label('rooms.create.folderSelected', { path: '/repo/stale' }))
    ).toBeNull()
    expect(document.activeElement).toBe(nameInput())
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('RoomCreateDialog worktree folder requirement', () => {
  it('labels the folder required for worktree profiles and enforces it across profile switches', async () => {
    const user = userEvent.setup()
    api.listProjects.mockResolvedValueOnce([project('p1', { name: 'Alpha', folder: '/repo/alpha' })])
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    expect(
      screen.getByRole('combobox', { name: label('rooms.create.folderRequiredLabel') })
    ).toBeTruthy()
    expect(folderSelect().getAttribute('aria-required')).toBe('true')
    expect(folderSelect().getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.change(nameInput(), { target: { value: 'Worktree room' } })
    expect(submitButton().disabled).toBe(true)
    expect(folderSelect().getAttribute('aria-invalid')).toBeNull()

    await chooseFolderOption(user, projectOptionLabel('Alpha', '/repo/alpha'))
    expect(submitButton().disabled).toBe(false)

    await chooseFolderOption(user, label('rooms.create.folderNone'))
    expect(folderSelect().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(folderSelect())).toBe(label('rooms.create.folderRequired'))
    expect(submitButton().disabled).toBe(true)

    await chooseOption(user, profileSelect(), label('rooms.profile.content'))
    expect(screen.getByRole('combobox', { name: label('rooms.create.folder') })).toBeTruthy()
    expect(folderSelect().getAttribute('aria-required')).toBeNull()
    expect(folderSelect().getAttribute('aria-invalid')).toBeNull()
    expect(folderSelect().getAttribute('aria-describedby')).toBeNull()
    expect(submitButton().disabled).toBe(false)

    await chooseOption(user, profileSelect(), label('rooms.profile.code'))
    expect(folderSelect().getAttribute('aria-required')).toBe('true')
    expect(folderSelect().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(folderSelect())).toBe(label('rooms.create.folderRequired'))
    expect(submitButton().disabled).toBe(true)
  })

  it('retains a chosen folder and length errors across profile switches', async () => {
    const user = userEvent.setup()
    renderDialog()
    await waitFor(() => expect(folderSelect().disabled).toBe(false))
    fireEvent.change(nameInput(), { target: { value: 'Retained folder' } })
    await chooseOption(user, profileSelect(), label('rooms.profile.content'))
    await browseTo('/repo/alpha')
    expect(
      screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))
    ).toBeTruthy()

    await chooseOption(user, profileSelect(), label('rooms.profile.code'))
    expect(folderSelect().getAttribute('aria-required')).toBe('true')
    expect(
      screen.getByText(label('rooms.create.folderSelected', { path: '/repo/alpha' }))
    ).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)

    const tooLong = '/repo/' + 'f'.repeat(1000)
    api.chooseWorkspaceFolder.mockResolvedValueOnce(tooLong)
    fireEvent.click(browseFolderButton())
    await waitFor(() => expect(folderSelect().getAttribute('aria-invalid')).toBe('true'))
    expect(describedByText(folderSelect())).toBe(label('rooms.create.folderTooLong'))

    await chooseOption(user, profileSelect(), label('rooms.profile.content'))
    expect(folderSelect().getAttribute('aria-required')).toBeNull()
    expect(folderSelect().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(folderSelect())).toBe(label('rooms.create.folderTooLong'))

    await chooseOption(user, profileSelect(), label('rooms.profile.code'))
    expect(folderSelect().getAttribute('aria-required')).toBe('true')
    expect(folderSelect().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(folderSelect())).toBe(label('rooms.create.folderTooLong'))
  })
})
