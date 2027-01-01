import { Role as SdkRole, TaskState } from '@a2a-js/sdk'
import type {
  AgentCard,
  Artifact as SdkArtifact,
  Message as SdkMessage,
  Part as SdkPart,
  StreamResponse,
  Task as SdkTask
} from '@a2a-js/sdk'
import { describe, expect, it, vi } from 'vitest'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { RuntimeSession } from '../../shared/harness/runtime'
import {
  assertV1JsonRpcCard,
  createRemoteA2aClient,
  createRemoteA2aFetch,
  type RemoteA2aClient
} from './remote-a2a-client'
import { RemoteA2aRuntimeAdapter } from './remote-a2a-adapter'

const profile = {
  kind: 'a2a' as const,
  id: 'eve',
  name: 'Eve Remote',
  baseUrl: 'https://agent.example',
  cardPath: '/.well-known/agent-card.json',
  auth: 'bearer' as const
}

function textPart(value: string): SdkPart {
  return {
    content: { $case: 'text' as const, value },
    metadata: undefined,
    filename: '',
    mediaType: 'text/plain'
  }
}

function agentMessage(text: string, taskId = 'task-1', contextId = 'ctx'): SdkMessage {
  return {
    messageId: 'msg-1',
    contextId,
    taskId,
    role: SdkRole.ROLE_AGENT,
    parts: [textPart(text)],
    metadata: undefined,
    extensions: [],
    referenceTaskIds: []
  }
}

function artifact(artifactId: string, text: string): SdkArtifact {
  return {
    artifactId,
    name: 'result',
    description: '',
    parts: [textPart(text)],
    metadata: undefined,
    extensions: []
  }
}

function taskSnapshot(
  options: {
    id?: string
    contextId?: string
    state?: TaskState
    text?: string
    artifacts?: SdkArtifact[]
    metadata?: Record<string, unknown>
  } = {}
): SdkTask {
  return {
    id: options.id ?? 'task-1',
    contextId: options.contextId ?? 'ctx',
    status: {
      state: options.state ?? TaskState.TASK_STATE_COMPLETED,
      message: options.text ? agentMessage(options.text) : undefined,
      timestamp: undefined
    },
    artifacts: options.artifacts ?? [],
    history: [],
    metadata: options.metadata as SdkTask['metadata']
  }
}

function statusUpdate(
  state: TaskState,
  options: { taskId?: string; text?: string; metadata?: Record<string, unknown> } = {}
): StreamResponse {
  return {
    payload: {
      $case: 'statusUpdate',
      value: {
        taskId: options.taskId ?? 'task-1',
        contextId: 'ctx',
        status: {
          state,
          message: options.text
            ? agentMessage(options.text, options.taskId ?? 'task-1')
            : undefined,
          timestamp: undefined
        },
        metadata: options.metadata
      }
    }
  }
}

function taskEvent(task: SdkTask): StreamResponse {
  return { payload: { $case: 'task', value: task } }
}

function artifactEvent(
  artifactId: string,
  text: string,
  options: { append?: boolean } = {}
): StreamResponse {
  return {
    payload: {
      $case: 'artifactUpdate',
      value: {
        taskId: 'task-1',
        contextId: 'ctx',
        artifact: artifact(artifactId, text),
        append: options.append ?? false,
        lastChunk: true,
        metadata: undefined
      }
    }
  }
}

function messageEvent(text: string): StreamResponse {
  return { payload: { $case: 'message', value: agentMessage(text, '', 'ctx') } }
}

function streamOf(responses: StreamResponse[]): AsyncGenerator<StreamResponse, void, undefined> {
  return (async function* () {
    for (const response of responses) yield response
  })()
}

function cardWith(options: { streaming?: boolean; version?: string } = {}): AgentCard {
  return {
    name: 'Eve Remote',
    description: '',
    version: options.version ?? '1.2.3',
    capabilities: {
      streaming: options.streaming ?? true,
      pushNotifications: false,
      extensions: [],
      extendedAgentCard: false
    },
    supportedInterfaces: [
      {
        url: 'https://agent.example/a2a',
        protocolBinding: 'JSONRPC',
        protocolVersion: '1.0',
        tenant: ''
      }
    ],
    provider: undefined,
    securitySchemes: {},
    securityRequirements: [],
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: [],
    signatures: []
  }
}

