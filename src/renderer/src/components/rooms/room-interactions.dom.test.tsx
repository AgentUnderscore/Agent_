// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { CODE_ROOM_PROFILE, snapshotRoomProfile } from '../../../../shared/harness/profiles'
import type {
  Room,
  RoomParticipantView,
  RoomSnapshot,
  StoredRoomEvent
} from '../../../../shared/harness/room'
import type { Receipt } from '../../../../shared/harness/runtime'
import type { RuntimeEvent } from '../../../../shared/harness/events'
import { SidebarProvider } from '@/components/ui/sidebar'
import { useAppStore } from '@/stores/app-store'
import { stopRoomsStore, useRoomsStore } from '@/stores/rooms-store'
import { RoomDetail } from './room-detail'
import { RoomsManager } from './rooms-manager'

const initialAppState = useAppStore.getState()
const initialRoomsState = useRoomsStore.getState()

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

function participant(handle: string, sessionId: string, adapterId = 'claude'): RoomParticipantView {
  return {
    handle,
    name: handle,
    kind: 'runtime',
    adapterId,
    sessionId,
    status: 'working',
    busy: true
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

type EventInput = DistributiveOmit<RuntimeEvent, 'sessionId' | 'at'> & { at?: number }

function runtime(seq: number, sessionId: string, event: EventInput): StoredRoomEvent {
  return {
    type: 'runtime',
    seq,
    at: seq,
    roomId: 'room-1',
    sessionId,
    event: { sessionId, at: seq, ...event } as RuntimeEvent
  }
}

function snapshot(events: StoredRoomEvent[], roomId = 'room-1'): RoomSnapshot {
  return {
    room: room(roomId),
    participants: [participant('builder', 'session-a'), participant('reviewer', 'session-b')],
    messages: [],
    tasks: [],
    events
  }
}

const APPROVAL = runtime(1, 'session-a', {
  type: 'approval.requested',
  approvalId: 'a1',
  title: 'Run tests',
  detail: 'npm test'
})
const QUESTION = runtime(2, 'session-b', {
  type: 'question.requested',
  questionId: 'q1',
  prompt: 'Which file?',
  options: ['one.ts', 'two.ts']
})

function accepted(): Receipt {
  return { commandId: 'c1', status: 'accepted', mode: 'respond', attemptId: 'at1' }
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
} {
  const api = {
    onRoomChanged: vi.fn(() => () => {}),
    listRooms: vi.fn(async () => [] as Room[]),
    getRoomSnapshot: vi.fn(async (): Promise<RoomSnapshot | null> => snapshot([])),
    createRoom: vi.fn(async (input: { name: string }) => room('created', { name: input.name })),
    postRoomMessage: vi.fn(async () => ({ messages: [], taskIds: [] })),
    cancelRoomTask: vi.fn(async () => []),
    listRoomAdapters: vi.fn(async () => []),
    respondRoom: vi.fn(async () => accepted() as Receipt | null)
  }
  Object.defineProperty(window, 'api', { value: api, configurable: true })
  return api
}

let api: ReturnType<typeof installApi>

beforeEach(() => {
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  useAppStore.setState({ harnessOrchestrator: true })
  api = installApi()
})

afterEach(() => {
  cleanup()
  stopRoomsStore()
  useRoomsStore.setState(initialRoomsState, true)
  useAppStore.setState(initialAppState, true)
  vi.restoreAllMocks()
})

async function renderManagerWith(snapshotData: RoomSnapshot): Promise<void> {
  api.listRooms.mockResolvedValue([snapshotData.room])
  api.getRoomSnapshot.mockResolvedValue(snapshotData)
  render(
    <SidebarProvider>
      <RoomsManager />
    </SidebarProvider>
  )
  await waitFor(() => expect(useRoomsStore.getState().rooms).not.toBeNull())
  act(() => useRoomsStore.getState().selectRoom(snapshotData.room.id))
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: label('rooms.policy') })).toBeTruthy()
  )
}

function buttonStarting(prefix: string, contextPart: string): HTMLButtonElement {
  return screen.getByRole('button', {
    name: (name) => name.startsWith(prefix) && name.includes(contextPart)
  }) as HTMLButtonElement
}

