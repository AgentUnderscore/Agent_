// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { CODE_ROOM_PROFILE, snapshotRoomProfile } from '../../../../shared/harness/profiles'
import type {
  CreateRoomInput,
  PostRoomMessageResult,
  Room,
  RoomSnapshot
} from '../../../../shared/harness/room'
import type { Task } from '../../../../shared/harness/domain'
import { useAppStore } from '@/stores/app-store'
import { stopRoomsStore, useRoomsStore } from '@/stores/rooms-store'
import { RoomCreateDialog } from './room-create-dialog'

const initialAppState = useAppStore.getState()
const initialRoomsState = useRoomsStore.getState()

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
    cancelRoomTask: vi.fn(async () => [] as Task[])
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api }
}

let api: FakeApi['api']

beforeEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useAppStore.setState({ harnessOrchestrator: true })
  api = installApi().api
})

afterEach(() => {
  cleanup()
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function renderDialog(onOpenChange = vi.fn()): ReturnType<typeof render> {
  return render(<RoomCreateDialog open onOpenChange={onOpenChange} />)
}

function nameInput(): HTMLInputElement {
  return screen.getByLabelText(label('rooms.create.name')) as HTMLInputElement
}

function folderInput(): HTMLInputElement {
  return screen.getByLabelText(label('rooms.create.folder')) as HTMLInputElement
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

describe('RoomCreateDialog validation', () => {
  it('keeps submit disabled for an empty or whitespace name and allows zero participants', () => {
    renderDialog()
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

  it('shows an inline handle error and blocks submit until the handle is valid', () => {
    renderDialog()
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

  it('shows field-level name and folder errors with aria descriptions', () => {
    renderDialog()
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

    fireEvent.change(folderInput(), { target: { value: 'f'.repeat(1001) } })
    expect(folderInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedByText(folderInput())).toBe(label('rooms.create.folderTooLong'))
    expect(submitButton().disabled).toBe(true)

    fireEvent.change(folderInput(), { target: { value: '/repo' } })
    expect(folderInput().getAttribute('aria-invalid')).toBeNull()
    expect(folderInput().getAttribute('aria-describedby')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('shows handle-without-name and blurred participant name errors with descriptions', () => {
    renderDialog()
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

  it('shows a participant name too-long error with a linked description', () => {
    renderDialog()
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
    const pending = deferred<Room>()
    api.createRoom.mockReturnValueOnce(pending.promise)
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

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
    const pending = deferred<Room>()
    api.createRoom.mockReturnValueOnce(pending.promise)
    renderDialog()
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
    fireEvent.change(folderInput(), { target: { value: '/repo' } })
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
    api.createRoom.mockRejectedValueOnce(new Error('disk full'))
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)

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
})
