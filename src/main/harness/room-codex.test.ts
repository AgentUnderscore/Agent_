import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { OpenSessionRequest, RuntimeAdapter } from '../../shared/harness/runtime'
import { CodexRuntimeAdapter } from './codex-adapter'
import type { CodexAppServerOptions } from './codex-app-server'
import type { DelegateSessionPort } from './delegate-tools'
import { FakeRuntimeAdapter } from './fake-adapter'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'

type Json = Record<string, unknown>

interface FakeRequestRecord {
  id: number | string
  method: string
  params: Json
}

interface FakeCodexController {
  child: FakeCodexChild
  spawn: NonNullable<CodexAppServerOptions['spawn']>
  spawnCalls: unknown[][]
  requestsFor(method: string): FakeRequestRecord[]
  on(method: string, handler: (params: Json) => unknown): void
  onResponse(hook: (message: Json) => void): void
  notify(method: string, params?: unknown): void
  serverRequest(id: number | string, method: string, params?: unknown): void
}

class FakeCodexChild extends EventEmitter {
  readonly pid = undefined
  readonly stdout = new EventEmitter()
  readonly stderr = new EventEmitter()
  stdinEnded = false
  killCalls = 0
  handler: (message: Json) => void = () => {}
  private buffer = ''
  private exited = false

  readonly stdin = {
    write: (chunk: string): boolean => {
      this.buffer += chunk
      let index = this.buffer.indexOf('\n')
      while (index >= 0) {
        const line = this.buffer.slice(0, index).trim()
        this.buffer = this.buffer.slice(index + 1)
        if (line) this.handler(JSON.parse(line) as Json)
        index = this.buffer.indexOf('\n')
      }
      return true
    },
    end: (): void => {
      this.stdinEnded = true
    }
  }

  writeLine(message: Json): void {
    if (this.exited) return
    this.stdout.emit('data', `${JSON.stringify(message)}\n`)
  }

  close(code = 0): void {
    if (this.exited) return
    this.exited = true
    this.emit('close', code)
  }

  kill = (): boolean => {
    this.killCalls += 1
    this.close(0)
    return true
  }
}

function createFakeCodex(): FakeCodexController {
  const child = new FakeCodexChild()
  const requests: FakeRequestRecord[] = []
  const handlers = new Map<string, (params: Json) => unknown>()
  const responseHooks: Array<(message: Json) => void> = []
  let nextThread = 1
  let nextTurn = 1

  handlers.set('initialize', () => ({ userAgent: 'codex/0.149.1' }))
  handlers.set('thread/start', () => ({ thread: { id: `thread-${nextThread++}` } }))
  handlers.set('thread/resume', (params) => ({ thread: { id: params.threadId } }))
  handlers.set('turn/start', () => ({ turn: { id: `turn-${nextTurn++}` } }))
  handlers.set('turn/steer', () => ({}))
  handlers.set('turn/interrupt', () => ({}))
  handlers.set('model/list', () => ({ data: [] }))

  child.handler = (message) => {
    const id = message.id as number | string | undefined
    const method = typeof message.method === 'string' ? message.method : undefined
    if (id !== undefined && method === undefined) {
      for (const hook of responseHooks) hook(message)
      return
    }
    if (id !== undefined && method !== undefined) {
      const params = (message.params ?? {}) as Json
      requests.push({ id, method, params })
      const handler = handlers.get(method)
      try {
        const result = handler ? handler(params) : null
        child.writeLine({ jsonrpc: '2.0', id, result: result === undefined ? null : result })
      } catch (error) {
        child.writeLine({
          jsonrpc: '2.0',
          id,
          error: {
            code: -32000,
            message: error instanceof Error ? error.message : String(error)
          }
        })
      }
    }
  }

  const spawnCalls: unknown[][] = []
  const spawn = ((...args: unknown[]) => {
    spawnCalls.push(args)
    return child as unknown as ChildProcess
  }) as unknown as NonNullable<CodexAppServerOptions['spawn']>

  return {
    child,
    spawn,
    spawnCalls,
    requestsFor(method: string): FakeRequestRecord[] {
      return requests.filter((request) => request.method === method)
    },
    on(method: string, handler: (params: Json) => unknown): void {
      handlers.set(method, handler)
    },
    onResponse(hook: (message: Json) => void): void {
      responseHooks.push(hook)
    },
    notify(method: string, params?: unknown): void {
      child.writeLine({
        jsonrpc: '2.0',
        method,
        ...(params === undefined ? {} : { params })
      })
    },
    serverRequest(id: number | string, method: string, params?: unknown): void {
      child.writeLine({
        jsonrpc: '2.0',
        id,
        method,
        ...(params === undefined ? {} : { params })
      })
    }
  }
}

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