function questionInput(): HTMLInputElement {
  return screen.getByLabelText(label('rooms.interaction.answer')) as HTMLInputElement
}

describe('RoomInteractions layout and rows', () => {
  it('places the section after participants before tasks and shows the empty state', async () => {
    await renderManagerWith(snapshot([]))
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent)
    expect(headings).toEqual([
      label('rooms.policy'),
      label('rooms.participants'),
      label('rooms.interaction.title'),
      label('rooms.tasks'),
      label('rooms.transcript')
    ])
    expect(screen.getByText(label('rooms.interaction.empty'))).toBeTruthy()
  })

  it('is hidden while the rooms flag is off', () => {
    useAppStore.setState({ harnessOrchestrator: false })
    render(<RoomDetail snapshot={snapshot([APPROVAL])} />)
    expect(screen.queryByRole('heading', { name: label('rooms.interaction.title') })).toBeNull()
    expect(screen.queryByText('Run tests')).toBeNull()
  })

  it('shows approval and question details, wrapping classes and contextual names', () => {
    render(<RoomDetail snapshot={snapshot([APPROVAL, QUESTION])} />)
    expect(
      screen.getByText(
        label('rooms.interaction.participant', {
          handle: 'builder',
          harness: label('rooms.adapter.claude')
        })
      )
    ).toBeTruthy()
    expect(screen.getByText('Run tests')).toBeTruthy()
    expect(screen.getByText('npm test')).toBeTruthy()
    expect(screen.getByText(label('rooms.interaction.approval'))).toBeTruthy()
    expect(screen.getByText(label('rooms.interaction.question'))).toBeTruthy()
    expect(screen.getByText('Which file?')).toBeTruthy()
    expect(screen.getByText('one.ts')).toBeTruthy()
    const option = screen.getByText('two.ts').closest('button') as HTMLButtonElement
    expect(option.className).toContain('whitespace-normal')
    expect(option.className).toContain('break-words')
    expect(option.type).toBe('button')
    const approve = buttonStarting(label('rooms.interaction.approve'), '@builder')
    expect(approve.type).toBe('button')
    expect(buttonStarting(label('rooms.interaction.deny'), '@builder').type).toBe('button')
    const container = document.querySelector('[class*="@container/interactions"]') as HTMLElement
    expect(container).toBeTruthy()
    const input = questionInput()
    const wrapper = input
      .closest('form')
      ?.querySelector('[class*="@[480px]/interactions:flex-row"]')
    expect(wrapper).toBeTruthy()
    expect(wrapper?.className).toContain('flex-col')
    const heading = screen.getByRole('heading', { name: label('rooms.interaction.title') })
    const list = within(heading.closest('section') as HTMLElement).getByRole('list')
    expect(list.getAttribute('aria-labelledby')).toBe(heading.id)
  })
})

