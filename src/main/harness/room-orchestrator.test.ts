import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { FakeTurnScript } from './fake-script'
import { FakeRuntimeAdapter } from './fake-adapter'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'
import type { HarnessSessionRecord } from './orchestrator-types'

const foundations: HarnessFoundation[] = []
const tempDirs: string[] = []

afterEach(async () => {
  for (const foundation of foundations.splice(0)) {
    await foundation.orchestrator.close()
    foundation.close()
  }
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function createHarness(adapters: FakeRuntimeAdapter[]): HarnessFoundation {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-orchestrator-'))
  tempDirs.push(workspaceRoot)
  const foundation = createHarnessFoundation(':memory:', {
    workspaceRoot,
    adapters
  })
  foundations.push(foundation)
  return foundation
}

function fake(id: string, scripts: FakeTurnScript[] = [], steer = true): FakeRuntimeAdapter {
  return new FakeRuntimeAdapter({
    id,
    scripts,
    ...(steer ? {} : { capabilities: { steer: false } })
  })
}

async function waitFor(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

function sessionFor(foundation: HarnessFoundation, handle: string): HarnessSessionRecord {
  const record = foundation.store.listSessions().find((item) => item.metadata?.handle === handle)
  if (!record) throw new Error(`No session for ${handle}`)
  return record
}

function isBusy(foundation: HarnessFoundation, roomId: string, handle: string): boolean {
  return (
    foundation.orchestrator
      .snapshot(roomId)
      ?.participants.find((participant) => participant.handle === handle)?.busy ?? false
  )
}

describe('PeerRoomOrchestrator', () => {
  it('lets a human mention A, A delegate to B, and returns the result as artifacts and messages', async () => {
    const alpha = fake('agent-a', [
      {
        steps: [
          { kind: 'approval', approvalId: 'hold-a', title: 'Working' },
          {
            kind: 'event',
            event: { type: 'text.delta', delta: 'A incorporated B result' }
          }
        ]
      }
    ])
    const beta = fake('agent-b', [
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'B finished the draft' } }] }
    ])
    const foundation = createHarness([alpha, beta])
    const room = await foundation.orchestrator.createRoom({
      name: 'Peer content room',
      profileId: 'content',
      participants: [
        { name: 'Alpha', handle: 'a', adapterId: 'agent-a' },
        { name: 'Beta', handle: 'b', adapterId: 'agent-b' }
      ]
    })
    expect(room.policy.profileId).toBe('content')
    expect(room.policy.workspace.provider).toBe('shared')

    const posted = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a please draft the launch note'
    })
    expect(posted.taskIds).toHaveLength(1)
    const rootTaskId = posted.taskIds[0]!
    await waitFor(() => {
      const hasSession = foundation.store
        .listSessions()
        .some((record) => record.metadata?.handle === 'a')
      return hasSession && isBusy(foundation, room.id, 'a')
    })
    const sessionA = sessionFor(foundation, 'a')

    const delegated = await foundation.orchestrator.delegateFromSession(
      sessionA.nativeRef ?? undefined,
      {
        to: 'b',
        instruction: 'draft the launch section',
        wait: true,
        timeoutMs: 5_000
      }
    )
    expect(delegated).toMatchObject({
      status: 'completed',
      summary: 'B finished the draft'
    })
    expect(delegated.artifacts?.[0]?.parts[0]).toEqual({
      kind: 'text',
      text: 'B finished the draft'
    })

    const afterChild = foundation.orchestrator.snapshot(room.id)!
    const child = afterChild.tasks.find((task) => task.id === delegated.taskId)!
    expect(child.parentTaskId).toBe(rootTaskId)
    expect(child.from).toBe('a')
    expect(child.to).toBe('b')
    expect(child.status.state).toBe('completed')
    expect(
      afterChild.events.some(
        (event) =>
          event.type === 'artifact' &&
          event.taskId === child.id &&
          event.artifact.parts.some(
            (part) => part.kind === 'text' && part.text === 'B finished the draft'
          )
      )
    ).toBe(true)
    expect(
      foundation.store.inbox
        .list('a')
        .some((entry) => entry.kind === 'task-result' && entry.taskId === child.id)
    ).toBe(true)

    const response = await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-a',
      decision: 'approved'
    })
    expect(response).toMatchObject({ status: 'accepted', mode: 'respond' })

    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === rootTaskId)
          ?.status.state === 'completed'
    )
    const final = foundation.orchestrator.snapshot(room.id)!
    const root = final.tasks.find((task) => task.id === rootTaskId)!
    expect(root.status.state).toBe('completed')
    expect(root.artifacts[0]?.parts[0]).toEqual({
      kind: 'text',
      text: 'A incorporated B result'
    })
    expect(
      final.events.some(
        (event) =>
          event.type === 'artifact' &&
          event.taskId === rootTaskId &&
          event.artifact.parts.some(
            (part) => part.kind === 'text' && part.text === 'A incorporated B result'
          )
      )
    ).toBe(true)
    const messageTexts = final.messages.map(
      (message) =>
        `${message.from}->${message.to}:${message.parts
          .map((part) => (part.kind === 'text' ? part.text : ''))
          .join('')}`
    )
    expect(messageTexts).toContain('user->a:@a please draft the launch note')
    expect(messageTexts).toContain('a->b:draft the launch section')
    expect(messageTexts).toContain('b->a:B finished the draft')
    expect(messageTexts).toContain('a->user:A incorporated B result')
    expect(
      foundation.store.inbox
        .list('user')
        .some((entry) => entry.kind === 'task-result' && entry.taskId === rootTaskId)
    ).toBe(true)
    await waitFor(() => final.participants.every((participant) => !participant.busy))
  })

  it.each([true, false])('delivers busy input by capability: steer=%s', async (canSteer) => {
    const alpha = fake(
      'busy-a',
      [
        {
          steps: [
            { kind: 'approval', approvalId: 'hold-busy', title: 'Busy' },
            { kind: 'event', event: { type: 'text.delta', delta: 'A done' } }
          ]
        }
      ],
      canSteer
    )
    const beta = fake('busy-b', [
      { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'B result' } }] }
    ])
    const foundation = createHarness([alpha, beta])
    const room = await foundation.orchestrator.createRoom({
      name: 'Busy room',
      profileId: 'content',
      participants: [
        { name: 'Alpha', handle: 'a', adapterId: 'busy-a' },
        { name: 'Beta', handle: 'b', adapterId: 'busy-b' }
      ]
    })
    await foundation.orchestrator.postMessage({ roomId: room.id, text: '@a start' })
    await waitFor(() => {
      const hasSession = foundation.store
        .listSessions()
        .some((record) => record.metadata?.handle === 'a')
      return hasSession && isBusy(foundation, room.id, 'a')
    })
    const sessionA = sessionFor(foundation, 'a')
    const rootTaskId = foundation.orchestrator.snapshot(room.id)!.tasks[0]!.id

    const delegated = await foundation.orchestrator.delegate(
      { roomId: room.id, from: 'a' },
      { to: 'b', instruction: 'do b', wait: false }
    )
    expect(['submitted', 'working', 'completed']).toContain(delegated.status)
    await waitFor(
      () =>
        foundation.orchestrator
          .snapshot(room.id)
          ?.tasks.find((task) => task.id === delegated.taskId)?.status.state === 'completed'
    )
    await waitFor(() => {
      const events = foundation.store.listEvents(sessionA.id)
      return canSteer
        ? events.some(
            (event) =>
              event.type === 'diagnostics' &&
              event.code === 'input.steered' &&
              event.message === 'B result'
          )
        : !events.some((event) => event.type === 'diagnostics' && event.code === 'input.steered')
    })

    await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-busy',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator.snapshot(room.id)?.tasks.find((task) => task.id === rootTaskId)
          ?.status.state === 'completed'
    )
    if (canSteer) {
      const starts = foundation.store
        .listEvents(sessionA.id)
        .filter((event) => event.type === 'turn.started')
      expect(starts).toHaveLength(1)
    } else {
      await waitFor(() =>
        foundation.store
          .listEvents(sessionA.id)
          .some((event) => event.type === 'turn.started' && event.input === 'B result')
      )
    }
  })

  it('cancels a delegated task tree and stops every active participant turn', async () => {
    const hold = (): FakeTurnScript => ({
      steps: [{ kind: 'approval', approvalId: 'hold', title: 'Hold' }]
    })
    const alpha = fake('cancel-a', [hold()])
    const beta = fake('cancel-b', [hold()])
    const gamma = fake('cancel-c', [hold()])
    const foundation = createHarness([alpha, beta, gamma])
    const room = await foundation.orchestrator.createRoom({
      name: 'Cancel room',
      profileId: 'content',
      participants: [
        { name: 'Alpha', handle: 'a', adapterId: 'cancel-a' },
        { name: 'Beta', handle: 'b', adapterId: 'cancel-b' },
        { name: 'Gamma', handle: 'c', adapterId: 'cancel-c' }
      ]
    })
    const posted = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a start work'
    })
    const rootTaskId = posted.taskIds[0]!
    await waitFor(() => {
      const hasSession = foundation.store
        .listSessions()
        .some((record) => record.metadata?.handle === 'a')
      return hasSession && isBusy(foundation, room.id, 'a')
    })
    const childB = await foundation.orchestrator.delegateFromSession(
      sessionFor(foundation, 'a').nativeRef ?? undefined,
      { to: 'b', instruction: 'b work' }
    )
    await waitFor(() => isBusy(foundation, room.id, 'b'))
    await foundation.orchestrator.delegateFromSession(
      sessionFor(foundation, 'b').nativeRef ?? undefined,
      {
        to: 'c',
        instruction: 'c work'
      }
    )
    await waitFor(() => isBusy(foundation, room.id, 'c'))

    const canceled = await foundation.orchestrator.cancelTask(room.id, rootTaskId)
    const canceledIds = new Set(canceled.map((task) => task.id))
    expect(canceledIds.size).toBe(3)
    expect(canceledIds.has(rootTaskId)).toBe(true)
    expect(canceledIds.has(childB.taskId)).toBe(true)
    const allTasks = foundation.orchestrator.snapshot(room.id)!.tasks
    expect(allTasks.every((task) => task.status.state === 'canceled')).toBe(true)
    await waitFor(
      () =>
        foundation.orchestrator
          .snapshot(room.id)
          ?.participants.every((participant) => !participant.busy) ?? false
    )
    expect(
      foundation.store.inbox
        .list('user')
        .some((entry) => entry.kind === 'task-canceled' && entry.taskId === rootTaskId)
    ).toBe(true)
    expect(
      foundation.store.inbox
        .list('a')
        .some((entry) => entry.kind === 'task-canceled' && entry.taskId === childB.taskId)
    ).toBe(true)
    expect(foundation.store.inbox.list('b').some((entry) => entry.kind === 'task-canceled')).toBe(
      true
    )
    expect(
      foundation.orchestrator
        .snapshot(room.id)!
        .events.some((event) => event.type === 'task' && event.state === 'canceled')
    ).toBe(true)
  })

  it('routes plain room messages, validates delegates, and rejects unknown sessions', async () => {
    const foundation = createHarness([fake('validate-a')])
    const room = await foundation.orchestrator.createRoom({
      name: 'Plain room',
      profileId: 'content',
      participants: [{ name: 'Alpha', handle: 'a', adapterId: 'validate-a' }]
    })
    const plain = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: 'no mention here'
    })
    expect(plain.taskIds).toEqual([])
    expect(plain.messages).toHaveLength(1)
    expect(plain.messages[0]?.to).toBe(room.id)

    await expect(
      foundation.orchestrator.delegate(
        { roomId: room.id, from: 'user' },
        { to: 'nobody', instruction: 'x' }
      )
    ).rejects.toThrow(/Participant not found/)
    await expect(
      foundation.orchestrator.delegate(
        { roomId: room.id, from: 'a' },
        { to: 'a', instruction: 'x' }
      )
    ).rejects.toThrow(/cycle/i)
    await expect(
      foundation.orchestrator.delegateFromSession('missing-session', {
        to: 'a',
        instruction: 'x'
      })
    ).rejects.toThrow(/not a participant/)
    expect(foundation.orchestrator.snapshot('missing')).toBeNull()
  })

  it('rejects cancelTask for a task owned by another room, a missing task, or a missing room', async () => {
    const alpha = fake('scope-a', [
      { steps: [{ kind: 'approval', approvalId: 'hold-scope', title: 'Hold' }] }
    ])
    const foundation = createHarness([alpha])
    const roomA = await foundation.orchestrator.createRoom({
      name: 'Room A',
      profileId: 'content',
      participants: [{ name: 'Alpha', handle: 'a', adapterId: 'scope-a' }]
    })
    const roomB = await foundation.orchestrator.createRoom({
      name: 'Room B',
      profileId: 'content'
    })
    const posted = await foundation.orchestrator.postMessage({
      roomId: roomA.id,
      text: '@a hold on'
    })
    const taskId = posted.taskIds[0]!
    await waitFor(() => isBusy(foundation, roomA.id, 'a'))

    await expect(foundation.orchestrator.cancelTask(roomB.id, taskId)).rejects.toThrow(
      /does not belong to room/
    )
    const after = foundation.orchestrator.snapshot(roomA.id)!
    expect(after.tasks.find((task) => task.id === taskId)?.status.state).toBe('working')
    expect(isBusy(foundation, roomA.id, 'a')).toBe(true)

    await expect(foundation.orchestrator.cancelTask(roomA.id, 'missing-task')).rejects.toThrow(
      /Task not found/
    )
    await expect(foundation.orchestrator.cancelTask('missing-room', taskId)).rejects.toThrow(
      /Room not found/
    )
  })
})
