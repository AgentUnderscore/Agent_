import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { CodexAppServerOptions } from './codex-app-server'
import { CodexRuntimeSession, type CodexSessionOptions } from './codex-runtime-session'
import type { DelegateSessionPort } from './delegate-tools'

const NOW = 1_700_000_000_000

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
  requests: FakeRequestRecord[]
  notifications: Array<{ method: string; params: unknown }>
  responses: Json[]
  requestsFor(method: string): FakeRequestRecord[]
  on(method: string, handler: (params: Json, message: Json) => unknown): void
  fail(method: string, message: string): void
  onResponse(hook: (message: Json) => void): void
  waitForResponse(id: number | string): Promise<Json>
  notify(method: string, params?: unknown): void
  serverRequest(id: number | string, method: string, params?: unknown): void
}

class FakeCodexChild extends EventEmitter {
  readonly stdout = new EventEmitter()
  readonly stderr = new EventEmitter()
  stdinEnded = false
  terminated = false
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

  kill = (): boolean => {
    this.killCalls += 1
    this.close(0)
    return true
  }

  terminate(): void {
    this.terminated = true
    this.close(0)
  }

  close(code = 0): void {
    if (this.exited) return
    this.exited = true
    this.emit('close', code)
  }
}

function createFakeCodex(): FakeCodexController {
  const child = new FakeCodexChild()
  const requests: FakeRequestRecord[] = []
  const notifications: Array<{ method: string; params: unknown }> = []
  const responses: Json[] = []
  const waiters = new Map<string, Array<(message: Json) => void>>()
  const responseHooks: Array<(message: Json) => void> = []
  const handlers = new Map<string, (params: Json, message: Json) => unknown>()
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
      responses.push(message)
      for (const hook of responseHooks) hook(message)
      const list = waiters.get(String(id))
      if (list) {
        waiters.delete(String(id))
        for (const resolve of list) resolve(message)
      }
      return
    }
    if (id !== undefined && method !== undefined) {
      const params = (message.params ?? {}) as Json
      requests.push({ id, method, params })
      const handler = handlers.get(method)
      if (!handler) {
        child.writeLine({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `No fake handler for ${method}` }
        })
        return
      }
      try {
        const result = handler(params, message)
        if (result && typeof result === 'object' && '__rpcError' in result) {
          child.writeLine({
            jsonrpc: '2.0',
            id,
            error: (result as { __rpcError: unknown }).__rpcError
          })
        } else {
          child.writeLine({ jsonrpc: '2.0', id, result: result === undefined ? null : result })
        }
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
      return
    }
    if (method !== undefined) {
      notifications.push({ method, params: message.params })
    }
  }

  const spawnCalls: unknown[][] = []
  const spawn = ((...args: unknown[]) => {
    spawnCalls.push(args)
    return child as unknown as ChildProcess
  }) as unknown as NonNullable<CodexAppServerOptions['spawn']>

  function waitForResponse(id: number | string): Promise<Json> {
    const existing = responses.find((message) => String(message.id) === String(id))
    if (existing) return Promise.resolve(existing)
    return new Promise((resolve) => {
      const key = String(id)
      const list = waiters.get(key) ?? []
      list.push(resolve)
      waiters.set(key, list)
    })
  }

  return {
    child,
    spawn,
    spawnCalls,
    requests,
    notifications,
    responses,
    requestsFor(method: string): FakeRequestRecord[] {
      return requests.filter((request) => request.method === method)
    },
    on(method: string, handler: (params: Json, message: Json) => unknown): void {
      handlers.set(method, handler)
    },
    fail(method: string, message: string): void {
      handlers.set(method, () => ({ __rpcError: { code: -32000, message } }))
    },
    onResponse(hook: (message: Json) => void): void {
      responseHooks.push(hook)
    },
    waitForResponse,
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

function fakeDelegate(
  result: { taskId: string; status: 'submitted' } = { taskId: 'task-1', status: 'submitted' }
): DelegateSessionPort & { delegateFromSession: ReturnType<typeof vi.fn> } {
  return {
    delegateFromSession: vi.fn(async () => result)
  } as unknown as DelegateSessionPort & { delegateFromSession: ReturnType<typeof vi.fn> }
}

function makeIds(prefix = 'command'): () => string {
  let sequence = 0
  return () => `${prefix}-${++sequence}`
}

function sessionOptions(
  codex: ReturnType<typeof createFakeCodex>,
  overrides: Partial<CodexSessionOptions> = {}
): CodexSessionOptions {
  return {
    id: 'session-1',
    workspacePath: '/work/room',
    now: () => NOW,
    idFactory: makeIds(),
    appServer: {
      spawn: codex.spawn,
      locate: () => ({ command: 'codex', args: [], shell: false }),
      disposeTimeoutMs: 20,
      terminate: (child) => {
        ;(child as unknown as FakeCodexChild).terminate()
      }
    },
    ...overrides
  }
}

async function nextEvent(
  iterator: AsyncIterator<RuntimeEvent>,
  timeoutMs = 1_000
): Promise<RuntimeEvent> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for runtime event')),
      timeoutMs
    )
    iterator.next().then(
      (result) => {
        clearTimeout(timer)
        if (result.done || !result.value) reject(new Error('Event stream ended'))
        else resolve(result.value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) await Promise.resolve()
}

const sessions: CodexRuntimeSession[] = []

async function openSession(
  overrides: Partial<CodexSessionOptions> = {}
): Promise<{ codex: ReturnType<typeof createFakeCodex>; session: CodexRuntimeSession }> {
  const codex = createFakeCodex()
  const session = await CodexRuntimeSession.open(sessionOptions(codex, overrides))
  sessions.push(session)
  return { codex, session }
}

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.close()
})