function stubClient(
  options: {
    streaming?: boolean
    version?: string
    sendMessage?: RemoteA2aClient['sendMessage']
    sendMessageStream?: RemoteA2aClient['sendMessageStream']
    resubscribeTask?: RemoteA2aClient['resubscribeTask']
    getTask?: RemoteA2aClient['getTask']
    cancelTask?: RemoteA2aClient['cancelTask']
  } = {}
): RemoteA2aClient {
  return {
    card: cardWith({
      ...(options.streaming !== undefined ? { streaming: options.streaming } : {}),
      ...(options.version !== undefined ? { version: options.version } : {})
    }),
    sendMessage: vi.fn(
      options.sendMessage ??
        (async () => {
          throw new Error('unexpected sendMessage')
        })
    ),
    sendMessageStream: vi.fn(
      options.sendMessageStream ??
        (() => {
          throw new Error('unexpected sendMessageStream')
        })
    ),
    resubscribeTask: vi.fn(
      options.resubscribeTask ??
        (() => {
          throw new Error('unexpected resubscribeTask')
        })
    ),
    getTask: vi.fn(
      options.getTask ??
        (async () => {
          throw new Error('unexpected getTask')
        })
    ),
    cancelTask: vi.fn(
      options.cancelTask ??
        (async () => {
          throw new Error('unexpected cancelTask')
        })
    )
  } as unknown as RemoteA2aClient
}

class EventCollector {
  readonly events: RuntimeEvent[] = []
  private waiters: Array<{
    predicate: (events: RuntimeEvent[]) => boolean
    resolve: () => void
    timer: ReturnType<typeof setTimeout>
  }> = []
  private finished = false

  constructor(session: RuntimeSession) {
    void (async () => {
      try {
        for await (const event of session.events()) this.push(event)
      } finally {
        this.finished = true
      }
    })()
  }

  private push(event: RuntimeEvent): void {
    this.events.push(event)
    this.notify()
  }

  private notify(): void {
    for (const waiter of [...this.waiters]) {
      if (!waiter.predicate(this.events)) continue
      clearTimeout(waiter.timer)
      this.waiters = this.waiters.filter((item) => item !== waiter)
      waiter.resolve()
    }
  }

  waitFor(predicate: (events: RuntimeEvent[]) => boolean, timeoutMs = 2_000): Promise<void> {
    if (predicate(this.events)) return Promise.resolve()
    if (this.finished) return Promise.reject(new Error('Event stream ended early'))
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((item) => item.timer !== timer)
        reject(
          new Error(
            `Timed out waiting for event; saw: ${this.events.map((event) => event.type).join(', ')}`
          )
        )
      }, timeoutMs)
      this.waiters.push({ predicate, resolve, timer })
    })
  }

  has(type: RuntimeEvent['type']): boolean {
    return this.events.some((event) => event.type === type)
  }
}

function adapterFor(
  client: RemoteA2aClient,
  options: { pollIntervalMs?: number } = {}
): RemoteA2aRuntimeAdapter {
  return new RemoteA2aRuntimeAdapter({
    profile,
    readToken: async () => 'token',
    client,
    idFactory: () => 'generated-id',
    ...(options.pollIntervalMs !== undefined ? { pollIntervalMs: options.pollIntervalMs } : {})
  })
}

