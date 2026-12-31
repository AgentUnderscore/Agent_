import type { ClientMcpTool } from '@opencode/client/mcp'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { ClaudeSdk, ClaudeSdkMessage, ClaudeSdkUserMessage } from './claude-sdk'
import { ClaudeRuntimeSession, type ClaudeSessionOptions } from './claude-runtime-session'
import { HostToolRegistry } from './host-tools'

const NOW = 1_700_000_000_000

function uuidFor(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

const SESSION_ID = uuidFor(0xa0)

function makeUuidFactory(start = 1): () => string {
  let next = start
  return () => uuidFor(next++)
}

interface QueryParamsLike {
  prompt: AsyncIterable<ClaudeSdkUserMessage>
  options: Record<string, unknown>
}

type CanUseToolLike = (
  toolName: string,
  input: Record<string, unknown>,
  context?: Record<string, unknown>
) => Promise<{ behavior: string; message?: string; updatedInput?: Record<string, unknown> }>

class FakeClaudeQuery {
  readonly params: QueryParamsLike
  readonly userMessages: ClaudeSdkUserMessage[] = []
  readonly interrupt = vi.fn(async (): Promise<void> => undefined)
  readonly close = vi.fn((): void => {
    this.end()
  })
  readonly initializationResult = vi.fn(async () => ({ models: [] }))
  private readonly buffer: ClaudeSdkMessage[] = []
  private readonly waiters: Array<{
    resolve: (result: IteratorResult<ClaudeSdkMessage>) => void
    reject: (error: unknown) => void
  }> = []
  private ended = false
  private hasFailure = false
  private failure: unknown = undefined

  constructor(params: QueryParamsLike) {
    this.params = params
    void (async () => {
      try {
        for await (const message of params.prompt) this.userMessages.push(message)
      } catch {
        // The input stream closed during shutdown.
      }
    })()
  }

  push(message: Record<string, unknown>): void {
    if (this.ended) return
    const next = message as unknown as ClaudeSdkMessage
    const waiter = this.waiters.shift()
    if (waiter) waiter.resolve({ value: next, done: false })
    else this.buffer.push(next)
  }

  end(): void {
    if (this.ended) return
    this.ended = true
    for (const waiter of this.waiters.splice(0)) {
      waiter.resolve({ value: undefined, done: true })
    }
  }

  fail(error: unknown): void {
    this.ended = true
    this.hasFailure = true
    this.failure = error
    for (const waiter of this.waiters.splice(0)) waiter.reject(error)
  }

  [Symbol.asyncIterator](): AsyncIterator<ClaudeSdkMessage> {
    return {
      next: () => {
        const buffered = this.buffer.shift()
        if (buffered) return Promise.resolve({ value: buffered, done: false })
        if (this.hasFailure) {
          const error = this.failure
          this.hasFailure = false
          this.failure = undefined
          return Promise.reject(error)
        }
        if (this.ended) return Promise.resolve({ value: undefined, done: true })
        return new Promise<IteratorResult<ClaudeSdkMessage>>((resolve, reject) => {
          this.waiters.push({ resolve, reject })
        })
      }
    }
  }
}

interface FakeClaude {
  sdk: ClaudeSdk
  queries: FakeClaudeQuery[]
  query: ReturnType<typeof vi.fn>
  toolCalls: unknown[][]
  serverCalls: unknown[]
}

function createFakeSdk(): FakeClaude {
  const queries: FakeClaudeQuery[] = []
  const toolCalls: unknown[][] = []
  const serverCalls: unknown[] = []
  const query = vi.fn((params: unknown) => {
    const instance = new FakeClaudeQuery(params as QueryParamsLike)
    queries.push(instance)
    return instance
  })
  const sdk = {
    query,
    tool: vi.fn((...args: unknown[]) => {
      toolCalls.push(args)
      return { tool: args[0] }
    }),
    createSdkMcpServer: vi.fn((options: unknown) => {
      serverCalls.push(options)
      return { server: options }
    })
  } as unknown as ClaudeSdk
  return { sdk, queries, query, toolCalls, serverCalls }
}

function sessionOptions(
  fake: FakeClaude,
  overrides: Partial<ClaudeSessionOptions> = {}
): ClaudeSessionOptions {
  return {
    id: SESSION_ID,
    workspacePath: '/work/room',
    executablePath: '/usr/bin/claude',
    sdk: fake.sdk,
    now: () => NOW,
    idFactory: makeUuidFactory(),
    disposeTimeoutMs: 20,
    ...overrides
  }
}

const openSessions: Array<{ close(): Promise<void> }> = []

async function openSession(
  overrides: Partial<ClaudeSessionOptions> = {}
): Promise<{
  fake: FakeClaude
  session: ClaudeRuntimeSession
  query: FakeClaudeQuery
}> {
  const fake = createFakeSdk()
  const session = await ClaudeRuntimeSession.open(sessionOptions(fake, overrides))
  openSessions.push(session)
  return { fake, session, query: fake.queries[0]! }
}

function canUseToolOf(query: FakeClaudeQuery): CanUseToolLike {
  return query.params.options.canUseTool as CanUseToolLike
}

function nextEvent(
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
  for (let index = 0; index < 8; index += 1) await Promise.resolve()
}

afterEach(async () => {
  for (const session of openSessions.splice(0)) await session.close().catch(() => undefined)
})

describe('ClaudeRuntimeSession query options', () => {
  it('opens a query with defaults and starts a turn for idle input', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()

    const options = query.params.options
    expect(options).toMatchObject({
      pathToClaudeCodeExecutable: '/usr/bin/claude',
      cwd: '/work/room',
      settingSources: [],
      permissionMode: 'default',
      includePartialMessages: true,
      forwardSubagentText: true,
      mcpServersDelivery: 'initialize',
      settingsDelivery: 'initialize',
      sessionId: SESSION_ID
    })
    expect(options.abortController).toBeInstanceOf(AbortController)
    expect(typeof options.spawnClaudeCodeProcess).toBe('function')
    expect(typeof options.canUseTool).toBe('function')
    expect(options).not.toHaveProperty('resume')
    expect(options).not.toHaveProperty('forkSession')
    expect(options).not.toHaveProperty('model')
    expect(options).not.toHaveProperty('effort')
    expect(options).not.toHaveProperty('settings')
    expect(options).not.toHaveProperty('mcpServers')
    expect(session.nativeRef).toBe(SESSION_ID)

    const receipt = await session.send({ text: 'hello' }, 'queue')
    expect(receipt).toEqual({
      commandId: uuidFor(1),
      status: 'accepted',
      mode: 'queue',
      attemptId: uuidFor(2)
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.started',
      input: 'hello'
    })
    await flushMicrotasks()
    expect(query.userMessages).toEqual([
      {
        type: 'user',
        message: { role: 'user', content: 'hello' },
        parent_tool_use_id: null,
        session_id: SESSION_ID
      }
    ])
  })

  it.each([
    { mode: undefined, expected: 'default' },
    { mode: 'default', expected: 'default' },
    { mode: 'acceptEdits', expected: 'acceptEdits' },
    { mode: 'plan', expected: 'plan' },
    { mode: 'bypassPermissions', expected: 'default' },
    { mode: 'dontAsk', expected: 'default' }
  ])('normalizes permission mode $mode to $expected', async ({ mode, expected }) => {
    const { query } = await openSession(mode ? { mode } : {})
    expect(query.params.options.permissionMode).toBe(expected)
  })

  it('applies model, effort and fastMode only when they are valid', async () => {
    const withOptions = await openSession({
      model: '  claude-opus-4  ',
      reasoningEffort: 'high',
      fastMode: true
    })
    expect(withOptions.query.params.options).toMatchObject({
      model: 'claude-opus-4',
      effort: 'high',
      settings: { fastMode: true }
    })

    const filtered = await openSession({
      model: 'default',
      reasoningEffort: 'ultra',
      fastMode: false
    })
    expect(filtered.query.params.options).not.toHaveProperty('model')
    expect(filtered.query.params.options).not.toHaveProperty('effort')
    expect(filtered.query.params.options).not.toHaveProperty('settings')

    const unsafe = await openSession({ model: 'sonnet & calc' })
    expect(unsafe.query.params.options).not.toHaveProperty('model')
  })

  it('drops an unsafe native ref instead of passing it to the CLI', async () => {
    const { query } = await openSession({ nativeRef: 'ref & calc' })
    expect(query.params.options).not.toHaveProperty('resume')
    expect(query.params.options.sessionId).toBe(SESSION_ID)
  })

  it('rejects and closes the query when resuming fails initialization', async () => {
    const fake = createFakeSdk()
    fake.query.mockImplementationOnce((params: unknown) => {
      const instance = new FakeClaudeQuery(params as QueryParamsLike)
      instance.initializationResult.mockRejectedValueOnce(new Error('No conversation found'))
      fake.queries.push(instance)
      return instance
    })

    await expect(
      ClaudeRuntimeSession.open(sessionOptions(fake, { nativeRef: 'missing-ref' }))
    ).rejects.toThrow('Claude session could not be resumed: No conversation found')
    expect(fake.queries[0]?.close).toHaveBeenCalledTimes(1)
  })

  it('passes resume instead of sessionId when resuming a persisted native session', async () => {
    const { session, query } = await openSession({
      nativeRef: 'persisted-native',
      id: SESSION_ID
    })

    expect(query.params.options.resume).toBe('persisted-native')
    expect(query.params.options).not.toHaveProperty('sessionId')
    expect(session.nativeRef).toBe('persisted-native')

    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'continue' }, 'queue')
    await nextEvent(iterator)
    await flushMicrotasks()
    expect(query.userMessages[0]?.session_id).toBe('persisted-native')
  })

  it('builds host MCP servers into the query options when host tools are registered', async () => {
    const registry = new HostToolRegistry()
    const tool: ClientMcpTool = {
      name: 'delegate',
      inputSchema: { type: 'object', properties: { to: { type: 'string' } } },
      handler: () => ({ content: [{ type: 'text', text: 'ok' }] })
    }
    registry.register('room', () => [tool])
    const { query } = await openSession({ hostTools: registry })

    expect(query.params.options.mcpServers).toEqual({
      room: { server: expect.objectContaining({ name: 'room', version: '1.0.0', alwaysLoad: true }) }
    })
  })

  it('adopts the native session id reported by SDK messages', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'hello' }, 'queue')
    await nextEvent(iterator)

    query.push({
      type: 'assistant',
      session_id: 'native-session-42',
      message: { content: [{ type: 'text', text: 'Hi' }] }
    })

    expect(await nextEvent(iterator)).toMatchObject({ type: 'text.delta', delta: 'Hi' })
    expect(session.nativeRef).toBe('native-session-42')
  })
})

