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
  RoomParticipantView,
  RoomSnapshot
} from '../../../../shared/harness/room'
import type { Message, Task, TaskState } from '../../../../shared/harness/domain'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useAppStore } from '@/stores/app-store'
import { stopRoomsStore, useRoomsStore } from '@/stores/rooms-store'
import { RoomsManager } from './rooms-manager'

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

function participant(
  handle: string,
  patch: Partial<RoomParticipantView> = {}
): RoomParticipantView {
  return {
    handle,
    name: handle,
    kind: 'runtime',
    adapterId: 'opencode',
    status: 'idle',
    busy: false,
    ...patch
  }
}

function snapshot(roomId = 'room-1', patch: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    room: room(roomId),
    participants: [],
    messages: [],
    tasks: [],
    events: [],
    ...patch
  }
}

function message(id: string, from: string, to: string, text: string, createdAt: number): Message {
  return {
    id,
    contextId: 'room-1',
    taskId: null,
    from,
    to,
    parts: [{ kind: 'text', text }],
    createdAt
  }
}

function task(id: string, state: TaskState, patch: Partial<Task> = {}): Task {
  return {
    id,
    contextId: 'room-1',
    parentTaskId: null,
    from: 'user',
    to: 'builder',
    status: { state, updatedAt: 1 },
    artifacts: [],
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

interface FakeApi {
  api: {
    onRoomChanged: ReturnType<typeof vi.fn>
    listRooms: ReturnType<typeof vi.fn>
    getRoomSnapshot: ReturnType<typeof vi.fn>
    createRoom: ReturnType<typeof vi.fn>
    postRoomMessage: ReturnType<typeof vi.fn>
    cancelRoomTask: ReturnType<typeof vi.fn>
    respondRoom: ReturnType<typeof vi.fn>
  }
  unsubscribe: ReturnType<typeof vi.fn>
}

function installApi(): FakeApi {
  const unsubscribe = vi.fn()
  const api = {
    onRoomChanged: vi.fn(() => unsubscribe),
    listRooms: vi.fn(async () => [] as Room[]),
    getRoomSnapshot: vi.fn(async (roomId: string) => snapshot(roomId)),
    createRoom: vi.fn(async (input: CreateRoomInput) => room('created', { name: input.name })),
    postRoomMessage: vi.fn(async (): Promise<PostRoomMessageResult> => ({
      messages: [],
      taskIds: []
    })),
    cancelRoomTask: vi.fn(async () => [] as Task[]),
    respondRoom: vi.fn(async () => null)
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return { api, unsubscribe }
}

let api: FakeApi['api']
let unsubscribe: FakeApi['unsubscribe']

beforeEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useAppStore.setState({ harnessOrchestrator: true })
  const installed = installApi()
  api = installed.api
  unsubscribe = installed.unsubscribe
})

afterEach(() => {
  cleanup()
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

function renderManager(): ReturnType<typeof render> {
  return render(
    <SidebarProvider>
      <RoomsManager />
    </SidebarProvider>
  )
}

function section(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title })
  return heading.closest('section') as HTMLElement
}

async function renderManagerWith(snapshotData: RoomSnapshot): Promise<void> {
  api.listRooms.mockResolvedValue([snapshotData.room])
  api.getRoomSnapshot.mockResolvedValue(snapshotData)
  renderManager()
  await waitFor(() => expect(useRoomsStore.getState().rooms).not.toBeNull())
  act(() => useRoomsStore.getState().selectRoom(snapshotData.room.id))
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: label('rooms.policy') })).toBeTruthy()
  )
}