describe('RemoteA2aRuntimeAdapter', () => {
  it('probes the card, advertises coarse capabilities and reuses a stored context id', async () => {
    const client = stubClient({ version: '1.2.3' })
    const adapter = adapterFor(client)
    expect(adapter.id).toBe('remote-a2a:eve')
    expect(adapter.name).toBe('Eve Remote')
    expect(await adapter.probe()).toEqual({ available: true, version: '1.2.3' })
    expect(await adapter.capabilities()).toMatchObject({
      steer: false,
      queue: true,
      approvals: true,
      questions: true,
      resume: true,
      streaming: 'coarse'
    })
    const stored = await adapter.openSession({ metadata: { nativeRef: 'stored-context' } })
    expect(stored.nativeRef).toBe('stored-context')
    const fresh = await adapter.openSession({})
    expect(fresh.nativeRef).toBe('generated-id')
    const failed = new RemoteA2aRuntimeAdapter({
      profile,
      readToken: async () => 'token',
      client: undefined,
      fetchImpl: async () => new Response('offline', { status: 503 }),
      requestTimeoutMs: 100
    })
    expect(await failed.probe()).toMatchObject({ available: false })
  })

  it('streams status updates, folds artifact chunks and completes with the artifact text', async () => {
    const sendMessageStream = vi.fn<RemoteA2aClient['sendMessageStream']>(() =>
      streamOf([
        taskEvent(taskSnapshot({ state: TaskState.TASK_STATE_SUBMITTED })),
        statusUpdate(TaskState.TASK_STATE_WORKING, { text: 'Working' }),
        artifactEvent('a-1', 'Hello'),
        artifactEvent('a-1', ' world', { append: true }),
        statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Hello world' })
      ])
    )
    const client = stubClient({
      sendMessageStream: sendMessageStream as unknown as RemoteA2aClient['sendMessageStream']
    })
    const adapter = adapterFor(client)
    const session = await adapter.openSession({
      sessionId: 'session-1',
      workspace: { path: '/not/sent/to/remote' },
      metadata: { nativeRef: 'ctx-room' }
    })
    expect(session.id).toBe('session-1')
    expect(session.nativeRef).toBe('ctx-room')
    const collector = new EventCollector(session)
    const receipt = await session.send({ text: 'Do the work' }, 'queue')
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'queue' })
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    const request = sendMessageStream.mock.calls[0]![0]
    expect(request).toMatchObject({
      message: {
        contextId: 'ctx-room',
        taskId: '',
        role: SdkRole.ROLE_USER
      }
    })
    expect(request.message!.parts[0]!.content).toEqual({ $case: 'text', value: 'Do the work' })
    const statuses = collector.events.filter(
      (event) => event.type === 'diagnostics' && event.code === 'a2a.status'
    )
    expect(
      statuses.map((event) =>
        event.type === 'diagnostics' && event.native && typeof event.native === 'object'
          ? (event.native as { a2a: { state: string } }).a2a.state
          : null
      )
    ).toEqual(['submitted', 'working', 'completed'])
    const text = collector.events
      .filter((event) => event.type === 'text.delta')
      .map((event) => (event.type === 'text.delta' ? event.delta : ''))
      .join('')
    expect(text).toBe('Hello world')
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
    await session.close()
  })

  it('answers an input-required question with a follow-up carrying context and task ids', async () => {
    const pending = statusUpdate(TaskState.TASK_STATE_INPUT_REQUIRED, {
      text: 'Which file?',
      metadata: {
        a2aPending: {
          kind: 'question',
          id: 'q-1',
          prompt: 'Which file?',
          options: ['a.ts', 'b.ts']
        }
      }
    })
    const sendMessageStream = vi
      .fn()
      .mockReturnValueOnce(streamOf([statusUpdate(TaskState.TASK_STATE_WORKING), pending]))
      .mockReturnValueOnce(
        streamOf([
          artifactEvent('a-1', 'Used a.ts'),
          statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Used a.ts' })
        ])
      )
    const client = stubClient({
      sendMessageStream: sendMessageStream as unknown as RemoteA2aClient['sendMessageStream']
    })
    const session = await adapterFor(client).openSession({ metadata: { nativeRef: 'ctx-1' } })
    const collector = new EventCollector(session)
    await session.send({ text: 'Edit a file' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'question.requested'))
    const question = collector.events.find((event) => event.type === 'question.requested')
    expect(question).toMatchObject({
      type: 'question.requested',
      questionId: 'q-1',
      prompt: 'Which file?',
      options: ['a.ts', 'b.ts']
    })
    expect(
      await session.respond({ kind: 'question', questionId: 'wrong', answer: 'a.ts' })
    ).toMatchObject({ status: 'rejected', reason: 'Response does not match the pending request' })
    const receipt = await session.respond({
      kind: 'question',
      questionId: 'q-1',
      answer: 'a.ts'
    })
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'respond' })
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(collector.events.find((event) => event.type === 'question.answered')).toMatchObject({
      questionId: 'q-1',
      answer: 'a.ts'
    })
    const followUp = sendMessageStream.mock.calls[1]![0]
    expect(followUp.message).toMatchObject({ contextId: 'ctx-1', taskId: 'task-1' })
    expect(followUp.message.parts[0].content).toEqual({ $case: 'text', value: 'a.ts' })
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
    await session.close()
  })

  it('surfaces approval metadata and sends approved or denied follow-up text', async () => {
    const pending = statusUpdate(TaskState.TASK_STATE_INPUT_REQUIRED, {
      text: 'Publish?\nExternal action',
      metadata: {
        a2aPending: {
          kind: 'approval',
          id: 'ap-1',
          title: 'Publish?',
          detail: 'External action'
        }
      }
    })
    const sendMessageStream = vi
      .fn()
      .mockReturnValueOnce(streamOf([pending]))
      .mockReturnValueOnce(
        streamOf([statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Published' })])
      )
    const client = stubClient({
      sendMessageStream: sendMessageStream as unknown as RemoteA2aClient['sendMessageStream']
    })
    const session = await adapterFor(client).openSession({ metadata: { nativeRef: 'ctx-2' } })
    const collector = new EventCollector(session)
    await session.send({ text: 'Publish it' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'approval.requested'))
    expect(collector.events.find((event) => event.type === 'approval.requested')).toMatchObject({
      approvalId: 'ap-1',
      title: 'Publish?',
      detail: 'External action'
    })
    expect(
      await session.respond({ kind: 'question', questionId: 'ap-1', answer: 'yes' })
    ).toMatchObject({ status: 'rejected', reason: 'Response does not match the pending request' })
    expect(
      await session.respond({ kind: 'approval', approvalId: 'ap-1', decision: 'approved' })
    ).toMatchObject({ status: 'accepted', mode: 'respond' })
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(sendMessageStream.mock.calls[1]![0].message.parts[0].content).toEqual({
      $case: 'text',
      value: 'approve'
    })
    expect(collector.events.find((event) => event.type === 'approval.answered')).toMatchObject({
      approvalId: 'ap-1',
      decision: 'approved'
    })
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
    await session.close()
  })

  it('surfaces generic input-required as a question prompt with a generated id', async () => {
    const sendMessageStream = vi
      .fn()
      .mockReturnValueOnce(
        streamOf([statusUpdate(TaskState.TASK_STATE_INPUT_REQUIRED, { text: 'Need colour' })])
      )
      .mockReturnValueOnce(
        streamOf([statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Blue chosen' })])
      )
    const client = stubClient({
      sendMessageStream: sendMessageStream as unknown as RemoteA2aClient['sendMessageStream']
    })
    const session = await adapterFor(client).openSession({ metadata: { nativeRef: 'ctx-3' } })
    const collector = new EventCollector(session)
    await session.send({ text: 'Pick a colour' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'question.requested'))
    expect(collector.events.find((event) => event.type === 'question.requested')).toMatchObject({
      questionId: 'task-1:input:1',
      prompt: 'Need colour'
    })
    await session.respond({ kind: 'question', questionId: 'task-1:input:1', answer: 'blue' })
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(sendMessageStream.mock.calls[1]![0].message.parts[0].content).toEqual({
      $case: 'text',
      value: 'blue'
    })
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'completed' })
    await session.close()
  })

  it('fails clearly on auth-required, failure, rejection and canceled statuses', async () => {
    const cases: Array<{ state: TaskState; outcome: string; code?: string }> = [
      {
        state: TaskState.TASK_STATE_AUTH_REQUIRED,
        outcome: 'failed',
        code: 'a2a.auth-required'
      },
      { state: TaskState.TASK_STATE_FAILED, outcome: 'failed', code: 'a2a.failed' },
      { state: TaskState.TASK_STATE_REJECTED, outcome: 'failed', code: 'a2a.rejected' },
      { state: TaskState.TASK_STATE_CANCELED, outcome: 'canceled' }
    ]
    for (const item of cases) {
      const client = stubClient({
        sendMessageStream: (() =>
          streamOf([
            statusUpdate(item.state, { text: `ended ${item.state}` })
          ])) as unknown as RemoteA2aClient['sendMessageStream']
      })
      const session = await adapterFor(client).openSession({ metadata: { nativeRef: 'ctx' } })
      const collector = new EventCollector(session)
      await session.send({ text: 'run' }, 'queue')
      await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
      expect(collector.events.at(-1)).toMatchObject({
        type: 'turn.ended',
        outcome: item.outcome
      })
      if (item.code) {
        expect(collector.events.find((event) => event.type === 'error')).toMatchObject({
          code: item.code
        })
      }
      await session.close()
    }
  })

  it('completes a direct message response without a task and polls GetTask for blocking mode', async () => {
    const messageClient = stubClient({
      sendMessageStream: (() =>
        streamOf([
          messageEvent('Direct answer')
        ])) as unknown as RemoteA2aClient['sendMessageStream']
    })
    const messageSession = await adapterFor(messageClient).openSession({
      metadata: { nativeRef: 'ctx-direct' }
    })
    const messageCollector = new EventCollector(messageSession)
    await messageSession.send({ text: 'hello' }, 'queue')
    await messageCollector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(messageCollector.events.find((event) => event.type === 'text.delta')).toMatchObject({
      delta: 'Direct answer'
    })
    expect(messageCollector.events.at(-1)).toMatchObject({
      type: 'turn.ended',
      outcome: 'completed'
    })
    await messageSession.close()

    const getTask = vi.fn().mockResolvedValueOnce(
      taskSnapshot({
        state: TaskState.TASK_STATE_COMPLETED,
        artifacts: [artifact('a-1', 'Polled result')]
      })
    )
    const sendMessage = vi.fn(async () => taskSnapshot({ state: TaskState.TASK_STATE_WORKING }))
    const blocking = stubClient({
      streaming: false,
      sendMessage: sendMessage as unknown as RemoteA2aClient['sendMessage'],
      getTask: getTask as unknown as RemoteA2aClient['getTask']
    })
    const blockingSession = await adapterFor(blocking, { pollIntervalMs: 1 }).openSession({
      metadata: { nativeRef: 'ctx-blocking' }
    })
    const blockingCollector = new EventCollector(blockingSession)
    await blockingSession.send({ text: 'poll me' }, 'queue')
    await blockingCollector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(getTask).toHaveBeenCalledWith({ tenant: '', id: 'task-1' }, expect.anything())
    expect(blockingCollector.events.find((event) => event.type === 'text.delta')).toMatchObject({
      delta: 'Polled result'
    })
    expect(blockingCollector.events.at(-1)).toMatchObject({
      type: 'turn.ended',
      outcome: 'completed'
    })
    await blockingSession.close()
  })

  it('resubscribes after a dropped stream and reports an unrecoverable stream error', async () => {
    const dropped = (async function* (): AsyncGenerator<StreamResponse, void, undefined> {
      yield statusUpdate(TaskState.TASK_STATE_WORKING)
      throw new Error('socket reset')
    })()
    const resubscribeTask = vi.fn(() =>
      streamOf([
        artifactEvent('a-1', 'Recovered'),
        statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Recovered' })
      ])
    )
    const recovered = stubClient({
      sendMessageStream: (() => dropped) as unknown as RemoteA2aClient['sendMessageStream'],
      resubscribeTask: resubscribeTask as unknown as RemoteA2aClient['resubscribeTask']
    })
    const session = await adapterFor(recovered).openSession({
      metadata: { nativeRef: 'ctx-retry' }
    })
    const collector = new EventCollector(session)
    await session.send({ text: 'recover' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(resubscribeTask).toHaveBeenCalledWith({ tenant: '', id: 'task-1' }, expect.anything())
    expect(collector.events.find((event) => event.type === 'text.delta')).toMatchObject({
      delta: 'Recovered'
    })
    expect(collector.events.at(-1)).toMatchObject({
      type: 'turn.ended',
      outcome: 'completed'
    })
    await session.close()

    const broken = stubClient({
      sendMessageStream: (() => {
        throw new Error('connection refused')
      }) as unknown as RemoteA2aClient['sendMessageStream']
    })
    const brokenSession = await adapterFor(broken).openSession({
      metadata: { nativeRef: 'ctx-broken' }
    })
    const brokenCollector = new EventCollector(brokenSession)
    await brokenSession.send({ text: 'fail' }, 'queue')
    await brokenCollector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(brokenCollector.events.find((event) => event.type === 'error')).toMatchObject({
      code: 'a2a.request',
      message: 'connection refused'
    })
    expect(brokenCollector.events.at(-1)).toMatchObject({
      type: 'turn.ended',
      outcome: 'failed'
    })
    await brokenSession.close()
  })

  it('rejects responding while a cancel is in flight', async () => {
    let releaseCancel: () => void = () => undefined
    const cancelTask = vi.fn(
      () =>
        new Promise<SdkTask>((resolve) => {
          releaseCancel = () => resolve(taskSnapshot({ state: TaskState.TASK_STATE_CANCELED }))
        })
    )
    const sendMessageStream = vi
      .fn()
      .mockReturnValueOnce(
        streamOf([statusUpdate(TaskState.TASK_STATE_INPUT_REQUIRED, { text: 'Need colour' })])
      )
      .mockReturnValueOnce(
        streamOf([statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Blue chosen' })])
      )
    const client = stubClient({
      sendMessageStream: sendMessageStream as unknown as RemoteA2aClient['sendMessageStream'],
      cancelTask: cancelTask as unknown as RemoteA2aClient['cancelTask']
    })
    const session = await adapterFor(client).openSession({
      metadata: { nativeRef: 'ctx-cancel-race' }
    })
    const collector = new EventCollector(session)
    await session.send({ text: 'Pick a colour' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'question.requested'))

    const cancelPromise = session.cancel()
    const response = await session.respond({
      kind: 'question',
      questionId: 'task-1:input:1',
      answer: 'blue'
    })
    expect(response).toMatchObject({ status: 'rejected' })

    releaseCancel()
    expect(await cancelPromise).toMatchObject({ status: 'accepted', mode: 'cancel' })
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'canceled' })
    expect(sendMessageStream).toHaveBeenCalledTimes(1)
    await session.close()
  })

  it('waits for an in-flight cancel before sending a resolved follow-up answer', async () => {
    let releaseCancel: () => void = () => undefined
    const cancelTask = vi.fn(
      () =>
        new Promise<SdkTask>((resolve) => {
          releaseCancel = () => resolve(taskSnapshot({ state: TaskState.TASK_STATE_CANCELED }))
        })
    )
    const sendMessageStream = vi
      .fn()
      .mockReturnValueOnce(
        streamOf([statusUpdate(TaskState.TASK_STATE_INPUT_REQUIRED, { text: 'Need colour' })])
      )
      .mockReturnValueOnce(
        streamOf([statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Blue chosen' })])
      )
    const client = stubClient({
      sendMessageStream: sendMessageStream as unknown as RemoteA2aClient['sendMessageStream'],
      cancelTask: cancelTask as unknown as RemoteA2aClient['cancelTask']
    })
    const session = await adapterFor(client).openSession({
      metadata: { nativeRef: 'ctx-answer-cancel' }
    })
    const collector = new EventCollector(session)
    await session.send({ text: 'Pick a colour' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'question.requested'))

    const responsePromise = session.respond({
      kind: 'question',
      questionId: 'task-1:input:1',
      answer: 'blue'
    })
    const cancelPromise = session.cancel()
    expect(await responsePromise).toMatchObject({ status: 'accepted', mode: 'respond' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(sendMessageStream).toHaveBeenCalledTimes(1)

    releaseCancel()
    expect(await cancelPromise).toMatchObject({ status: 'accepted', mode: 'cancel' })
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'canceled' })
    expect(sendMessageStream).toHaveBeenCalledTimes(1)
    await session.close()
  })

  it('rejects a second cancel while one is already in flight', async () => {
    let releaseCancel: () => void = () => undefined
    const cancelTask = vi.fn(
      () =>
        new Promise<SdkTask>((resolve) => {
          releaseCancel = () => resolve(taskSnapshot({ state: TaskState.TASK_STATE_CANCELED }))
        })
    )
    const stream = vi.fn((_request: unknown, options?: { signal?: AbortSignal }) =>
      (async function* (): AsyncGenerator<StreamResponse, void, undefined> {
        yield statusUpdate(TaskState.TASK_STATE_WORKING)
        await new Promise<void>((resolve) => {
          if (options?.signal?.aborted) return resolve()
          options?.signal?.addEventListener('abort', () => resolve(), { once: true })
        })
      })()
    )
    const client = stubClient({
      sendMessageStream: stream as unknown as RemoteA2aClient['sendMessageStream'],
      cancelTask: cancelTask as unknown as RemoteA2aClient['cancelTask']
    })
    const session = await adapterFor(client).openSession({
      metadata: { nativeRef: 'ctx-double-cancel' }
    })
    const collector = new EventCollector(session)
    await session.send({ text: 'long work' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'diagnostics'))

    const first = session.cancel()
    const second = await session.cancel()
    expect(second).toMatchObject({
      status: 'rejected',
      reason: 'Turn cancellation is already in progress'
    })
    releaseCancel()
    expect(await first).toMatchObject({ status: 'accepted', mode: 'cancel' })
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'canceled' })
    await session.close()
  })

  it('cancels the active remote task and rejects commands after close or with no turn', async () => {
    const stream = vi.fn((_request: unknown, options?: { signal?: AbortSignal }) =>
      (async function* (): AsyncGenerator<StreamResponse, void, undefined> {
        yield statusUpdate(TaskState.TASK_STATE_WORKING)
        await new Promise<void>((resolve) => {
          if (options?.signal?.aborted) return resolve()
          options?.signal?.addEventListener('abort', () => resolve(), { once: true })
        })
      })()
    )
    const cancelTask = vi.fn(async () => taskSnapshot({ state: TaskState.TASK_STATE_CANCELED }))
    const client = stubClient({
      sendMessageStream: stream as unknown as RemoteA2aClient['sendMessageStream'],
      cancelTask: cancelTask as unknown as RemoteA2aClient['cancelTask']
    })
    const session = await adapterFor(client).openSession({ metadata: { nativeRef: 'ctx-cancel' } })
    const collector = new EventCollector(session)
    expect(await session.cancel()).toMatchObject({ status: 'rejected', reason: 'No active turn' })
    await session.send({ text: 'long work' }, 'queue')
    await collector.waitFor((events) => events.some((event) => event.type === 'diagnostics'))
    const receipt = await session.cancel()
    expect(receipt).toMatchObject({ status: 'accepted', mode: 'cancel' })
    expect(cancelTask).toHaveBeenCalledWith(
      { tenant: '', id: 'task-1', metadata: undefined },
      expect.anything()
    )
    await collector.waitFor((events) => events.some((event) => event.type === 'turn.ended'))
    expect(collector.events.at(-1)).toMatchObject({ type: 'turn.ended', outcome: 'canceled' })
    await session.close()
    expect(await session.send({ text: 'after close' }, 'queue')).toMatchObject({
      status: 'rejected',
      reason: 'Session is closed'
    })
    expect(await session.respond({ kind: 'question', questionId: 'q', answer: 'x' })).toMatchObject(
      { status: 'rejected', reason: 'Session is closed' }
    )
  })

  it('queues busy input and starts the next turn after the active one ends', async () => {
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    const sendMessageStream = vi
      .fn()
      .mockReturnValueOnce(
        (async function* (): AsyncGenerator<StreamResponse, void, undefined> {
          yield statusUpdate(TaskState.TASK_STATE_WORKING)
          await firstGate
          yield statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'First done' })
        })()
      )
      .mockReturnValueOnce(
        streamOf([
          artifactEvent('a-2', 'Second done'),
          statusUpdate(TaskState.TASK_STATE_COMPLETED, { text: 'Second done' })
        ])
      )
    const client = stubClient({
      sendMessageStream: sendMessageStream as unknown as RemoteA2aClient['sendMessageStream']
    })
    const session = await adapterFor(client).openSession({ metadata: { nativeRef: 'ctx-queue' } })
    const collector = new EventCollector(session)
    const first = await session.send({ text: 'first' }, 'queue')
    expect(first).toMatchObject({ status: 'accepted' })
    await collector.waitFor((events) => events.some((event) => event.type === 'diagnostics'))
    const queued = await session.send({ text: 'second' }, 'queue')
    expect(queued).toMatchObject({ status: 'queued', mode: 'queue' })
    expect(await session.send({ text: 'steer me' }, 'steer')).toMatchObject({
      status: 'rejected',
      mode: 'steer'
    })
    releaseFirst()
    await collector.waitFor(
      (events) => events.filter((event) => event.type === 'turn.ended').length >= 2
    )
    expect(sendMessageStream).toHaveBeenCalledTimes(2)
    expect(sendMessageStream.mock.calls[1]![0].message.parts[0].content).toEqual({
      $case: 'text',
      value: 'second'
    })
    const starts = collector.events.filter((event) => event.type === 'turn.started')
    expect(starts.map((event) => (event.type === 'turn.started' ? event.input : null))).toEqual([
      'first',
      'second'
    ])
    expect(
      collector.events
        .filter((event) => event.type === 'text.delta')
        .map((event) => (event.type === 'text.delta' ? event.delta : ''))
    ).toEqual(['First done', 'Second done'])
    await session.close()
  })
})