describe('ClaudeRuntimeSession send modes', () => {
  it('steers a busy turn by folding the message into the streaming input', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()

    expect(await session.send({ text: 'first' }, 'queue')).toEqual({
      commandId: uuidFor(1),
      status: 'accepted',
      mode: 'queue',
      attemptId: uuidFor(2)
    })
    expect(await nextEvent(iterator)).toMatchObject({ type: 'turn.started', turnId: uuidFor(2) })

    expect(await session.send({ text: 'steer now' }, 'steer')).toEqual({
      commandId: uuidFor(3),
      status: 'accepted',
      mode: 'steer',
      attemptId: uuidFor(2)
    })
    await flushMicrotasks()
    expect(query.userMessages.map((message) => message.message.content)).toEqual([
      'first',
      'steer now'
    ])
  })

  it('queues busy input and drains it after the active turn settles', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()

    await session.send({ text: 'first' }, 'queue')
    await nextEvent(iterator)
    expect(await session.send({ text: 'later work' }, 'queue')).toEqual({
      commandId: uuidFor(3),
      status: 'queued',
      mode: 'queue',
      attemptId: uuidFor(2)
    })
    await flushMicrotasks()
    expect(query.userMessages.map((message) => message.message.content)).toEqual(['first'])

    query.push({ type: 'result', subtype: 'success', is_error: false })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.ended',
      outcome: 'completed'
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(4),
      at: NOW,
      type: 'turn.started',
      input: 'later work'
    })
    await flushMicrotasks()
    expect(query.userMessages.map((message) => message.message.content)).toEqual([
      'first',
      'later work'
    ])
  })

  it('rejects queued and steered input after close', async () => {
    const { session } = await openSession()
    await session.close()
    await expect(session.send({ text: 'late' }, 'queue')).resolves.toMatchObject({
      status: 'rejected',
      mode: 'queue',
      reason: 'Session is closed'
    })
    await expect(session.send({ text: 'late' }, 'steer')).resolves.toMatchObject({
      status: 'rejected',
      mode: 'steer',
      reason: 'Session is closed'
    })
  })
})