describe('RoomsManager lifecycle and states', () => {
  it('subscribes while mounted, prompts to select a room and unsubscribes on unmount', async () => {
    const view = renderManager()

    expect(screen.getByText(label('rooms.select'))).toBeTruthy()
    await waitFor(() => expect(api.listRooms).toHaveBeenCalledTimes(1))
    expect(api.onRoomChanged).toHaveBeenCalledTimes(1)

    view.unmount()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('shows a loading status while the selected snapshot is pending', async () => {
    api.listRooms.mockResolvedValue([room('r1')])
    const pending = deferred<RoomSnapshot | null>()
    api.getRoomSnapshot.mockReturnValueOnce(pending.promise)
    renderManager()
    await waitFor(() => expect(useRoomsStore.getState().rooms).not.toBeNull())

    act(() => useRoomsStore.getState().selectRoom('r1'))
    expect(screen.getByText(label('rooms.detailLoading'))).toBeTruthy()

    pending.resolve(snapshot('r1'))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: label('rooms.policy') })).toBeTruthy()
    )
  })

  it('shows a snapshot error and retries without leaving the error behind', async () => {
    api.listRooms.mockResolvedValue([room('r1')])
    api.getRoomSnapshot
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(snapshot('r1'))
    renderManager()
    await waitFor(() => expect(useRoomsStore.getState().rooms).not.toBeNull())
    act(() => useRoomsStore.getState().selectRoom('r1'))

    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(label('rooms.detailError'))).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: label('rooms.retry') }) as HTMLButtonElement).disabled
    ).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: label('rooms.retry') }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: label('rooms.policy') })).toBeTruthy()
    )
    expect(screen.queryByRole('alert')).toBeNull()
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)
  })

  it('shows the missing state for a null snapshot and refreshes rooms on request', async () => {
    api.listRooms.mockResolvedValue([room('r1')])
    api.getRoomSnapshot.mockResolvedValueOnce(null).mockResolvedValueOnce(snapshot('r1'))
    renderManager()
    await waitFor(() => expect(useRoomsStore.getState().rooms).not.toBeNull())
    act(() => useRoomsStore.getState().selectRoom('r1'))

    await waitFor(() => expect(screen.getByText(label('rooms.missing'))).toBeTruthy())
    expect(useRoomsStore.getState().selectedRoomId).toBe('r1')

    fireEvent.click(screen.getByRole('button', { name: label('rooms.refresh') }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: label('rooms.policy') })).toBeTruthy()
    )
    expect(api.listRooms).toHaveBeenCalledTimes(2)
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)
  })
})