describe('remote A2A client helpers', () => {
  it('adds bearer auth from the secret reader and fails when it is missing', async () => {
    const base = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      return new Response(
        JSON.stringify({ headers: Object.fromEntries(new Headers(init?.headers)) })
      )
    })
    const fetchImpl = base as unknown as typeof fetch
    const noAuth = createRemoteA2aFetch({
      auth: 'none',
      readToken: async () => 'unused',
      fetchImpl
    })
    await noAuth('https://agent.example/card')
    expect(new Headers(base.mock.calls[0]![1]?.headers).has('authorization')).toBe(false)

    const readToken = vi.fn(async () => 'secret-token')
    const bearer = createRemoteA2aFetch({ auth: 'bearer', readToken, fetchImpl })
    await bearer('https://agent.example/card', { headers: { 'A2A-Version': '1.0' } })
    expect(readToken).toHaveBeenCalledTimes(1)
    const headers = new Headers(base.mock.calls[1]![1]?.headers)
    expect(headers.get('authorization')).toBe('Bearer secret-token')
    expect(headers.get('a2a-version')).toBe('1.0')

    const missing = createRemoteA2aFetch({
      auth: 'bearer',
      readToken: async () => null,
      fetchImpl
    })
    await expect(missing('https://agent.example/card')).rejects.toThrow(
      'Remote A2A bearer token is not configured'
    )
  })

  it('uses the authenticated JSON-RPC transport when a card lists REST first', async () => {
    const card = cardWith()
    const restFirst = {
      ...card,
      supportedInterfaces: [
        {
          url: 'https://agent.example/rest',
          protocolBinding: 'HTTP+JSON',
          protocolVersion: '1.0',
          tenant: ''
        },
        ...card.supportedInterfaces
      ]
    }
    const rpcCalls: Array<{ url: string; auth: string | null }> = []
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/.well-known/agent-card.json')) {
        return new Response(JSON.stringify(restFirst), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }
      rpcCalls.push({ url, auth: new Headers(init?.headers).get('authorization') })
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          error: { code: -32601, message: 'method not found' }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })
    const globalFetch = vi.fn(async () => new Response('{}', { status: 500 }))
    vi.stubGlobal('fetch', globalFetch)
    try {
      const client = await createRemoteA2aClient({
        baseUrl: 'https://agent.example',
        cardPath: '/.well-known/agent-card.json',
        auth: 'bearer',
        readToken: async () => 'secret-token',
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
      await expect(
        client.sendMessage(
          { tenant: '', message: undefined, configuration: undefined, metadata: undefined },
          {}
        )
      ).rejects.toThrow()
      expect(globalFetch).not.toHaveBeenCalled()
      expect(rpcCalls).toEqual([{ url: 'https://agent.example/a2a', auth: 'Bearer secret-token' }])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('accepts only v1 JSON-RPC agent cards', () => {
    expect(() => assertV1JsonRpcCard(cardWith())).not.toThrow()
    expect(() =>
      assertV1JsonRpcCard({
        ...cardWith(),
        supportedInterfaces: [
          {
            url: 'https://agent.example/a2a',
            protocolBinding: 'JSONRPC',
            protocolVersion: '0.3',
            tenant: ''
          }
        ]
      })
    ).toThrow('Unsupported A2A protocol version "0.3" (v1.0 required)')
    expect(() =>
      assertV1JsonRpcCard({
        ...cardWith(),
        supportedInterfaces: [
          {
            url: 'https://agent.example/a2a',
            protocolBinding: 'GRPC',
            protocolVersion: '1.0',
            tenant: ''
          }
        ]
      })
    ).toThrow('JSON-RPC interface')
  })
})