describe('ClaudeRuntimeSession interrupt and cancel', () => {
  it('interrupts the active turn, calls query.interrupt and cancels pending approvals', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'work' }, 'queue')
    await nextEvent(iterator)

    const approval = canUseToolOf(query)(
      'Bash',
      { command: 'ls' },
      { toolUseID: 'appr-1' }
    )
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.requested',
      approvalId: 'appr-1',
      turnId: uuidFor(2)
    })

    const receipt = await session.interrupt()
    expect(receipt).toEqual({
      commandId: uuidFor(3),
      status: 'accepted',
      mode: 'interrupt',
      attemptId: uuidFor(2)
    })
    expect(query.interrupt).toHaveBeenCalledTimes(1)
    await expect(approval).resolves.toEqual({
      behavior: 'deny',
      message: 'The request was cancelled.'
    })

    expect(
      await session.respond({ kind: 'approval', approvalId: 'appr-1', decision: 'approved' })
    ).toEqual({
      commandId: uuidFor(4),
      status: 'rejected',
      mode: 'respond',
      attemptId: uuidFor(2),
      reason: 'No pending approval'
    })

    query.push({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      errors: ['interrupted']
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.ended',
      outcome: 'interrupted'
    })
  })

  it('keeps queued input after interrupt and starts it once the turn settles', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'first' }, 'queue')
    await nextEvent(iterator)
    await session.send({ text: 'queued work' }, 'queue')

    await expect(session.interrupt()).resolves.toMatchObject({
      status: 'accepted',
      mode: 'interrupt'
    })
    query.push({ type: 'result', subtype: 'success', is_error: false })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'turn.ended',
      outcome: 'interrupted'
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(5),
      at: NOW,
      type: 'turn.started',
      input: 'queued work'
    })
  })

  it('cancels the active turn, drops queued input and reports canceled', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'first' }, 'queue')
    await nextEvent(iterator)
    await session.send({ text: 'queued work' }, 'queue')

    expect(await session.cancel()).toEqual({
      commandId: uuidFor(4),
      status: 'accepted',
      mode: 'cancel',
      attemptId: uuidFor(2)
    })
    expect(query.interrupt).toHaveBeenCalledTimes(1)

    query.push({ type: 'result', subtype: 'error_during_execution', is_error: true })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.ended',
      outcome: 'canceled'
    })

    await session.send({ text: 'after cancel' }, 'queue')
    await flushMicrotasks()
    expect(query.userMessages.map((message) => message.message.content)).toEqual([
      'first',
      'after cancel'
    ])
  })

  it('rejects interrupt and cancel when no turn is active', async () => {
    const { session, query } = await openSession()
    await expect(session.interrupt()).resolves.toEqual({
      commandId: uuidFor(1),
      status: 'rejected',
      mode: 'interrupt',
      attemptId: SESSION_ID,
      reason: 'No active turn'
    })
    await expect(session.cancel()).resolves.toEqual({
      commandId: uuidFor(2),
      status: 'rejected',
      mode: 'cancel',
      attemptId: SESSION_ID,
      reason: 'No active turn'
    })
    expect(query.interrupt).not.toHaveBeenCalled()
  })

  it('restores the turn mode when query.interrupt fails', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'work' }, 'queue')
    await nextEvent(iterator)
    query.interrupt.mockRejectedValueOnce(new Error('cannot interrupt'))

    await expect(session.interrupt()).resolves.toEqual({
      commandId: uuidFor(3),
      status: 'rejected',
      mode: 'interrupt',
      attemptId: uuidFor(2),
      reason: 'cannot interrupt'
    })

    query.push({ type: 'result', subtype: 'success', is_error: false })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'turn.ended',
      outcome: 'completed'
    })
  })

  it('keeps pending approvals when query.interrupt fails', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'work' }, 'queue')
    await nextEvent(iterator)

    const approval = canUseToolOf(query)(
      'Bash',
      { command: 'ls' },
      { toolUseID: 'appr-live' }
    )
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.requested',
      approvalId: 'appr-live'
    })
    query.interrupt.mockRejectedValueOnce(new Error('cannot interrupt'))

    await expect(session.interrupt()).resolves.toMatchObject({
      status: 'rejected',
      reason: 'cannot interrupt'
    })
    await expect(
      session.respond({ kind: 'approval', approvalId: 'appr-live', decision: 'approved' })
    ).resolves.toMatchObject({ status: 'accepted' })
    await expect(approval).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' }
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.answered',
      approvalId: 'appr-live',
      decision: 'approved'
    })
  })
})

