import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AppEvent } from '../../shared/events'
import type { OpenCodePort } from '../opencode/port'
import { FakeRuntimeAdapter } from './fake-adapter'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'

const foundations: HarnessFoundation[] = []
const dirs: string[] = []

afterEach(async () => {
  for (const foundation of foundations.splice(0)) {
    await foundation.orchestrator.close()
    foundation.store.close()
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function waitFor(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const check = (): void => {
      if (predicate()) return resolve()
      if (Date.now() - started > timeoutMs) return reject(new Error('Timed out waiting'))
      setTimeout(check, 5)
    }
    check()
  })
}

function mockOpenCodePort(): {
  port: OpenCodePort
  created: Array<{ id: string; directory: string; botID: string }>
  prompts: Array<{ sessionID: string; text: string }>
} {
  const created: Array<{ id: string; directory: string; botID: string }> = []
  const prompts: Array<{ sessionID: string; text: string }> = []
  const buffer: AppEvent[] = []
  const waiters: Array<(event: AppEvent | null) => void> = []
  let closed = false
  let sequence = 0

  const push = (event: AppEvent): void => {
    if (closed) return
    const waiter = waiters.shift()
    if (waiter) waiter(event)
    else buffer.push(event)
  }
  const end = (): void => {
    closed = true
    for (const waiter of waiters.splice(0)) waiter(null)
  }
  async function* stream(signal: AbortSignal): AsyncIterable<AppEvent> {
    signal.addEventListener('abort', end, { once: true })
    while (true) {
      const buffered = buffer.shift()
      if (buffered) {
        yield buffered
        continue
      }
      if (closed || signal.aborted) return
      const next = await new Promise<AppEvent | null>((resolve) => waiters.push(resolve))
      if (!next) return
      yield next
    }
  }
  const port = {
    status: async () => ({ status: 'connected' as const, version: '2.5.0' }),
    createSession: async (input: { botID: string; directory: string }) => {
      const id = `oc-${++sequence}`
      created.push({ id, directory: input.directory, botID: input.botID })
      return { id, botID: input.botID, title: 'T', createdAt: 1, updatedAt: 1 }
    },
    prompt: async (sessionID: string, text: string) => {
      prompts.push({ sessionID, text })
      push({ type: 'run.status', sessionID, status: 'running' })
      push({
        type: 'text.delta',
        sessionID,
        messageID: `m-${sessionID}`,
        ordinal: 0,
        delta: 'OpenCode output'
      })
      push({ type: 'run.status', sessionID, status: 'succeeded' })
    },
    events: (signal: AbortSignal) => stream(signal)
  } as unknown as OpenCodePort
  return { port, created, prompts }
}

describe('peer room with two fake harnesses and one OpenCode participant', () => {
  it('lets a human mention A while A delegates to fake B and OpenCode C and collects both artifacts', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-opencode-peer-'))
    dirs.push(workspaceRoot)
    const organizer = new FakeRuntimeAdapter({
      id: 'organizer',
      scripts: [
        {
          steps: [
            { kind: 'approval', approvalId: 'hold-organizer', title: 'Working' },
            {
              kind: 'event',
              event: { type: 'text.delta', delta: 'Organizer collected both results' }
            }
          ]
        }
      ]
    })
    const helper = new FakeRuntimeAdapter({
      id: 'helper',
      scripts: [
        {
          steps: [
            {
              kind: 'event',
              event: { type: 'text.delta', delta: 'Helper output' }
            }
          ]
        }
      ]
    })
    const opencode = mockOpenCodePort()
    const foundation = createHarnessFoundation(':memory:', {
      workspaceRoot,
      port: opencode.port,
      adapters: [organizer, helper]
    })
    foundations.push(foundation)

    const room = await foundation.orchestrator.createRoom({
      name: 'Mixed peer room',
      profileId: 'content',
      participants: [
        { name: 'Organizer', handle: 'a', adapterId: 'organizer' },
        { name: 'Helper', handle: 'b', adapterId: 'helper' },
        { name: 'OpenCode Worker', handle: 'c', adapterId: 'opencode' }
      ]
    })
    const posted = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@a coordinate both workers'
    })
    const rootTaskId = posted.taskIds[0]!
    await waitFor(() => {
      const record = foundation.store
        .listSessions()
        .find((session) => session.metadata?.handle === 'a')
      const busy =
        foundation.orchestrator
          .snapshot(room.id)
          ?.participants.find((participant) => participant.handle === 'a')?.busy ?? false
      return Boolean(record) && busy
    })
    const organizerSession = foundation.store
      .listSessions()
      .find((session) => session.metadata?.handle === 'a')!

    const fakeChild = await foundation.orchestrator.delegateFromSession(
      organizerSession.nativeRef ?? undefined,
      { to: 'b', instruction: 'fake work', wait: true, timeoutMs: 5_000 }
    )
    expect(fakeChild).toMatchObject({ status: 'completed', summary: 'Helper output' })

    const openCodeChild = await foundation.orchestrator.delegateFromSession(
      organizerSession.nativeRef ?? undefined,
      { to: 'c', instruction: 'opencode work', wait: true, timeoutMs: 5_000 }
    )
    expect(openCodeChild).toMatchObject({ status: 'completed', summary: 'OpenCode output' })
    expect(opencode.created).toHaveLength(1)
    expect(opencode.created[0]?.directory).toBe(room.workspace?.path)
    expect(opencode.prompts[0]).toMatchObject({ text: 'opencode work' })
    const openCodeBinding = foundation.store
      .listSessions()
      .find((session) => session.metadata?.handle === 'c')
    expect(openCodeBinding?.adapterId).toBe('opencode')
    expect(openCodeBinding?.nativeRef).toBe(opencode.created[0]?.id)

    await foundation.orchestrator.respond(room.id, 'a', {
      kind: 'approval',
      approvalId: 'hold-organizer',
      decision: 'approved'
    })
    await waitFor(
      () =>
        foundation.orchestrator
          .snapshot(room.id)
          ?.tasks.find((task) => task.id === rootTaskId)?.status.state === 'completed'
    )
    const snapshot = foundation.orchestrator.snapshot(room.id)!
    expect(snapshot.participants.map((participant) => participant.handle)).toEqual([
      'a',
      'b',
      'c'
    ])
    expect(
      snapshot.tasks.find((task) => task.id === fakeChild.taskId)?.parentTaskId
    ).toBe(rootTaskId)
    expect(
      snapshot.tasks.find((task) => task.id === openCodeChild.taskId)?.parentTaskId
    ).toBe(rootTaskId)
    const artifactTexts = snapshot.tasks
      .flatMap((task) => task.artifacts)
      .flatMap((artifact) =>
        artifact.parts.map((part) => (part.kind === 'text' ? part.text : ''))
      )
    expect(artifactTexts).toContain('Helper output')
    expect(artifactTexts).toContain('OpenCode output')
    expect(artifactTexts).toContain('Organizer collected both results')
    expect(
      snapshot.messages.some(
        (message) =>
          message.from === 'c' &&
          message.to === 'a' &&
          message.parts.some(
            (part) => part.kind === 'text' && part.text === 'OpenCode output'
          )
      )
    ).toBe(true)
  })
})
