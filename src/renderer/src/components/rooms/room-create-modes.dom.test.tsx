// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { CODE_ROOM_PROFILE, snapshotRoomProfile } from '../../../../shared/harness/profiles'
import type {
  CreateRoomInput,
  Room,
  RoomAdapterInfo,
  RoomSnapshot
} from '../../../../shared/harness/room'
import type { RuntimeCapabilities } from '../../../../shared/harness/runtime'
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

const CLAUDE = adapter('claude', {
  modes: ['acceptEdits', 'plan'],
  modelSelection: true,
  fastMode: true
})
const CODEX = adapter(
  'codex',
  { modes: ['acceptEdits', 'plan'], modelSelection: true, reasoningEffort: true, fastMode: true },
  [
    { id: 'gpt-5', name: 'GPT-5', reasoningEfforts: ['low', 'high'], supportsFastMode: true },
    {
      id: 'gpt-5-mini',
      name: 'GPT-5 mini',
      reasoningEfforts: ['low'],
      serviceTiers: [{ id: 'priority', name: 'Fast' }]
    },
    { id: 'plain', name: 'Plain' }
  ]
)
const OPENCODE = adapter('opencode', { modelSelection: true })
const FAKE = adapter('fake', { fastMode: true })

const initialAppState = useAppStore.getState()
const initialRoomsState = useRoomsStore.getState()
const initialProjectState = useProjectStore.getState()

function room(id = 'room-1', patch: Partial<Room> = {}): Room {
  return {
    id,
    name: `Room ${id}`,
    mode: 'peer',
    policy: snapshotRoomProfile(CODE_ROOM_PROFILE),
    workspace: null,
    participants: [],
    owner: 'user',
    createdAt: 1,
    updatedAt: 1,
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
} {
  const value = {
    onRoomChanged: vi.fn(() => () => {}),
    listRooms: vi.fn(async () => [] as Room[]),
    getRoomSnapshot: vi.fn(async () => null as RoomSnapshot | null),
    createRoom: vi.fn(async (input: CreateRoomInput) => room('created', { name: input.name })),
    postRoomMessage: vi.fn(async () => ({ messages: [], taskIds: [] })),
    cancelRoomTask: vi.fn(async () => []),
    listRoomAdapters: vi.fn(async () => [] as RoomAdapterInfo[]),
    respondRoom: vi.fn(async () => null),
    listProjects: vi.fn(async () => [] as Project[]),
    createProject: vi.fn(async (input: CreateProjectInput) => ({
      id: 'created',
      name: input.name,
      folder: input.folder ?? `/repo/${input.name}`,
      brief: '',
      participants: [],
      createdAt: 1,
      updatedAt: 1
    })),
    chooseWorkspaceFolder: vi.fn(async () => null as string | null)
  }
  Object.defineProperty(window, 'api', { value, configurable: true })
  return value
}

let api: ReturnType<typeof installApi>

beforeEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useProjectStore.setState(initialProjectState, true)
  useAppStore.setState({ harnessOrchestrator: true })
  api = installApi()
  useRoomsStore.setState({ adapters: [CLAUDE, CODEX, OPENCODE, FAKE] })
})

afterEach(() => {
  cleanup()
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useProjectStore.setState(initialProjectState, true)
  vi.restoreAllMocks()
})

function renderDialog(): ReturnType<typeof render> {
  return render(<RoomCreateDialog open onOpenChange={vi.fn()} />)
}

function nameInput(): HTMLInputElement {
  return screen.getByLabelText(label('rooms.create.name')) as HTMLInputElement
}

function participantNameInput(): HTMLInputElement {
  return screen.getByLabelText(
    label('rooms.create.participantName', { number: 1 })
  ) as HTMLInputElement
}

function profileSelect(): HTMLButtonElement {
  return screen.getByRole('combobox', {
    name: label('rooms.create.profile')
  }) as HTMLButtonElement
}

function adapterSelect(): HTMLButtonElement {
  return screen.getByRole('combobox', {
    name: label('rooms.create.adapter', { number: 1 })
  }) as HTMLButtonElement
}