describe('ClaudeRuntimeSession respond and results', () => {
  it('routes approval responses to the pending SDK decision', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'work' }, 'queue')
    await nextEvent(iterator)

    const approval = canUseToolOf(query)(
      'Bash',
      { command: 'ls' },
      { toolUseID: 'appr-1' }
    )
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'approval.requested',
      approvalId: 'appr-1'
    })

    expect(
      await session.respond({ kind: 'approval', approvalId: 'appr-1', decision: 'approved' })
    ).toEqual({
      commandId: uuidFor(3),
      status: 'accepted',
      mode: 'respond',
      attemptId: uuidFor(2)
    })
    await expect(approval).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' }
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'approval.answered',
      approvalId: 'appr-1',
      decision: 'approved'
    })
  })

  it('routes question responses and rejects stale ids', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'ask' }, 'queue')
    await nextEvent(iterator)

    const questions = [
      { question: 'Which file?', options: [{ label: 'a.ts' }, { label: 'b.ts' }] }
    ]
    const pending = canUseToolOf(query)(
      'AskUserQuestion',
      { questions },
      { toolUseID: 'ask-1' }
    )
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'question.requested',
      questionId: 'ask-1:0',
      prompt: 'Which file?',
      options: ['a.ts', 'b.ts']
    })

    expect(
      await session.respond({ kind: 'question', questionId: 'ask-1:0', answer: 'a.ts' })
    ).toEqual({
      commandId: uuidFor(3),
      status: 'accepted',
      mode: 'respond',
      attemptId: uuidFor(2)
    })
    await expect(pending).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { questions, answers: { 'Which file?': 'a.ts' } }
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'question.answered',
      questionId: 'ask-1:0',
      answer: 'a.ts'
    })

    await expect(
      session.respond({ kind: 'question', questionId: 'ask-1:0', answer: 'stale' })
    ).resolves.toEqual({
      commandId: uuidFor(4),
      status: 'rejected',
      mode: 'respond',
      attemptId: uuidFor(2),
      reason: 'No pending question'
    })
  })

  it('maps a successful result to usage, fallback text and a completed turn', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'hello' }, 'queue')
    await nextEvent(iterator)

    query.push({
      type: 'result',
      subtype: 'success',
      is_error: false,
      usage: { input_tokens: 10, output_tokens: 3 },
      result: 'Done'
    })

    expect(await nextEvent(iterator)).toMatchObject({
      type: 'usage',
      turnId: uuidFor(2),
      inputTokens: 10,
      outputTokens: 3
    })
    expect(await nextEvent(iterator)).toMatchObject({
      type: 'text.delta',
      turnId: uuidFor(2),
      delta: 'Done'
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.ended',
      outcome: 'completed'
    })
  })

  it('maps an error result to an error event and a failed turn', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'hello' }, 'queue')
    await nextEvent(iterator)

    query.push({
      type: 'result',
      subtype: 'error_max_turns',
      is_error: true,
      errors: ['Too many turns'],
      usage: { input_tokens: 5, output_tokens: 1 }
    })

    expect(await nextEvent(iterator)).toMatchObject({
      type: 'usage',
      turnId: uuidFor(2)
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'error',
      message: 'Too many turns',
      code: 'claude.result'
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.ended',
      outcome: 'failed'
    })
  })

  it('maps a result flagged is_error even with a success subtype to a failed turn', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'hello' }, 'queue')
    await nextEvent(iterator)

    query.push({ type: 'result', subtype: 'success', is_error: true })

    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'error',
      message: 'Claude turn failed (success)',
      code: 'claude.result'
    })
    expect(await nextEvent(iterator)).toMatchObject({ type: 'turn.ended', outcome: 'failed' })
  })

  it('emits a stream error and fails the active turn when the query throws', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'work' }, 'queue')
    await nextEvent(iterator)

    query.fail(new Error('transport died'))

    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      at: NOW,
      type: 'error',
      message: 'transport died',
      code: 'claude.stream'
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.ended',
      outcome: 'failed'
    })
    expect((await iterator.next()).done).toBe(true)
    await expect(session.send({ text: 'after' }, 'queue')).resolves.toMatchObject({
      status: 'rejected',
      reason: 'Session is closed'
    })
  })

  it('emits a process exit error and fails the active turn when the stream ends unexpectedly', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'work' }, 'queue')
    await nextEvent(iterator)

    query.end()

    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      at: NOW,
      type: 'error',
      message: 'Claude Code session ended unexpectedly.',
      code: 'process.exit'
    })
    expect(await nextEvent(iterator)).toEqual({
      sessionId: SESSION_ID,
      turnId: uuidFor(2),
      at: NOW,
      type: 'turn.ended',
      outcome: 'failed'
    })
    expect((await iterator.next()).done).toBe(true)
  })
})