describe('RoomInteractions actions', () => {
  it('submits an approval with per-prompt pending and keeps other prompts actionable', async () => {
    const initial = snapshot([APPROVAL, QUESTION])
    const answered = snapshot([QUESTION])
    await renderManagerWith(initial)
    const pending = deferred<Receipt | null>()
    api.respondRoom.mockReturnValueOnce(pending.promise)
    api.getRoomSnapshot.mockResolvedValue(answered)

    fireEvent.click(buttonStarting(label('rooms.interaction.approve'), '@builder'))
    await waitFor(() =>
      expect(api.respondRoom).toHaveBeenCalledWith({
        roomId: 'room-1',
        handle: 'builder',
        response: { kind: 'approval', approvalId: 'a1', decision: 'approved' }
      })
    )
    const row = screen.getByText('Run tests').closest('li') as HTMLElement
    expect(within(row).getByText(label('rooms.interaction.pending'))).toBeTruthy()
    expect(row.getAttribute('aria-busy')).toBe('true')
    expect(buttonStarting(label('rooms.interaction.approve'), '@builder').disabled).toBe(true)
    expect(buttonStarting(label('rooms.interaction.deny'), '@builder').disabled).toBe(true)
    expect(screen.getByText('one.ts').closest('button')?.disabled).toBe(false)

    pending.resolve(accepted())
    await waitFor(() => expect(screen.queryByText('Run tests')).toBeNull())
    expect(screen.getByText(label('rooms.interaction.submitted'))).toBeTruthy()
  })

  it('submits an option answer immediately and disables only that question while pending', async () => {
    const initial = snapshot([QUESTION])
    const pending = deferred<Receipt | null>()
    api.respondRoom.mockReturnValueOnce(pending.promise)
    await renderManagerWith(initial)

    const option = screen.getByText('two.ts').closest('button') as HTMLButtonElement
    fireEvent.click(option)
    await waitFor(() =>
      expect(api.respondRoom).toHaveBeenCalledWith({
        roomId: 'room-1',
        handle: 'reviewer',
        response: { kind: 'question', questionId: 'q1', answer: 'two.ts' }
      })
    )
    expect(option.disabled).toBe(true)
    expect(questionInput().disabled).toBe(true)
    expect(buttonStarting(label('rooms.interaction.pending'), '@reviewer').disabled).toBe(true)
    pending.resolve(accepted())
    await waitFor(() => expect(option.disabled).toBe(false))
  })

  it('submits trimmed text on Enter, ignores blank Enter and clears row errors on retry', async () => {
    const data = snapshot([QUESTION])
    await renderManagerWith(data)
    const input = questionInput()
    const submit = buttonStarting(label('rooms.interaction.submit'), '@reviewer')
    expect(submit.disabled).toBe(true)
    const promptId = (input.getAttribute('aria-describedby') ?? '').split(' ')[0]
    expect(document.getElementById(promptId)?.textContent).toBe('Which file?')

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(api.respondRoom).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: '  answer  ' } })
    expect(submit.disabled).toBe(false)
    api.respondRoom.mockRejectedValueOnce(new Error('boom'))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() =>
      expect(api.respondRoom).toHaveBeenCalledWith({
        roomId: 'room-1',
        handle: 'reviewer',
        response: { kind: 'question', questionId: 'q1', answer: 'answer' }
      })
    )
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('rooms.interaction.error', { error: 'boom' }))
    const described = (input.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
    expect(described.some((text) => text.includes('boom'))).toBe(true)
    await waitFor(() => expect(questionInput().disabled).toBe(false))

    api.respondRoom.mockResolvedValueOnce(accepted())
    fireEvent.click(buttonStarting(label('rooms.interaction.submit'), '@reviewer'))
    await waitFor(() => expect(api.respondRoom).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })

  it('shows unavailable and rejected receipt errors as failures, never as success', async () => {
    await renderManagerWith(snapshot([QUESTION]))
    api.respondRoom.mockResolvedValueOnce(null)
    fireEvent.click(screen.getByText('one.ts').closest('button') as HTMLButtonElement)
    const unavailable = await screen.findByRole('alert')
    expect(unavailable.textContent).toContain(label('rooms.interaction.unavailable'))
    expect(screen.queryByText(label('rooms.interaction.submitted'))).toBeNull()

    api.respondRoom.mockResolvedValueOnce({
      commandId: 'c2',
      status: 'rejected',
      mode: 'respond',
      attemptId: 'at2',
      reason: 'too late'
    })
    fireEvent.click(screen.getByText('two.ts').closest('button') as HTMLButtonElement)
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        label('rooms.interaction.rejected', { error: 'too late' })
      )
    )
  })

  it('offers a refresh action when an unavailable prompt remains after refresh', async () => {
    await renderManagerWith(snapshot([QUESTION]))
    api.respondRoom.mockResolvedValueOnce(null)
    fireEvent.click(screen.getByText('one.ts').closest('button') as HTMLButtonElement)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(label('rooms.interaction.unavailable'))

    const retry = screen.getByRole('button', {
      name: (name) => name.startsWith(label('rooms.retry')) && name.includes('@reviewer')
    })
    const calls = api.getRoomSnapshot.mock.calls.length
    fireEvent.click(retry)
    await waitFor(() => expect(api.getRoomSnapshot.mock.calls.length).toBe(calls + 1))
  })

  it('re-announces each identical submitted response through the live region', async () => {
    await renderManagerWith(snapshot([APPROVAL, QUESTION]))
    api.getRoomSnapshot
      .mockResolvedValueOnce(snapshot([QUESTION]))
      .mockResolvedValueOnce(snapshot([]))
    api.respondRoom.mockResolvedValue(accepted())

    fireEvent.click(buttonStarting(label('rooms.interaction.approve'), '@builder'))
    await waitFor(() => expect(screen.queryByText('Run tests')).toBeNull())
    const live = document.querySelector('p[role="status"][aria-live="polite"]') as HTMLElement
    await waitFor(() => expect(live.textContent).toBe(label('rooms.interaction.submitted')))
    const firstAnnouncement = live.querySelector('span')
    expect(firstAnnouncement).toBeTruthy()

    fireEvent.click(screen.getByText('one.ts').closest('button') as HTMLButtonElement)
    await waitFor(() => expect(screen.queryByText('Which file?')).toBeNull())
    await waitFor(() => expect(live.textContent).toBe(label('rooms.interaction.submitted')))
    expect(live.querySelector('span')).not.toBe(firstAnnouncement)
  })
})