describe('CodexRuntimeSession', () => {
  it('initializes with the experimental API and starts a thread with workspace, defaults and delegate dynamic tool', async () => {
    const delegate = fakeDelegate()
    const { codex, session } = await openSession({
      model: 'gpt-5-codex',
      fastMode: true,
      delegate
    })

    expect(codex.spawnCalls).toHaveLength(1)
    expect(codex.spawnCalls[0]?.[0]).toBe('codex')
    expect(codex.spawnCalls[0]?.[1]).toEqual(['app-server'])
    expect(codex.spawnCalls[0]?.[2]).toMatchObject({
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe']
    })

    expect(codex.requestsFor('initialize')[0]?.params).toMatchObject({
      capabilities: { experimentalApi: true },
      clientInfo: { name: 'agent-underscore', title: 'Agent_' }
    })

    const threadStart = codex.requestsFor('thread/start')[0]?.params
    expect(threadStart).toMatchObject({
      cwd: '/work/room',
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write',
      model: 'gpt-5-codex',
      serviceTier: 'priority',
      ephemeral: false,
      dynamicTools: [
        {
          type: 'function',
          name: 'delegate',
          description: expect.any(String),
          inputSchema: expect.objectContaining({
            type: 'object',
            required: ['to', 'instruction']
          })
        }
      ]
    })
    expect(threadStart?.dynamicTools).toHaveLength(1)
    expect(session.nativeRef).toBe('thread-1')
  })

  it('omits optional thread start fields unless configured and honors explicit policy overrides', async () => {
    const firstCodex = createFakeCodex()
    const first = await CodexRuntimeSession.open(sessionOptions(firstCodex))
    sessions.push(first)

    const defaults = firstCodex.requestsFor('thread/start')[0]?.params
    expect(defaults).toMatchObject({
      cwd: '/work/room',
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write',
      ephemeral: false
    })
    expect(defaults).not.toHaveProperty('model')
    expect(defaults).not.toHaveProperty('serviceTier')
    expect(defaults).not.toHaveProperty('dynamicTools')

    const secondCodex = createFakeCodex()
    const second = await CodexRuntimeSession.open(
      sessionOptions(secondCodex, { approvalPolicy: 'never', sandbox: 'read-only' })
    )
    sessions.push(second)
    expect(secondCodex.requestsFor('thread/start')[0]?.params).toMatchObject({
      approvalPolicy: 'never',
      sandbox: 'read-only'
    })
  })

  it('starts a turn with text input and streams normalized events from app-server notifications', async () => {
    const { codex, session } = await openSession({
      model: 'gpt-5-codex',
      reasoningEffort: 'high',
      fastMode: true
    })
    const iterator = session.events()[Symbol.asyncIterator]()

    const receipt = await session.send({ text: 'hello', metadata: { messageId: 'msg-1' } }, 'queue')
    expect(receipt).toMatchObject({
      status: 'accepted',
      mode: 'queue',
      attemptId: 'turn-1'
    })
    expect(codex.requestsFor('turn/start')[0]?.params).toEqual({
      threadId: 'thread-1',
      input: [{ type: 'text', text: 'hello', text_elements: [] }],
      model: 'gpt-5-codex',
      effort: 'high',
      serviceTier: 'priority',
      clientUserMessageId: 'msg-1'
    })

    codex.notify('turn/started', { turn: { id: 'turn-1' } })
    codex.notify('item/agentMessage/delta', {
      turnId: 'turn-1',
      itemId: 'item-1',
      delta: 'Hel'
    })
    codex.notify('item/agentMessage/delta', {
      turnId: 'turn-1',
      itemId: 'item-1',
      delta: 'lo'
    })
    codex.notify('turn/completed', { turn: { id: 'turn-1', status: 'completed' } })

    const events = [
      await nextEvent(iterator),
      await nextEvent(iterator),
      await nextEvent(iterator),
      await nextEvent(iterator)
    ]
    expect(events.map((event) => event.type)).toEqual([
      'turn.started',
      'text.delta',
      'text.delta',
      'turn.ended'
    ])
    expect(events[0]).toMatchObject({
      type: 'turn.started',
      sessionId: 'session-1',
      turnId: 'turn-1',
      at: NOW
    })
    expect(events[1]).toMatchObject({ type: 'text.delta', delta: 'Hel', turnId: 'turn-1' })
    expect(events[2]).toMatchObject({ type: 'text.delta', delta: 'lo', turnId: 'turn-1' })
    expect(events[3]).toMatchObject({
      type: 'turn.ended',
      turnId: 'turn-1',
      outcome: 'completed'
    })
  })

  it('steers a busy turn with expectedTurnId and starts queued input after turn/completed', async () => {
    const { codex, session } = await openSession()

    const first = await session.send({ text: 'first' }, 'queue')
    expect(first).toMatchObject({ status: 'accepted', attemptId: 'turn-1' })

    const steer = await session.send({ text: 'steer now' }, 'steer')
    expect(steer).toMatchObject({ status: 'accepted', mode: 'steer', attemptId: 'turn-1' })
    expect(codex.requestsFor('turn/steer')[0]?.params).toEqual({
      threadId: 'thread-1',
      expectedTurnId: 'turn-1',
      input: [{ type: 'text', text: 'steer now', text_elements: [] }]
    })

    const queued = await session.send({ text: 'later work' }, 'queue')
    expect(queued).toMatchObject({ status: 'queued', mode: 'queue', attemptId: 'turn-1' })
    expect(codex.requestsFor('turn/start')).toHaveLength(1)

    codex.notify('turn/completed', { turn: { id: 'turn-1', status: 'completed' } })
    await flushMicrotasks()

    const starts = codex.requestsFor('turn/start')
    expect(starts).toHaveLength(2)
    expect(starts[1]?.params).toMatchObject({
      threadId: 'thread-1',
      input: [{ type: 'text', text: 'later work', text_elements: [] }]
    })
  })

  it('interrupt sends turn/interrupt and keeps queued input', async () => {
    const { codex, session } = await openSession()
    await session.send({ text: 'first' }, 'queue')
    await session.send({ text: 'queued work' }, 'queue')

    const receipt = await session.interrupt()
    expect(receipt).toMatchObject({
      status: 'accepted',
      mode: 'interrupt',
      attemptId: 'turn-1'
    })
    expect(codex.requestsFor('turn/interrupt')[0]?.params).toEqual({
      threadId: 'thread-1',
      turnId: 'turn-1'
    })

    codex.notify('turn/completed', { turn: { id: 'turn-1', status: 'completed' } })
    await flushMicrotasks()
    expect(codex.requestsFor('turn/start')).toHaveLength(2)
  })

  it('cancel sends turn/interrupt and drops queued input', async () => {
    const { codex, session } = await openSession()
    await session.send({ text: 'first' }, 'queue')
    await session.send({ text: 'queued work' }, 'queue')

    const receipt = await session.cancel()
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'cancel', attemptId: 'turn-1' })
    expect(codex.requestsFor('turn/interrupt')[0]?.params).toEqual({
      threadId: 'thread-1',
      turnId: 'turn-1'
    })

    codex.notify('turn/completed', { turn: { id: 'turn-1', status: 'completed' } })
    await flushMicrotasks()
    expect(codex.requestsFor('turn/start')).toHaveLength(1)
  })

  it('terminates the child on close, ends the event stream and rejects later input', async () => {
    const { codex, session } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()

    await session.close()
    expect(codex.child.stdinEnded).toBe(true)
    expect(codex.child.terminated).toBe(true)
    expect((await iterator.next()).done).toBe(true)

    await expect(session.send({ text: 'after close' }, 'queue')).resolves.toMatchObject({
      status: 'rejected',
      mode: 'queue',
      reason: 'Session is closed'
    })
  })

  it('emits approval requests and routes accept and decline answers to the app-server', async () => {
    const { codex, session } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'do work' }, 'queue')

    codex.serverRequest(100, 'item/commandExecution/requestApproval', {
      itemId: 'item-1',
      turnId: 'turn-1',
      approvalId: 'approval-1',
      command: 'rm -rf build',
      cwd: '/work/room',
      reason: 'clean build'
    })
    const requested = await nextEvent(iterator)
    expect(requested).toMatchObject({
      type: 'approval.requested',
      approvalId: 'approval-1',
      title: 'Run command',
      turnId: 'turn-1'
    })
    if (requested.type !== 'approval.requested') throw new Error('Unexpected event')
    expect(requested.detail).toContain('rm -rf build')
    expect(requested.detail).toContain('cwd: /work/room')
    expect(requested.detail).toContain('clean build')

    const approved = await session.respond({
      kind: 'approval',
      approvalId: 'approval-1',
      decision: 'approved'
    })
    expect(approved).toMatchObject({
      status: 'accepted',
      mode: 'respond',
      attemptId: 'turn-1'
    })
    await expect(codex.waitForResponse(100)).resolves.toMatchObject({
      result: { decision: 'accept' }
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.answered',
      approvalId: 'approval-1',
      decision: 'approved',
      turnId: 'turn-1'
    })

    codex.serverRequest(101, 'item/commandExecution/requestApproval', {
      itemId: 'item-2',
      turnId: 'turn-1',
      command: 'npm test'
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.requested',
      approvalId: 'command:item-2',
      title: 'Run command'
    })
    const denied = await session.respond({
      kind: 'approval',
      approvalId: 'command:item-2',
      decision: 'denied'
    })
    expect(denied).toMatchObject({ status: 'accepted', mode: 'respond' })
    await expect(codex.waitForResponse(101)).resolves.toMatchObject({
      result: { decision: 'decline' }
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.answered',
      approvalId: 'command:item-2',
      decision: 'denied'
    })

    await expect(
      session.respond({ kind: 'approval', approvalId: 'missing', decision: 'approved' })
    ).resolves.toMatchObject({ status: 'rejected', reason: 'No pending approval' })
  })

  it('emits question requests and resolves a multi-question group when all are answered', async () => {
    const { codex, session } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'ask' }, 'queue')

    codex.serverRequest(200, 'item/tool/requestUserInput', {
      itemId: 'item-q',
      turnId: 'turn-1',
      questions: [
        {
          id: 'q1',
          question: 'Which file?',
          options: [{ label: 'a.ts' }, { label: 'b.ts' }]
        },
        { id: 'q2', question: 'Which mode?' }
      ]
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'question.requested',
      questionId: 'q1',
      prompt: 'Which file?',
      options: ['a.ts', 'b.ts'],
      turnId: 'turn-1'
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'question.requested',
      questionId: 'q2',
      prompt: 'Which mode?',
      turnId: 'turn-1'
    })

    const firstAnswer = await session.respond({
      kind: 'question',
      questionId: 'q1',
      answer: 'a.ts'
    })
    expect(firstAnswer).toMatchObject({
      status: 'accepted',
      mode: 'respond',
      attemptId: 'turn-1'
    })
    expect(codex.responses.some((message) => String(message.id) === '200')).toBe(false)

    const secondAnswer = await session.respond({
      kind: 'question',
      questionId: 'q2',
      answer: 'fast'
    })
    expect(secondAnswer).toMatchObject({ status: 'accepted' })
    await expect(codex.waitForResponse(200)).resolves.toMatchObject({
      result: {
        answers: {
          q1: { answers: ['a.ts'] },
          q2: { answers: ['fast'] }
        }
      }
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'question.answered',
      questionId: 'q1',
      answer: 'a.ts'
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'question.answered',
      questionId: 'q2',
      answer: 'fast'
    })

    await expect(
      session.respond({ kind: 'question', questionId: 'q1', answer: 'stale' })
    ).resolves.toMatchObject({ status: 'rejected', reason: 'No pending question' })
  })

  it('routes delegate dynamic tool calls to the delegate port and reports failures as unsuccessful', async () => {
    const delegate = fakeDelegate()
    const { codex, session } = await openSession({ delegate })

    codex.serverRequest(300, 'item/tool/call', {
      threadId: 'thread-1',
      tool: 'delegate',
      arguments: { to: '@Helper', instruction: 'do thing', wait: false }
    })
    const response = await codex.waitForResponse(300)
    expect(response.result).toMatchObject({
      success: true,
      contentItems: [{ type: 'inputText' }]
    })
    const content = (response.result as { contentItems: Array<{ text: string }> }).contentItems[0]
      ?.text
    expect(JSON.parse(content ?? 'null')).toEqual({ taskId: 'task-1', status: 'submitted' })
    expect(delegate.delegateFromSession).toHaveBeenCalledWith('thread-1', {
      to: 'helper',
      instruction: 'do thing',
      wait: false
    })

    delegate.delegateFromSession.mockRejectedValueOnce(new Error('Participant not found: helper'))
    codex.serverRequest(301, 'item/tool/call', {
      threadId: 'thread-1',
      tool: 'delegate',
      arguments: { to: 'helper', instruction: 'again' }
    })
    await expect(codex.waitForResponse(301)).resolves.toMatchObject({
      result: {
        success: false,
        contentItems: [{ type: 'inputText', text: 'Participant not found: helper' }]
      }
    })

    codex.serverRequest(302, 'item/tool/call', {
      threadId: 'thread-1',
      tool: 'other',
      arguments: {}
    })
    await expect(codex.waitForResponse(302)).resolves.toMatchObject({
      result: {
        success: false,
        contentItems: [{ type: 'inputText', text: 'Unsupported tool: other' }]
      }
    })
    expect(session.nativeRef).toBe('thread-1')
  })

  it('does not expose the delegate dynamic tool or serve delegate calls without a delegate port', async () => {
    const { codex, session } = await openSession()
    expect(codex.requestsFor('thread/start')[0]?.params).not.toHaveProperty('dynamicTools')

    codex.serverRequest(303, 'item/tool/call', {
      threadId: 'thread-1',
      tool: 'delegate',
      arguments: { to: 'helper', instruction: 'x' }
    })
    await expect(codex.waitForResponse(303)).resolves.toMatchObject({
      result: {
        success: false,
        contentItems: [
          { type: 'inputText', text: 'The delegate tool is not available in this session' }
        ]
      }
    })
    expect(session.nativeRef).toBe('thread-1')
  })

  it('resumes a persisted thread id without dynamic tools', async () => {
    const codex = createFakeCodex()
    const session = await CodexRuntimeSession.open(
      sessionOptions(codex, {
        nativeRef: 'thread-persisted',
        model: 'gpt-5-codex',
        fastMode: true,
        delegate: fakeDelegate()
      })
    )
    sessions.push(session)

    expect(codex.requestsFor('thread/resume')).toHaveLength(1)
    const params = codex.requestsFor('thread/resume')[0]?.params
    expect(params).toMatchObject({
      threadId: 'thread-persisted',
      cwd: '/work/room',
      approvalPolicy: 'on-request',
      sandbox: 'workspace-write',
      model: 'gpt-5-codex',
      serviceTier: 'priority'
    })
    expect(params).not.toHaveProperty('dynamicTools')
    expect(codex.requestsFor('thread/start')).toHaveLength(0)
    expect(session.nativeRef).toBe('thread-persisted')
  })

  it.each([
    'thread not found',
    'no rollout found for thread',
    'thread does not exist',
    'failed to load thread',
    'unknown thread'
  ])('falls back to thread/start when resume reports "%s"', async (message) => {
    const codex = createFakeCodex()
    codex.fail('thread/resume', message)
    const session = await CodexRuntimeSession.open(
      sessionOptions(codex, { nativeRef: 'thread-old' })
    )
    sessions.push(session)

    expect(codex.requests.map((request) => request.method)).toEqual([
      'initialize',
      'thread/resume',
      'thread/start'
    ])
    expect(session.nativeRef).toBe('thread-1')
  })

  it('propagates a non-unavailable resume error and disposes the app-server', async () => {
    const codex = createFakeCodex()
    codex.fail('thread/resume', 'app-server overloaded')

    await expect(
      CodexRuntimeSession.open(sessionOptions(codex, { nativeRef: 'thread-old' }))
    ).rejects.toThrow('thread/resume: app-server overloaded')
    expect(codex.requestsFor('thread/start')).toHaveLength(0)
    expect(codex.child.stdinEnded).toBe(true)
    expect(codex.child.terminated).toBe(true)
  })

  it('resolves pending approvals and questions when closing and disposes the child', async () => {
    const codex = createFakeCodex()
    const base = sessionOptions(codex)
    const session = await CodexRuntimeSession.open({
      ...base,
      appServer: {
        ...base.appServer,
        terminate: () => {
          codex.child.terminated = true
          setTimeout(() => codex.child.close(0), 0)
        }
      }
    })
    sessions.push(session)
    const iterator = session.events()[Symbol.asyncIterator]()

    codex.serverRequest(400, 'item/commandExecution/requestApproval', {
      itemId: 'item-1',
      turnId: 'turn-1',
      command: 'ls'
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.requested',
      approvalId: 'command:item-1'
    })
    codex.serverRequest(401, 'item/tool/requestUserInput', {
      itemId: 'item-q',
      turnId: 'turn-1',
      questions: [{ id: 'q1', question: 'Which?' }]
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'question.requested',
      questionId: 'q1'
    })

    await session.close()
    await expect(codex.waitForResponse(400)).resolves.toMatchObject({
      result: { decision: 'cancel' }
    })
    await expect(codex.waitForResponse(401)).resolves.toMatchObject({
      result: { answers: {} }
    })
    expect(codex.child.terminated).toBe(true)
    expect(codex.child.stdinEnded).toBe(true)
    expect((await iterator.next()).done).toBe(true)
  })

  it.each([
    {
      label: 'interrupt',
      mode: 'interrupt' as const,
      run: (session: CodexRuntimeSession) => session.interrupt()
    },
    {
      label: 'cancel',
      mode: 'cancel' as const,
      run: (session: CodexRuntimeSession) => session.cancel()
    }
  ])('clears pending approvals when $label is accepted', async ({ mode, run }) => {
    const { codex, session } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'do work' }, 'queue')

    codex.serverRequest(500, 'item/commandExecution/requestApproval', {
      itemId: 'item-1',
      turnId: 'turn-1',
      approvalId: 'approval-1',
      command: 'rm -rf build'
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.requested',
      approvalId: 'approval-1',
      turnId: 'turn-1'
    })

    const receipt = await run(session)
    expect(receipt).toMatchObject({ status: 'accepted', mode, attemptId: 'turn-1' })

    await expect(
      session.respond({ kind: 'approval', approvalId: 'approval-1', decision: 'approved' })
    ).resolves.toMatchObject({ status: 'rejected', reason: 'No pending approval' })
    await expect(codex.waitForResponse(500)).resolves.toMatchObject({
      result: { decision: 'cancel' }
    })
  })

  it('clears pending questions when a turn is interrupted', async () => {
    const { codex, session } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'ask' }, 'queue')

    codex.serverRequest(501, 'item/tool/requestUserInput', {
      itemId: 'item-q',
      turnId: 'turn-1',
      questions: [{ id: 'q1', question: 'Which file?' }]
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'question.requested',
      questionId: 'q1'
    })

    await expect(session.interrupt()).resolves.toMatchObject({
      status: 'accepted',
      mode: 'interrupt'
    })
    await expect(
      session.respond({ kind: 'question', questionId: 'q1', answer: 'a.ts' })
    ).resolves.toMatchObject({ status: 'rejected', reason: 'No pending question' })
    await expect(codex.waitForResponse(501)).resolves.toMatchObject({
      result: { answers: {} }
    })
  })
})