function modeSelect(): HTMLButtonElement | null {
  return screen.queryByRole('combobox', {
    name: label('rooms.create.mode', { number: 1 })
  }) as HTMLButtonElement | null
}

function modelSelect(): HTMLButtonElement | null {
  return screen.queryByRole('combobox', {
    name: label('rooms.create.model', { number: 1 })
  }) as HTMLButtonElement | null
}

function fastSwitch(): HTMLButtonElement | null {
  return screen.queryByRole('switch', {
    name: label('rooms.create.fastMode', { number: 1 })
  }) as HTMLButtonElement | null
}

function submitButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: label('rooms.create.submit') }) as HTMLButtonElement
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

async function fillParticipant(): Promise<void> {
  await chooseOption(userEvent.setup(), profileSelect(), label('rooms.profile.content'))
  fireEvent.change(nameInput(), { target: { value: 'Mode room' } })
  fireEvent.change(participantNameInput(), { target: { value: 'Builder' } })
}

describe('RoomCreateDialog permission mode', () => {
  it('shows mode options only for multiple distinct modes, including unknown fallback labels', async () => {
    const user = userEvent.setup()
    const custom = adapter('custom', { modes: ['acceptEdits', 'customMode'] })
    useRoomsStore.setState({ adapters: [CLAUDE, custom, OPENCODE] })
    renderDialog()

    await fillParticipant()
    await chooseOption(user, adapterSelect(), label('rooms.adapter.claude'))
    expect(modeSelect()?.textContent).toContain(label('rooms.mode.default'))
    await chooseOption(user, modeSelect()!, label('rooms.mode.plan'))
    expect(modeSelect()?.textContent).toContain(label('rooms.mode.plan'))
    await chooseOption(user, adapterSelect(), 'custom')
    expect(modeSelect()?.textContent).toContain(label('rooms.mode.default'))
    await chooseOption(user, modeSelect()!, 'customMode')
    expect(modeSelect()?.textContent).toContain('customMode')

    const optionsSeen: string[] = []
    modeSelect()!.focus()
    await user.keyboard('{ArrowDown}')
    const options = await screen.findAllByRole('option')
    for (const option of options) optionsSeen.push(option.textContent ?? '')
    expect(optionsSeen).toEqual([
      label('rooms.mode.default'),
      label('rooms.mode.acceptEdits'),
      'customMode'
    ])
    await user.keyboard('{Escape}')

    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'custom', metadata: { mode: 'customMode' } }
    ])
  })

  it('omits mode when default and serializes an accepted mode exactly', async () => {
    const user = userEvent.setup()
    renderDialog()
    await fillParticipant()
    await chooseOption(user, adapterSelect(), label('rooms.adapter.claude'))
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'claude' }
    ])

    api.createRoom.mockClear()
    await fillParticipant()
    await chooseOption(user, adapterSelect(), label('rooms.adapter.claude'))
    await chooseOption(user, modeSelect()!, label('rooms.mode.acceptEdits'))
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'claude', metadata: { mode: 'acceptEdits' } }
    ])
  })

  it('resets mode on adapter change but keeps it on model change', async () => {
    const user = userEvent.setup()
    renderDialog()
    await fillParticipant()
    await chooseOption(user, adapterSelect(), label('rooms.adapter.codex'))
    await chooseOption(user, modeSelect()!, label('rooms.mode.plan'))
    await chooseOption(user, modelSelect()!, 'GPT-5')
    expect(modeSelect()?.textContent).toContain(label('rooms.mode.plan'))

    await chooseOption(user, modelSelect()!, 'GPT-5 mini')
    expect(modeSelect()?.textContent).toContain(label('rooms.mode.plan'))

    await chooseOption(user, adapterSelect(), label('rooms.adapter.claude'))
    expect(modeSelect()?.textContent).toContain(label('rooms.mode.default'))
  })

  it('keeps a stale mode invalid, blocks creation and resets it with unavailable options', async () => {
    const user = userEvent.setup()
    const reduced = adapter('claude', {
      modes: ['acceptEdits'],
      modelSelection: true,
      fastMode: true
    })
    renderDialog()
    await fillParticipant()
    await chooseOption(user, adapterSelect(), label('rooms.adapter.claude'))
    await chooseOption(user, modeSelect()!, label('rooms.mode.plan'))
    expect(submitButton().disabled).toBe(false)

    act(() => useRoomsStore.setState({ adapters: [reduced] }))
    expect(submitButton().disabled).toBe(true)
    expect(screen.getByText(label('rooms.create.modeUnavailable'))).toBeTruthy()
    const mode = modeSelect()!
    expect(mode.getAttribute('aria-invalid')).toBe('true')
    expect(mode.textContent).toContain(label('rooms.mode.plan'))
    const described = (mode.getAttribute('aria-describedby') ?? '').split(' ')
    expect(
      described.some(
        (id) => document.getElementById(id)?.textContent === label('rooms.create.modeUnavailable')
      )
    ).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: label('rooms.create.resetUnavailable') }))
    expect(screen.queryByText(label('rooms.create.modeUnavailable'))).toBeNull()
    expect(submitButton().disabled).toBe(false)
    expect(modeSelect()).toBeNull()
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'claude' }
    ])
  })

  it('keeps default Claude participants valid without a model catalog and hides model fields', async () => {
    renderDialog()
    await fillParticipant()
    const claude = adapter('claude', { modelSelection: true, modes: ['acceptEdits', 'plan'] })
    act(() => useRoomsStore.setState({ adapters: [claude] }))
    expect(modelSelect()).toBeNull()
    expect(modeSelect()).toBeTruthy()
    expect(submitButton().disabled).toBe(false)
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(api.createRoom.mock.calls[0]?.[0].participants).toEqual([
      { name: 'Builder', adapterId: 'claude' }
    ])
  })

  it('enables fast mode for supportsFastMode or a priority tier and disables neither', async () => {
    const user = userEvent.setup()
    useRoomsStore.setState({ adapters: [CODEX] })
    renderDialog()
    await fillParticipant()
    await chooseOption(user, adapterSelect(), label('rooms.adapter.codex'))
    expect(fastSwitch()!.disabled).toBe(true)

    await chooseOption(user, modelSelect()!, 'GPT-5')
    expect(fastSwitch()!.disabled).toBe(false)
    fireEvent.click(fastSwitch()!)
    expect(fastSwitch()!.getAttribute('aria-checked')).toBe('true')

    await chooseOption(user, modelSelect()!, 'GPT-5 mini')
    expect(fastSwitch()!.disabled).toBe(false)
    expect(fastSwitch()!.getAttribute('aria-checked')).toBe('false')

    await chooseOption(user, modelSelect()!, 'Plain')
    expect(fastSwitch()!.disabled).toBe(true)
    expect(fastSwitch()!.getAttribute('aria-checked')).toBe('false')
  })

  it('disables the mode select while room creation is pending', async () => {
    const user = userEvent.setup()
    const pending = deferred<Room>()
    api.createRoom.mockReturnValueOnce(pending.promise)
    renderDialog()
    await fillParticipant()
    await chooseOption(user, adapterSelect(), label('rooms.adapter.claude'))
    await chooseOption(user, modeSelect()!, label('rooms.mode.plan'))
    fireEvent.click(submitButton())
    await waitFor(() => expect(api.createRoom).toHaveBeenCalledTimes(1))
    expect(modeSelect()!.disabled).toBe(true)
    expect(adapterSelect().disabled).toBe(true)

    pending.resolve(room('created', { name: 'Mode room' }))
    await waitFor(() => expect(useRoomsStore.getState().createPending).toBe(false))
  })
})

describe('RoomCreateDialog Claude mapping', () => {
  it('shows Claude in the harness selector', async () => {
    const user = userEvent.setup()
    renderDialog()
    await fillParticipant()
    const trigger = adapterSelect()
    trigger.focus()
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('option', { name: label('rooms.adapter.claude') })).toBeTruthy()
  })
})