describe('RoomInteractions focus and drafts', () => {
  it('moves focus to the next prompt when the focused prompt disappears', async () => {
    const first = runtime(1, 'session-a', {
      type: 'approval.requested',
      approvalId: 'a1',
      title: 'First'
    })
    const second = runtime(2, 'session-b', {
      type: 'approval.requested',
      approvalId: 'a2',
      title: 'Second'
    })
    await renderManagerWith(snapshot([first, second]))
    api.getRoomSnapshot.mockResolvedValue(snapshot([second]))

    const approve = buttonStarting(label('rooms.interaction.approve'), '@builder')
    approve.focus()
    expect(document.activeElement).toBe(approve)
    fireEvent.click(approve)
    await waitFor(() => expect(screen.queryByText('First')).toBeNull())
    await waitFor(() => expect(document.activeElement?.tagName).toBe('LI'))
    expect(document.activeElement?.textContent).toContain('Second')
  })

  it('moves focus to the section heading when no next prompt remains', async () => {
    await renderManagerWith(snapshot([APPROVAL]))
    api.getRoomSnapshot.mockResolvedValue(snapshot([]))
    const approve = buttonStarting(label('rooms.interaction.approve'), '@builder')
    approve.focus()
    fireEvent.click(approve)
    await waitFor(() => expect(screen.queryByText('Run tests')).toBeNull())
    const heading = screen.getByRole('heading', { name: label('rooms.interaction.title') })
    await waitFor(() => expect(document.activeElement).toBe(heading))
  })

  it('discards a question draft when the prompt is removed or the room changes', () => {
    const first = snapshot([QUESTION], 'room-1')
    const view = render(<RoomDetail snapshot={first} />)
    const input = questionInput()
    fireEvent.change(input, { target: { value: 'typed' } })
    expect(questionInput().value).toBe('typed')

    view.rerender(<RoomDetail snapshot={snapshot([], 'room-1')} />)
    expect(screen.queryByLabelText(label('rooms.interaction.answer'))).toBeNull()
    view.rerender(<RoomDetail snapshot={snapshot([QUESTION], 'room-1')} />)
    expect(questionInput().value).toBe('')

    fireEvent.change(questionInput(), { target: { value: 'room one' } })
    view.rerender(<RoomDetail snapshot={snapshot([QUESTION], 'room-2')} />)
    expect(questionInput().value).toBe('')
  })

  it('treats a new request reusing the same prompt id as a new row with an empty draft', () => {
    const first = snapshot([
      runtime(1, 'session-b', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Turn one',
        turnId: 't1'
      })
    ])
    const view = render(<RoomDetail snapshot={first} />)
    const input = questionInput()
    fireEvent.change(input, { target: { value: 'old draft' } })
    expect(questionInput().value).toBe('old draft')

    const reused = snapshot([
      runtime(1, 'session-b', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Turn one',
        turnId: 't1'
      }),
      runtime(2, 'session-b', {
        type: 'question.answered',
        questionId: 'q1',
        answer: 'a',
        turnId: 't1'
      }),
      runtime(3, 'session-b', {
        type: 'question.requested',
        questionId: 'q1',
        prompt: 'Turn two',
        turnId: 't2'
      })
    ])
    view.rerender(<RoomDetail snapshot={reused} />)
    expect(screen.getByText('Turn two')).toBeTruthy()
    expect(questionInput().value).toBe('')
  })
})