describe('ClaudeRuntimeSession fork and close', () => {
  it('forks a sibling session with forkSession and a fresh native ref', async () => {
    const { fake, session } = await openSession({ model: 'claude-opus-4' })

    const forked = await session.fork()
    openSessions.push(forked)

    expect(fake.queries).toHaveLength(2)
    const siblingQuery = fake.queries[1]!
    expect(siblingQuery.params.options).toMatchObject({
      resume: SESSION_ID,
      forkSession: true,
      sessionId: uuidFor(2),
      model: 'claude-opus-4',
      cwd: '/work/room'
    })
    expect(forked.id).toBe(uuidFor(1))
    expect(forked.nativeRef).toBe(uuidFor(2))
    expect(forked.nativeRef).not.toBe(session.nativeRef)
  })

  it('close ends the stream, calls query.close, cancels pending requests and rejects later commands', async () => {
    const { session, query } = await openSession()
    const iterator = session.events()[Symbol.asyncIterator]()
    await session.send({ text: 'work' }, 'queue')
    await nextEvent(iterator)

    const approval = canUseToolOf(query)('Bash', { command: 'ls' }, { toolUseID: 'appr-1' })
    expect(await nextEvent(iterator)).toMatchObject({ type: 'approval.requested' })

    await session.close()
    await session.close()

    expect(query.close).toHaveBeenCalledTimes(1)
    await expect(approval).resolves.toEqual({
      behavior: 'deny',
      message: 'The request was cancelled.'
    })
    expect((await iterator.next()).done).toBe(true)
    await expect(session.send({ text: 'late' }, 'queue')).resolves.toMatchObject({
      status: 'rejected',
      reason: 'Session is closed'
    })
    await expect(session.interrupt()).resolves.toMatchObject({
      status: 'rejected',
      reason: 'Session is closed'
    })
    await expect(session.cancel()).resolves.toMatchObject({
      status: 'rejected',
      reason: 'Session is closed'
    })
    await expect(
      session.respond({ kind: 'approval', approvalId: 'appr-1', decision: 'approved' })
    ).resolves.toMatchObject({ status: 'rejected', reason: 'Session is closed' })
    await expect(session.fork()).rejects.toThrow('Session is closed')
  })
})