describe('RoomsManager detail content', () => {
  it('renders policy, participants, tasks, artifacts, history and transcript', async () => {
    const historyMessage = message('m-history', 'builder', 'user', 'history note', 1000)
    const snapshotData = snapshot('room-1', {
      room: room('room-1', { projectFolder: '/projects/demo' }),
      participants: [
        participant('builder', {
          name: 'Builder',
          status: 'working',
          busy: true
        }),
        participant('reviewer', { name: 'Reviewer', status: 'idle', busy: false })
      ],
      tasks: [
        task('t1', 'working', {
          parentTaskId: 'p1',
          status: { state: 'working', message: 'Doing work', updatedAt: 2 },
          artifacts: [
            {
              artifactId: 'a1',
              name: 'Patch diff',
              description: 'A ready patch',
              parts: [
                { kind: 'text', text: 'artifact text' },
                { kind: 'file', uri: 'file:///diff.patch', name: 'diff.patch' }
              ]
            }
          ],
          history: [historyMessage]
        })
      ],
      messages: [
        historyMessage,
        message('m-old', 'user', 'builder', 'older message', 1500),
        message('m-new', 'builder', 'user', 'newer message', 2000)
      ]
    })
    await renderManagerWith(snapshotData)

    const policy = section(label('rooms.policy'))
    expect(within(policy).getByText('Code room (code)')).toBeTruthy()
    expect(within(policy).getByText('/projects/demo')).toBeTruthy()
    expect(within(policy).getByText('/workspace/room-1 · worktree')).toBeTruthy()
    expect(within(policy).getByText('filesystem')).toBeTruthy()
    expect(within(policy).getByText('Scopes: fs.read, fs.write')).toBeTruthy()
    expect(within(policy).getByText('Maximum risk: mutate')).toBeTruthy()
    expect(within(policy).getByText(label('rooms.policy.approvals'))).toBeTruthy()
    expect(within(policy).getByText('destructive, spend')).toBeTruthy()
    expect(within(policy).getByText('Maximum duration per task (ms)')).toBeTruthy()
    expect(within(policy).getByText('1800000')).toBeTruthy()

    const participants = section(label('rooms.participants'))
    expect(within(participants).getByText('Builder · @builder')).toBeTruthy()
    expect(within(participants).getByText('Reviewer · @reviewer')).toBeTruthy()
    expect(within(participants).getByText(label('rooms.participantStatus.working'))).toBeTruthy()
    expect(within(participants).getByText(label('rooms.busy'))).toBeTruthy()
    expect(within(participants).getByText(label('rooms.notBusy'))).toBeTruthy()

    const tasks = section(label('rooms.tasks'))
    expect(within(tasks).getByText('Task t1')).toBeTruthy()
    expect(within(tasks).getByText('user → builder')).toBeTruthy()
    expect(within(tasks).getByText('Parent task: p1')).toBeTruthy()
    expect(within(tasks).getByText('Doing work')).toBeTruthy()
    expect(
      within(tasks).getByRole('button', { name: label('rooms.task.cancel', { id: 't1' }) })
    ).toBeTruthy()
    expect(within(tasks).getByText(label('rooms.artifacts'))).toBeTruthy()
    expect(within(tasks).getByText('Patch diff')).toBeTruthy()
    expect(within(tasks).getByText(label('rooms.artifact', { id: 'a1' }))).toBeTruthy()
    expect(within(tasks).getByText('A ready patch')).toBeTruthy()
    expect(within(tasks).getByText('artifact text')).toBeTruthy()
    expect(
      within(tasks).getByText(
        label('rooms.part.file', { name: 'diff.patch', uri: 'file:///diff.patch' })
      )
    ).toBeTruthy()
    expect(within(tasks).queryByText(label('rooms.history'))).toBeNull()
    expect(within(tasks).queryByText('history note')).toBeNull()

    const transcript = section(label('rooms.transcript'))
    expect(within(transcript).getAllByText('history note')).toHaveLength(1)
    expect(within(transcript).getByText('older message')).toBeTruthy()
    expect(within(transcript).getByText('newer message')).toBeTruthy()
    const entries = within(transcript).getAllByRole('listitem')
    const historyIndex = entries.findIndex((entry) => entry.textContent?.includes('history note'))
    const olderIndex = entries.findIndex((entry) => entry.textContent?.includes('older message'))
    const newerIndex = entries.findIndex((entry) => entry.textContent?.includes('newer message'))
    expect(historyIndex).toBeGreaterThan(-1)
    expect(olderIndex).toBeGreaterThan(historyIndex)
    expect(newerIndex).toBeGreaterThan(olderIndex)
  })

  it('shows adapter labels, unknown ids and models while omitting human adapter metadata', async () => {
    const snapshotData = snapshot('room-1', {
      participants: [
        participant('builder', { name: 'Builder', adapterId: 'opencode' }),
        participant('reviewer', {
          name: 'Reviewer',
          adapterId: 'codex',
          model: 'gpt-5',
          metadata: { reasoningEffort: 'high' }
        }),
        participant('custom', { name: 'Custom', adapterId: 'constructor' }),
        participant('acp', { name: 'Agy', adapterId: 'acp:agy' }),
        participant('owner', {
          name: 'Owner',
          kind: 'human',
          adapterId: 'codex',
          model: 'gpt-5'
        })
      ]
    })
    await renderManagerWith(snapshotData)

    const participants = section(label('rooms.participants'))
    expect(
      within(participants).getByText(
        label('rooms.participantAdapter', { adapter: label('rooms.adapter.opencode') })
      )
    ).toBeTruthy()
    expect(
      within(participants).getByText(
        label('rooms.participantAdapter', { adapter: label('rooms.adapter.codex') })
      )
    ).toBeTruthy()
    expect(
      within(participants).getByText(label('rooms.participantAdapter', { adapter: 'constructor' }))
    ).toBeTruthy()
    expect(
      within(participants).getByText(
        label('rooms.participantAdapter', {
          adapter: label('rooms.adapter.acp', { id: 'agy' })
        })
      )
    ).toBeTruthy()
    expect(
      within(participants).getByText(label('rooms.participantModel', { model: 'gpt-5' }))
    ).toBeTruthy()
    expect(within(participants).queryByText('high')).toBeNull()

    const ownerRow = within(participants)
      .getByText(label('rooms.participant', { name: 'Owner', handle: 'owner' }))
      .closest('li') as HTMLElement
    expect(within(ownerRow).queryByText(/Harness:/)).toBeNull()
    expect(within(ownerRow).queryByText(/Model:/)).toBeNull()
  })

  it('hides only artifacts whose full content is already rendered in the transcript', async () => {
    const resultMessage: Message = {
      ...message('m-result', 'builder', 'user', 'result ready', 1000),
      metadata: { artifacts: ['a1', { artifactId: 'a2' }, 'a3'] }
    }
    const fileMessage: Message = {
      id: 'm-file',
      contextId: 'room-1',
      taskId: null,
      from: 'builder',
      to: 'user',
      parts: [{ kind: 'file', uri: 'file:///out.txt', name: 'out.txt' }],
      createdAt: 1100,
      metadata: { artifacts: ['a4'] }
    }
    const snapshotData = snapshot('room-1', {
      participants: [participant('builder')],
      messages: [resultMessage, fileMessage],
      tasks: [
        task('t1', 'completed', {
          artifacts: [
            {
              artifactId: 'a1',
              name: 'Summary artifact',
              parts: [{ kind: 'text', text: 'result ready' }]
            },
            {
              artifactId: 'a2',
              name: 'Unrendered file',
              parts: [{ kind: 'file', uri: 'file:///diff.patch', name: 'diff.patch' }]
            },
            {
              artifactId: 'a3',
              name: 'Unrendered data',
              parts: [{ kind: 'data', data: { ok: true } }]
            },
            {
              artifactId: 'a4',
              name: 'Rendered file artifact',
              parts: [{ kind: 'file', uri: 'file:///out.txt', name: 'out.txt' }]
            },
            {
              artifactId: 'a5',
              name: 'Kept artifact',
              description: 'Still here',
              parts: [{ kind: 'text', text: 'kept text' }]
            }
          ]
        })
      ]
    })
    await renderManagerWith(snapshotData)

    const tasks = section(label('rooms.tasks'))
    expect(within(tasks).queryByText(label('rooms.artifact', { id: 'a1' }))).toBeNull()
    expect(within(tasks).queryByText('Summary artifact')).toBeNull()
    expect(within(tasks).getByText(label('rooms.artifact', { id: 'a2' }))).toBeTruthy()
    expect(within(tasks).getByText('Unrendered file')).toBeTruthy()
    expect(within(tasks).getByText(label('rooms.artifact', { id: 'a3' }))).toBeTruthy()
    expect(within(tasks).getByText('Unrendered data')).toBeTruthy()
    expect(within(tasks).queryByText(label('rooms.artifact', { id: 'a4' }))).toBeNull()
    expect(within(tasks).queryByText('Rendered file artifact')).toBeNull()
    expect(within(tasks).getByText(label('rooms.artifact', { id: 'a5' }))).toBeTruthy()
    expect(within(tasks).getByText('Kept artifact')).toBeTruthy()
    expect(within(tasks).getByText('Still here')).toBeTruthy()
    expect(within(tasks).getByText('kept text')).toBeTruthy()

    const transcript = section(label('rooms.transcript'))
    expect(within(transcript).getByText('result ready')).toBeTruthy()
    expect(
      within(transcript).getByText(
        label('rooms.part.file', { name: 'out.txt', uri: 'file:///out.txt' })
      )
    ).toBeTruthy()
  })

  it('keeps unique task history while showing a duplicated history message once in the transcript', async () => {
    const duplicate = message('m-dup', 'builder', 'user', 'duplicate note', 1000)
    const unique = message('m-unique', 'builder', 'user', 'unique history', 900)
    const snapshotData = snapshot('room-1', {
      participants: [participant('builder')],
      messages: [duplicate],
      tasks: [task('t1', 'completed', { history: [duplicate, unique] })]
    })
    await renderManagerWith(snapshotData)

    const tasks = section(label('rooms.tasks'))
    expect(within(tasks).getByText(label('rooms.history'))).toBeTruthy()
    expect(within(tasks).queryByText('duplicate note')).toBeNull()
    expect(within(tasks).getByText('unique history')).toBeTruthy()

    const transcript = section(label('rooms.transcript'))
    expect(within(transcript).getAllByText('duplicate note')).toHaveLength(1)
    expect(within(transcript).queryByText('unique history')).toBeNull()
  })

  it('cancels only non-terminal tasks', async () => {
    const states: TaskState[] = [
      'submitted',
      'working',
      'input-required',
      'auth-required',
      'completed',
      'failed',
      'canceled',
      'rejected'
    ]
    const cancelable = new Set<TaskState>([
      'submitted',
      'working',
      'input-required',
      'auth-required'
    ])
    const snapshotData = snapshot('room-1', {
      participants: [participant('builder')],
      tasks: states.map((state, index) => task(`task-${index}`, state))
    })
    await renderManagerWith(snapshotData)

    states.forEach((state, index) => {
      const id = `task-${index}`
      const cancel = screen.queryByRole('button', {
        name: label('rooms.task.cancel', { id })
      })
      if (cancelable.has(state)) {
        expect(cancel, `${state} should be cancelable`).toBeTruthy()
      } else {
        expect(cancel, `${state} should not be cancelable`).toBeNull()
      }
    })
  })

  it('disables only the clicked task while cancel is pending and refreshes the snapshot', async () => {
    const snapshotData = snapshot('room-1', {
      participants: [participant('builder')],
      tasks: [task('t1', 'working'), task('t2', 'working')]
    })
    const pending = deferred<Task[]>()
    await renderManagerWith(snapshotData)
    api.cancelRoomTask.mockReturnValueOnce(pending.promise)

    fireEvent.click(screen.getByRole('button', { name: label('rooms.task.cancel', { id: 't1' }) }))
    await waitFor(() =>
      expect(api.cancelRoomTask).toHaveBeenCalledWith({ roomId: 'room-1', taskId: 't1' })
    )

    const canceling = screen.getByRole('button', {
      name: label('rooms.task.canceling')
    }) as HTMLButtonElement
    expect(canceling.disabled).toBe(true)
    const other = screen.getByRole('button', {
      name: label('rooms.task.cancel', { id: 't2' })
    }) as HTMLButtonElement
    expect(other.disabled).toBe(false)

    pending.resolve([])
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: label('rooms.task.cancel', { id: 't1' }) })
      ).toBeTruthy()
    )
    expect(screen.queryByRole('button', { name: label('rooms.task.canceling') })).toBeNull()
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)
    expect(screen.getByText(label('rooms.task.alreadyDecided'))).toBeTruthy()
    expect(screen.queryByText(label('rooms.task.cancelRequested', { id: 't1' }))).toBeNull()
  })

  it('keeps the cancel error visible on a terminal task after the snapshot refresh', async () => {
    const working = snapshot('room-1', {
      participants: [participant('builder')],
      tasks: [task('t1', 'working')]
    })
    const terminal = snapshot('room-1', {
      participants: [participant('builder')],
      tasks: [task('t1', 'completed')]
    })
    api.listRooms.mockResolvedValue([working.room])
    api.getRoomSnapshot.mockResolvedValueOnce(working).mockResolvedValueOnce(terminal)
    api.cancelRoomTask.mockRejectedValueOnce(new Error('timeout'))
    renderManager()
    await waitFor(() => expect(useRoomsStore.getState().rooms).not.toBeNull())
    act(() => useRoomsStore.getState().selectRoom('room-1'))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: label('rooms.policy') })).toBeTruthy()
    )

    fireEvent.click(screen.getByRole('button', { name: label('rooms.task.cancel', { id: 't1' }) }))

    const alert = await screen.findByRole('alert')
    expect(
      within(alert).getByText(label('rooms.task.cancelError', { error: 'timeout' }))
    ).toBeTruthy()
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: label('rooms.task.cancel', { id: 't1' }) })
      ).toBeNull()
    )
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)
    const tasks = section(label('rooms.tasks'))
    expect(within(tasks).getByText(label('rooms.taskState.completed'))).toBeTruthy()
    expect(within(tasks).getByRole('alert').textContent).toContain(
      label('rooms.task.cancelError', { error: 'timeout' })
    )
  })

  it('shows a per-task cancel error and re-enables the action', async () => {
    const snapshotData = snapshot('room-1', {
      participants: [participant('builder')],
      tasks: [task('t1', 'working')]
    })
    api.cancelRoomTask.mockRejectedValueOnce(new Error('timeout'))
    await renderManagerWith(snapshotData)

    fireEvent.click(screen.getByRole('button', { name: label('rooms.task.cancel', { id: 't1' }) }))

    const alert = await screen.findByRole('alert')
    expect(
      within(alert).getByText(label('rooms.task.cancelError', { error: 'timeout' }))
    ).toBeTruthy()
    expect(
      (
        screen.getByRole('button', {
          name: label('rooms.task.cancel', { id: 't1' })
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false)
    expect(api.cancelRoomTask).toHaveBeenCalledTimes(1)
    expect(api.getRoomSnapshot).toHaveBeenCalledTimes(2)
  })
})

describe('RoomsManager composer', () => {
  const composerSnapshot = (): RoomSnapshot =>
    snapshot('room-1', {
      participants: [participant('builder'), participant('reviewer')]
    })

  it('shows mention hints from participant handles and sends on Enter', async () => {
    api.postRoomMessage.mockResolvedValueOnce({ messages: [], taskIds: [] })
    await renderManagerWith(composerSnapshot())

    expect(screen.getByText(label('rooms.composer.mention', { handle: 'builder' }))).toBeTruthy()
    expect(screen.getByText(label('rooms.composer.mention', { handle: 'reviewer' }))).toBeTruthy()

    const textarea = screen.getByLabelText(label('rooms.composer.label')) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Please review' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })

    await waitFor(() =>
      expect(api.postRoomMessage).toHaveBeenCalledWith({
        roomId: 'room-1',
        text: 'Please review'
      })
    )
    await waitFor(() => expect(textarea.value).toBe(''))
    expect(screen.getByText(label('rooms.composer.sent'))).toBeTruthy()
  })

  it('inserts a newline on Shift+Enter without sending', async () => {
    const user = userEvent.setup()
    await renderManagerWith(composerSnapshot())
    const textarea = screen.getByLabelText(label('rooms.composer.label')) as HTMLTextAreaElement

    await user.click(textarea)
    await user.type(textarea, 'line one{Shift>}{Enter}{/Shift}line two')

    expect(textarea.value).toBe('line one\nline two')
    expect(api.postRoomMessage).not.toHaveBeenCalled()
  })

  it('keeps the draft and shows allFailed when no target accepts the message', async () => {
    api.postRoomMessage
      .mockResolvedValueOnce({
        messages: [],
        taskIds: [],
        failures: [{ handle: 'builder', error: 'timeout' }]
      })
      .mockResolvedValueOnce({ messages: [], taskIds: [] })
    await renderManagerWith(composerSnapshot())
    const textarea = screen.getByLabelText(label('rooms.composer.label')) as HTMLTextAreaElement

    fireEvent.change(textarea, { target: { value: 'Please review' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })

    const alert = await screen.findByRole('alert')
    expect(
      within(alert).getByText(
        label('rooms.composer.allFailed', { handles: 'builder', error: 'timeout' })
      )
    ).toBeTruthy()
    expect(textarea.value).toBe('Please review')
    await waitFor(() => expect(useRoomsStore.getState().postPending['room-1']).toBe(false))

    fireEvent.keyDown(textarea, { key: 'Enter' })

    await waitFor(() => expect(api.postRoomMessage).toHaveBeenCalledTimes(2))
    expect(api.postRoomMessage).toHaveBeenNthCalledWith(2, {
      roomId: 'room-1',
      text: 'Please review',
      targets: ['builder']
    })
    await waitFor(() => expect(textarea.value).toBe(''))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows partialError when some work was accepted despite a target failure', async () => {
    api.postRoomMessage.mockResolvedValueOnce({
      messages: [message('m-accepted', 'user', 'builder', 'accepted', 1000)],
      taskIds: [],
      failures: [{ handle: 'reviewer', error: 'refused' }]
    })
    await renderManagerWith(composerSnapshot())
    const textarea = screen.getByLabelText(label('rooms.composer.label')) as HTMLTextAreaElement

    fireEvent.change(textarea, { target: { value: 'Please both' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })

    const alert = await screen.findByRole('alert')
    expect(
      within(alert).getByText(
        label('rooms.composer.partialError', { handles: 'reviewer', error: 'refused' })
      )
    ).toBeTruthy()
    expect(textarea.value).toBe('Please both')
    await waitFor(() => expect(useRoomsStore.getState().postPending['room-1']).toBe(false))
    expect(useRoomsStore.getState().postRetry['room-1']).toEqual({
      text: 'Please both',
      targets: ['reviewer']
    })
  })

  it('caps the composer textarea height and disables resize', async () => {
    await renderManagerWith(composerSnapshot())
    const textarea = screen.getByLabelText(label('rooms.composer.label')) as HTMLTextAreaElement
    expect(textarea.rows).toBe(3)
    expect(textarea.className).toContain('max-h-40')
    expect(textarea.className).toContain('resize-none')
    expect(textarea.className).toContain('overflow-y-auto')
  })

  it('keeps the draft and shows the error when sending fails', async () => {
    api.postRoomMessage.mockRejectedValueOnce(new Error('network down'))
    await renderManagerWith(composerSnapshot())
    const textarea = screen.getByLabelText(label('rooms.composer.label')) as HTMLTextAreaElement

    fireEvent.change(textarea, { target: { value: 'keep this' } })
    fireEvent.keyDown(textarea, { key: 'Enter' })

    const alert = await screen.findByRole('alert')
    expect(
      within(alert).getByText(label('rooms.composer.error', { error: 'network down' }))
    ).toBeTruthy()
    expect(textarea.value).toBe('keep this')
    expect(textarea.getAttribute('aria-invalid')).toBe('true')
    expect(api.postRoomMessage).toHaveBeenCalledTimes(1)
    const send = screen.getByRole('button', {
      name: label('rooms.composer.send')
    }) as HTMLButtonElement
    expect(send.disabled).toBe(false)
  })

  it('shows the no-participant hint when the snapshot has no handles', async () => {
    await renderManagerWith(snapshot('room-1', { participants: [] }))
    expect(screen.getByText(label('rooms.composer.noParticipants'))).toBeTruthy()
  })
})