describe('peer room with a Codex participant', () => {
  it('routes a Codex delegate tool call to a fake peer participant and completes both tasks', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-room-codex-'))
    dirs.push(workspaceRoot)

    const codex = createFakeCodex()
    let turnCount = 0
    codex.on('turn/start', () => {
      turnCount += 1
      const turnNumber = turnCount
      const turnId = `turn-${turnNumber}`
      queueMicrotask(() => {
        codex.notify('turn/started', { turn: { id: turnId } })
        if (turnNumber === 1) {
          codex.serverRequest(900, 'item/tool/call', {
            threadId: 'thread-1',
            tool: 'delegate',
            arguments: { to: 'helper', instruction: 'do thing' }
          })
        } else {
          codex.notify('item/agentMessage/delta', {
            turnId,
            itemId: `item-${turnNumber}`,
            delta: 'Done'
          })
          codex.notify('turn/completed', { turn: { id: turnId, status: 'completed' } })
        }
      })
      return { turn: { id: turnId } }
    })
    codex.onResponse((message) => {
      if (String(message.id) === '900') {
        codex.notify('item/agentMessage/delta', {
          turnId: 'turn-1',
          itemId: 'item-1',
          delta: 'Delegated to helper'
        })
        codex.notify('turn/completed', { turn: { id: 'turn-1', status: 'completed' } })
      }
    })

    const late: { foundation?: HarnessFoundation } = {}
    const delegate: DelegateSessionPort = {
      delegateFromSession: (sessionId, request) => {
        if (!late.foundation) throw new Error('Foundation is not ready')
        return late.foundation.orchestrator.delegateFromSession(sessionId, request)
      }
    }
    const codexAdapter = new CodexRuntimeAdapter({
      spawn: codex.spawn,
      locate: () => ({ command: 'codex', args: [], shell: false }),
      disposeTimeoutMs: 20,
      delegate
    })
    const helper = new FakeRuntimeAdapter({
      id: 'helper',
      scripts: [
        {
          steps: [
            {
              kind: 'event',
              event: { type: 'text.delta', delta: 'Helper finished' }
            }
          ]
        }
      ]
    })
    const foundation = createHarnessFoundation(':memory:', {
      workspaceRoot,
      adapters: [helper, codexAdapter],
      delegate
    })
    late.foundation = foundation
    foundations.push(foundation)

    const room = await foundation.orchestrator.createRoom({
      name: 'Codex peer room',
      profileId: 'content',
      participants: [
        { name: 'Helper', handle: 'helper', adapterId: 'helper' },
        { name: 'Codex Worker', handle: 'codex', adapterId: 'codex' }
      ]
    })
    const posted = await foundation.orchestrator.postMessage({
      roomId: room.id,
      text: '@codex delegate the work'
    })
    expect(posted.taskIds).toHaveLength(1)
    const rootTaskId = posted.taskIds[0]!

    await waitFor(() => {
      const snapshot = foundation.orchestrator.snapshot(room.id)
      if (!snapshot) return false
      const codexTask = snapshot.tasks.find((task) => task.to === 'codex')
      const helperTask = snapshot.tasks.find((task) => task.to === 'helper')
      return (
        codexTask?.status.state === 'completed' &&
        helperTask?.status.state === 'completed' &&
        snapshot.messages.some(
          (message) =>
            message.from === 'helper' &&
            message.to === 'codex' &&
            message.parts.some((part) => part.kind === 'text' && part.text === 'Helper finished')
        )
      )
    })

    const snapshot = foundation.orchestrator.snapshot(room.id)!
    const codexTask = snapshot.tasks.find((task) => task.to === 'codex')!
    const helperTask = snapshot.tasks.find((task) => task.to === 'helper')!
    expect(codexTask).toMatchObject({
      id: rootTaskId,
      from: 'user',
      status: { state: 'completed' }
    })
    expect(helperTask).toMatchObject({
      from: 'codex',
      to: 'helper',
      parentTaskId: rootTaskId,
      status: { state: 'completed' }
    })
    expect(helperTask.history?.[0]?.parts).toEqual([{ kind: 'text', text: 'do thing' }])

    expect(
      snapshot.messages.some(
        (message) =>
          message.from === 'codex' &&
          message.to === 'helper' &&
          message.parts.some((part) => part.kind === 'text' && part.text === 'do thing')
      )
    ).toBe(true)
    expect(
      snapshot.messages.some(
        (message) =>
          message.from === 'helper' &&
          message.to === 'codex' &&
          message.parts.some((part) => part.kind === 'text' && part.text === 'Helper finished')
      )
    ).toBe(true)

    const helperInbox = foundation.store.inbox.list('helper')
    expect(
      helperInbox.some(
        (entry) =>
          entry.kind === 'task-assigned' &&
          entry.message.parts.some((part) => part.kind === 'text' && part.text === 'do thing')
      )
    ).toBe(true)

    const codexSession = foundation.store
      .listSessions()
      .find((session) => session.adapterId === 'codex')
    expect(codexSession).toMatchObject({
      adapterId: 'codex',
      nativeRef: 'thread-1',
      metadata: { roomId: room.id, handle: 'codex' }
    })

    const runtimeEvents = snapshot.events.filter((event) => event.type === 'runtime')
    expect(
      runtimeEvents.some(
        (event) =>
          event.type === 'runtime' &&
          event.event.type === 'turn.started' &&
          event.event.sessionId === codexSession?.id
      )
    ).toBe(true)
    expect(
      runtimeEvents.some(
        (event) =>
          event.type === 'runtime' &&
          event.event.type === 'text.delta' &&
          event.event.delta === 'Delegated to helper'
      )
    ).toBe(true)
    expect(
      runtimeEvents.some(
        (event) =>
          event.type === 'runtime' &&
          event.event.type === 'turn.ended' &&
          event.event.outcome === 'completed'
      )
    ).toBe(true)
    expect(
      runtimeEvents.some(
        (event) =>
          event.type === 'runtime' &&
          event.event.type === 'text.delta' &&
          event.event.delta === 'Helper finished'
      )
    ).toBe(true)

    expect(snapshot.participants.map((participant) => participant.handle)).toEqual([
      'helper',
      'codex'
    ])
    await foundation.orchestrator.close()
  })

  it('passes participant model, reasoningEffort and fastMode metadata to adapter.openSession', async () => {
    const workspaceRoot = mkdtempSync(join(tmpdir(), 'harness-room-codex-meta-'))
    dirs.push(workspaceRoot)

    const requests: OpenSessionRequest[] = []
    const inner = new FakeRuntimeAdapter({ id: 'spy' })
    const stub: RuntimeAdapter = {
      id: 'spy',
      probe: async () => ({ available: true, version: '1.0.0' }),
      capabilities: () => inner.capabilities(),
      openSession: async (request) => {
        requests.push(request)
        return inner.openSession(request)
      }
    }
    const foundation = createHarnessFoundation(':memory:', {
      workspaceRoot,
      adapters: [stub]
    })
    foundations.push(foundation)

    const room = await foundation.orchestrator.createRoom({
      name: 'Configured peer room',
      profileId: 'content',
      participants: [
        {
          name: 'Worker',
          handle: 'worker',
          adapterId: 'spy',
          model: 'gpt-5-codex',
          metadata: { reasoningEffort: 'high', fastMode: true }
        }
      ]
    })
    await foundation.orchestrator.postMessage({ roomId: room.id, text: '@worker start' })

    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      model: 'gpt-5-codex',
      reasoningEffort: 'high',
      fastMode: true,
      workspace: { path: room.workspace?.path }
    })
    expect(requests[0]?.sessionId).toEqual(expect.any(String))
    expect(requests[0]?.metadata).toMatchObject({
      reasoningEffort: 'high',
      fastMode: true,
      roomId: room.id,
      handle: 'worker'
    })
  })
})
