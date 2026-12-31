import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ClientFactory,
  ClientFactoryOptions,
  DefaultAgentCardResolver,
  JsonRpcTransportFactory
} from '@a2a-js/sdk/client'
import { Role as SdkRole, TaskState } from '@a2a-js/sdk'
import type {
  CancelTaskRequest,
  GetTaskRequest,
  ListTasksRequest,
  Message as SdkMessage,
  SendMessageRequest,
  SubscribeToTaskRequest,
  Task as SdkTask
} from '@a2a-js/sdk'
import type { A2aServerSettings } from '../../shared/a2a-server'
import type { RuntimeEvent } from '../../shared/harness/events'
import type {
  OpenSessionRequest,
  Receipt,
  RuntimeAdapter,
  RuntimeCapabilities,
  RuntimeInput,
  RuntimeResponse,
  RuntimeSession
} from '../../shared/harness/runtime'
import type { Team } from '../../shared/team-types'
import type { Bot } from '../../shared/types'
import { FakeRuntimeAdapter } from '../harness/fake-adapter'
import type { FakeTurnScript } from '../harness/fake-script'
import { createHarnessFoundation, type HarnessFoundation } from '../harness/foundation'
import { RuntimeEventQueue } from '../harness/runtime-event-queue'
import { openAppDatabase, type AppDatabase } from '../storage/database'
import type { ExposureDirectories } from './exposures'
import { A2aServerService } from './service'
import { A2aTaskStore, listTaskExposureIds } from './task-store'

interface Stack {
  foundation: HarnessFoundation
  service: A2aServerService
  app: AppDatabase
  workspaceRoot: string
  getSettings: () => A2aServerSettings
  setSettings: (settings: A2aServerSettings) => void
  setToken: (token: string | null) => void
}

const stacks: Stack[] = []
const dirs: string[] = []

const bot: Bot = {
  id: 'bot-1',
  name: 'Researcher',
  color: '#22d3ee',
  createdAt: 1,
  workspace: join(tmpdir(), 'researcher'),
  profile: { roleID: 'analyst', skillIDs: [], description: 'Researches topics' }
}

const writerTeam: Team = {
  id: 'team-1',
  name: 'Launch Team',
  brief: 'Writes launch copy',
  members: [
    { kind: 'agent', id: 'bot-1', name: 'Researcher' },
    { kind: 'opencode', id: 'writer', name: 'Writer' }
  ],
  createdAt: 1,
  updatedAt: 1
}

const directories: ExposureDirectories = {
  bots: {
    list: async () => [bot],
    get: async (id) => (id === bot.id ? bot : undefined)
  },
  teams: {
    list: async () => [writerTeam],
    get: async (id) => (id === writerTeam.id ? writerTeam : undefined)
  }
}

async function createStack(
  scripts: FakeTurnScript[],
  settings: A2aServerSettings,
  options: { token?: string | null } = {}
): Promise<Stack> {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'a2a-integration-'))
  dirs.push(workspaceRoot)
  const adapter = new FakeRuntimeAdapter({ id: 'opencode', scripts })
  const app = openAppDatabase(':memory:')
  const foundation = createHarnessFoundation(':memory:', {
    workspaceRoot,
    adapters: [adapter],
    database: app
  })
  let stored = settings
  let token = options.token ?? null
  const service = new A2aServerService({
    orchestrator: foundation.orchestrator,
    directories,
    readSettings: async () => stored,
    readToken: async () => token,
    tokenPersisted: async () => token !== null,
    secureStorageAvailable: async () => true,
    taskStoreFor: (exposureId) => new A2aTaskStore(app.db, exposureId),
    listStoredExposureIds: async () => listTaskExposureIds(app.db)
  })
  const stack: Stack = {
    foundation,
    service,
    app,
    workspaceRoot,
    getSettings: () => stored,
    setSettings: (next) => {
      stored = next
    },
    setToken: (next) => {
      token = next
    }
  }
  stacks.push(stack)
  await service.start()
  return stack
}

async function createPersistentStack(options: {
  databaseFile: string
  workspaceRoot: string
  adapter: RuntimeAdapter
  settings: A2aServerSettings
}): Promise<Stack> {
  const app = openAppDatabase(options.databaseFile)
  const foundation = createHarnessFoundation(options.databaseFile, {
    workspaceRoot: options.workspaceRoot,
    adapters: [options.adapter],
    database: app
  })
  let stored = options.settings
  let token: string | null = null
  const service = new A2aServerService({
    orchestrator: foundation.orchestrator,
    directories,
    readSettings: async () => stored,
    readToken: async () => token,
    tokenPersisted: async () => token !== null,
    secureStorageAvailable: async () => true,
    taskStoreFor: (exposureId) => new A2aTaskStore(app.db, exposureId),
    listStoredExposureIds: async () => listTaskExposureIds(app.db)
  })
  const stack: Stack = {
    foundation,
    service,
    app,
    workspaceRoot: options.workspaceRoot,
    getSettings: () => stored,
    setSettings: (next) => {
      stored = next
    },
    setToken: (next) => {
      token = next
    }
  }
  stacks.push(stack)
  await service.start()
  return stack
}

async function closeStack(stack: Stack): Promise<void> {
  const index = stacks.indexOf(stack)
  if (index >= 0) stacks.splice(index, 1)
  await stack.service.stop()
  await stack.foundation.orchestrator.close()
  stack.foundation.close()
  stack.app.close()
}

interface RestartSessionState {
  id: string
  pending: null | { id: string; title: string }
  queue: RuntimeEventQueue | null
  closed: boolean
  turnId: string
}

/** Runtime adapter whose approval state survives session close for restart tests. */
class RestartableAdapter implements RuntimeAdapter {
  readonly id = 'opencode'
  private readonly states = new Map<string, RestartSessionState>()
  private turns = 0

  constructor(private readonly options: { resume?: boolean; mode?: 'approval' | 'working' } = {}) {}

  async probe(): Promise<{ available: boolean; version: string }> {
    return { available: true, version: 'restart-test' }
  }

  async capabilities(): Promise<RuntimeCapabilities> {
    return {
      steer: true,
      queue: true,
      approvals: true,
      questions: true,
      resume: this.options.resume !== false,
      modelSelection: false,
      reasoningEffort: false,
      fastMode: false,
      modes: [],
      configOptions: {},
      compact: false,
      fork: false,
      diff: false,
      streaming: 'coarse',
      sandbox: 'host'
    }
  }

  async openSession(request: OpenSessionRequest = {}): Promise<RuntimeSession> {
    const id =
      request.sessionId?.trim() ||
      (typeof request.metadata?.nativeRef === 'string' ? request.metadata.nativeRef : randomUUID())
    let state = this.states.get(id)
    if (!state) {
      state = { id, pending: null, queue: null, closed: false, turnId: 'turn-0' }
      this.states.set(id, state)
    }
    const queue = new RuntimeEventQueue()
    state.queue = queue
    state.closed = false
    return new RestartableSession(this, state, queue)
  }

  startTurn(state: RestartSessionState, queue: RuntimeEventQueue, input: RuntimeInput): Receipt {
    this.turns += 1
    state.turnId = `turn-${this.turns}`
    const base = { sessionId: state.id, turnId: state.turnId, at: Date.now() }
    queue.push({ ...base, type: 'turn.started', input: input.text })
    if (this.options.mode !== 'working') {
      state.pending = { id: 'approve-restart', title: 'Continue after restart?' }
      queue.push({
        ...base,
        type: 'approval.requested',
        approvalId: 'approve-restart',
        title: 'Continue after restart?'
      })
    }
    return {
      commandId: randomUUID(),
      status: 'accepted',
      mode: 'queue',
      attemptId: state.turnId
    }
  }

  respond(state: RestartSessionState, queue: RuntimeEventQueue, response: RuntimeResponse): Receipt {
    const base = { sessionId: state.id, turnId: state.turnId, at: Date.now() }
    const commandId = randomUUID()
    if (!state.pending) {
      return {
        commandId,
        status: 'rejected',
        mode: 'respond',
        attemptId: state.turnId,
        reason: 'No pending request'
      }
    }
    if (response.kind !== 'approval' || response.approvalId !== state.pending.id) {
      return {
        commandId,
        status: 'rejected',
        mode: 'respond',
        attemptId: state.turnId,
        reason: 'Response does not match the pending request'
      }
    }
    state.pending = null
    queue.push({
      ...base,
      type: 'approval.answered',
      approvalId: response.approvalId,
      decision: response.decision
    })
    queue.push({ ...base, type: 'text.delta', delta: 'Resumed after restart' })
    queue.push({ ...base, type: 'turn.ended', outcome: 'completed' })
    return { commandId, status: 'accepted', mode: 'respond', attemptId: state.turnId }
  }

  close(state: RestartSessionState, queue: RuntimeEventQueue): void {
    state.closed = true
    if (state.queue === queue) state.queue = null
    queue.end()
  }
}

class RestartableSession implements RuntimeSession {
  constructor(
    private readonly adapter: RestartableAdapter,
    private readonly state: RestartSessionState,
    private readonly queue: RuntimeEventQueue
  ) {}

  get id(): string {
    return this.state.id
  }

  get nativeRef(): string {
    return this.state.id
  }

  async send(input: RuntimeInput): Promise<Receipt> {
    return this.adapter.startTurn(this.state, this.queue, input)
  }

  async interrupt(): Promise<Receipt> {
    return this.cancel()
  }

  async cancel(): Promise<Receipt> {
    const base = { sessionId: this.state.id, turnId: this.state.turnId, at: Date.now() }
    this.state.pending = null
    this.queue.push({ ...base, type: 'turn.ended', outcome: 'canceled' })
    return {
      commandId: randomUUID(),
      status: 'accepted',
      mode: 'cancel',
      attemptId: this.state.turnId
    }
  }

  async respond(response: RuntimeResponse): Promise<Receipt> {
    return this.adapter.respond(this.state, this.queue, response)
  }

  events(): AsyncIterable<RuntimeEvent> {
    return this.queue.iterate()
  }

  async close(): Promise<void> {
    this.adapter.close(this.state, this.queue)
  }
}

afterEach(async () => {
  for (const stack of stacks.splice(0)) {
    await stack.service.stop()
    await stack.foundation.orchestrator.close()
    stack.foundation.close()
    try {
      stack.app.close()
    } catch {
      // A restart test may have closed its first database explicitly.
    }
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function userMessage(
  text: string,
  options: { contextId?: string; taskId?: string } = {}
): SdkMessage {
  return {
    messageId: randomUUID(),
    contextId: options.contextId ?? '',
    taskId: options.taskId ?? '',
    role: SdkRole.ROLE_USER,
    parts: [
      {
        content: { $case: 'text', value: text },
        metadata: undefined,
        filename: '',
        mediaType: 'text/plain'
      }
    ],
    metadata: undefined,
    extensions: [],
    referenceTaskIds: []
  }
}

function sendRequest(
  text: string,
  options: { contextId?: string; taskId?: string; returnImmediately?: boolean } = {}
): SendMessageRequest {
  return {
    tenant: '',
    message: userMessage(text, options),
    configuration:
      options.returnImmediately === undefined
        ? undefined
        : {
            acceptedOutputModes: [],
            taskPushNotificationConfig: undefined,
            returnImmediately: options.returnImmediately
          },
    metadata: undefined
  }
}

function getRequest(id: string): GetTaskRequest {
  return { tenant: '', id }
}

function cancelRequest(id: string): CancelTaskRequest {
  return { tenant: '', id, metadata: undefined }
}

function subscribeRequest(id: string): SubscribeToTaskRequest {
  return { tenant: '', id }
}

function listRequest(contextId: string): ListTasksRequest {
  return {
    tenant: '',
    contextId,
    status: TaskState.TASK_STATE_UNSPECIFIED,
    pageSize: 50,
    pageToken: '',
    statusTimestampAfter: undefined,
    includeArtifacts: true
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error('Timed out waiting for condition')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

async function waitForSdkTask(
  read: () => Promise<SdkTask>,
  predicate: (task: SdkTask) => boolean,
  timeoutMs = 3_000
): Promise<SdkTask> {
  const started = Date.now()
  while (true) {
    const task = await read().catch(() => null)
    if (task && predicate(task)) return task
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for A2A task condition')
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

function pendingHandle(task: SdkTask): string | undefined {
  const pending = task.metadata?.a2aPending
  return pending && typeof pending === 'object'
    ? (pending as { handle?: string }).handle
    : undefined
}

function textStatus(task: SdkTask): string {
  const message = task.status?.message
  return message?.parts[0]?.content?.$case === 'text' ? message.parts[0].content.value : ''
}

function artifactText(task: SdkTask): string {
  const part = task.artifacts[0]?.parts[0]
  return part?.content?.$case === 'text' ? part.content.value : ''
}

describe('A2A v1.0 server integration', () => {
  it('discovers the card and completes a room-backed task with a text artifact', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'event', event: { type: 'text.delta', delta: 'Research summary ready' } }
          ]
        }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }] }
    )
    const state = await stack.service.getState()
    expect(state.status.running).toBe(true)
    expect(state.status.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const baseUrl = state.status.baseUrl!
    const exposure = state.status.exposures.find((item) => item.id === 'researcher')!
    expect(exposure.available).toBe(true)
    expect(exposure.cardUrl).toBe(`${baseUrl}/a2a/researcher/.well-known/agent-card.json`)
    expect(exposure.jsonRpcUrl).toBe(`${baseUrl}/a2a/researcher`)

    const rootCard = await fetch(`${baseUrl}/.well-known/agent-card.json`)
    expect(rootCard.status).toBe(200)
    const rootCardJson = (await rootCard.json()) as {
      supportedInterfaces: Array<Record<string, string>>
    }
    expect(rootCardJson.supportedInterfaces[0]).toMatchObject({
      url: `${baseUrl}/a2a/researcher`,
      protocolBinding: 'JSONRPC',
      tenant: '',
      protocolVersion: '1.0'
    })

    const factory = new ClientFactory()
    const client = await factory.createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const result = await client.sendMessage(sendRequest('Draft a brief'))
    expect('status' in result).toBe(true)
    const task = result as SdkTask
    expect(task.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(task)).toBe('Research summary ready')
    expect(textStatus(task)).toContain('Research summary ready')
    expect(task.metadata?.a2a).toMatchObject({
      exposureId: 'researcher',
      handle: 'researcher'
    })

    const rooms = stack.foundation.orchestrator.listRooms()
    expect(rooms).toHaveLength(1)
    const room = rooms[0]!
    expect(room.metadata?.a2a).toEqual({
      exposureId: 'researcher',
      contextId: task.contextId,
      fingerprint: expect.any(String)
    })
    expect(room.participants[0]?.handle).toBe('researcher')
    expect(room.participants[0]?.metadata).toMatchObject({ botID: bot.id, title: bot.name })
    const snapshot = stack.foundation.orchestrator.snapshot(room.id)!
    expect(snapshot.tasks).toHaveLength(1)
    expect(snapshot.tasks[0]?.to).toBe('researcher')
    expect(snapshot.tasks[0]?.status.state).toBe('completed')

    const fetched = await client.getTask(getRequest(task.id))
    expect(fetched.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(fetched)).toBe('Research summary ready')

    const listed = await client.listTasks(listRequest(task.contextId))
    expect(listed.tasks.map((item) => item.id)).toContain(task.id)
    expect(listed.tasks[0]?.artifacts[0]?.parts[0]?.content?.$case).toBe('text')
  })

  it('streams coarse working, artifact and completed events', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'event', event: { type: 'text.delta', delta: 'Streamed result' } }
          ]
        }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }] }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const factory = new ClientFactory()
    const client = await factory.createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const states: number[] = []
    let artifactTextValue = ''
    for await (const response of client.sendMessageStream(sendRequest('Stream this'))) {
      const payload = response.payload
      if (payload?.$case === 'task') states.push(payload.value.status?.state ?? -1)
      if (payload?.$case === 'statusUpdate') states.push(payload.value.status?.state ?? -1)
      if (payload?.$case === 'artifactUpdate') {
        const part = payload.value.artifact?.parts[0]
        if (part?.content?.$case === 'text') artifactTextValue = part.content.value
      }
    }
    expect(states).toContain(TaskState.TASK_STATE_SUBMITTED)
    expect(states).toContain(TaskState.TASK_STATE_WORKING)
    expect(states[states.length - 1]).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactTextValue).toBe('Streamed result')
  })

  it('maps teams to ordered participants and reuses the context room across tasks', async () => {
    const stack = await createStack(
      [
        { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'First answer' } }] },
        { steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'Second answer' } }] }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'launch', kind: 'team', targetId: writerTeam.id }] }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const factory = new ClientFactory()
    const client = await factory.createFromUrl(baseUrl, '/a2a/launch/.well-known/agent-card.json')
    const card = await client.getAgentCard()
    expect(card.name).toBe('Launch Team')
    expect(card.description).toBe('Writes launch copy')

    const contextId = 'launch-context-1'
    const first = (await client.sendMessage(sendRequest('First', { contextId }))) as SdkTask
    const second = (await client.sendMessage(sendRequest('Second', { contextId }))) as SdkTask
    expect(first.contextId).toBe(contextId)
    expect(second.contextId).toBe(contextId)
    expect(artifactText(first)).toBe('First answer')
    expect(artifactText(second)).toBe('Second answer')

    const rooms = stack.foundation.orchestrator.listRooms()
    expect(rooms).toHaveLength(1)
    const room = rooms[0]!
    expect(room.name).toBe('Launch Team · launch-c')
    expect(room.participants.map((participant) => participant.handle)).toEqual([
      'researcher',
      'writer'
    ])
    expect(room.participants[1]?.metadata).toEqual({ agent: 'writer' })
  })

  it('bridges an approval input-required round trip and records approved answers', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'approval', approvalId: 'approve-publish', title: 'Publish post?', detail: 'External action' },
            { kind: 'event', event: { type: 'text.delta', delta: 'Post published' } }
          ]
        }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }] }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const factory = new ClientFactory()
    const client = await factory.createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Publish the post'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(textStatus(pending)).toContain('Publish post?')
    expect(textStatus(pending)).toContain('External action')
    expect(pending.metadata?.a2aPending).toEqual({
      kind: 'approval',
      id: 'approve-publish',
      title: 'Publish post?',
      detail: 'External action',
      handle: 'researcher'
    })

    const done = (await client.sendMessage(
      sendRequest('approve', { contextId: pending.contextId, taskId: pending.id })
    )) as SdkTask
    expect(done.id).toBe(pending.id)
    expect(done.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(done)).toBe('Post published')
    expect(done.metadata?.a2aPending).toBeNull()
    const fetchedDone = await client.getTask(getRequest(done.id))
    expect(fetchedDone.metadata?.a2aPending).toBeNull()
    const room = stack.foundation.orchestrator.listRooms()[0]!
    const events = stack.foundation.orchestrator.snapshot(room.id)!.events
    const answered = events.find(
      (event) =>
        event.type === 'runtime' &&
        event.event.type === 'approval.answered'
    )
    expect(answered?.type === 'runtime' && answered.event.type === 'approval.answered'
      ? answered.event.decision
      : null).toBe('approved')
  })

  it('treats non-approval follow-up text as denied and records the denied decision', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'approval', approvalId: 'approve-delete', title: 'Delete files?' },
            { kind: 'event', event: { type: 'text.delta', delta: 'Skipped deletion' } }
          ]
        }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }] }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Delete old drafts'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    const done = (await client.sendMessage(
      sendRequest('deny', { contextId: pending.contextId, taskId: pending.id })
    )) as SdkTask
    expect(done.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    const room = stack.foundation.orchestrator.listRooms()[0]!
    const events = stack.foundation.orchestrator.snapshot(room.id)!.events
    const answered = events.find(
      (event) => event.type === 'runtime' && event.event.type === 'approval.answered'
    )
    expect(answered?.type === 'runtime' && answered.event.type === 'approval.answered'
      ? answered.event.decision
      : null).toBe('denied')
  })

  it('bridges a question input-required round trip with the whole answer text', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'question', questionId: 'q-color', prompt: 'Which colour?', options: ['red', 'blue'] },
            { kind: 'event', event: { type: 'text.delta', delta: 'Blue chosen' } }
          ]
        }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }] }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Pick a colour'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(textStatus(pending)).toContain('Which colour?')
    expect(pending.metadata?.a2aPending).toEqual({
      kind: 'question',
      id: 'q-color',
      prompt: 'Which colour?',
      options: ['red', 'blue'],
      handle: 'researcher'
    })
    const done = (await client.sendMessage(
      sendRequest('blue', { contextId: pending.contextId, taskId: pending.id })
    )) as SdkTask
    expect(done.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(done)).toBe('Blue chosen')
    expect(done.metadata?.a2aPending).toBeNull()
  })

  it('cancels an active input-required task and cancels the room task', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'question', questionId: 'q-slow', prompt: 'Keep going?' }
          ]
        }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }] }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Run long work'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    const canceled = await client.cancelTask(cancelRequest(pending.id))
    expect(canceled.status?.state).toBe(TaskState.TASK_STATE_CANCELED)
    expect(canceled.metadata?.a2aPending).toBeNull()
    const fetchedCanceled = await client.getTask(getRequest(pending.id))
    expect(fetchedCanceled.metadata?.a2aPending).toBeNull()
    const room = stack.foundation.orchestrator.listRooms()[0]!
    const roomTask = stack.foundation.orchestrator.snapshot(room.id)!.tasks[0]!
    expect(roomTask.status.state).toBe('canceled')
    await waitFor(() => {
      const participants = stack.foundation.orchestrator.snapshot(room.id)!.participants
      return participants.every((participant) => !participant.busy)
    })
  })

  it('preserves a suspended input-required task and its room task when the service stops', async () => {
    const stack = await createStack(
      [
        {
          steps: [{ kind: 'question', questionId: 'q-stop', prompt: 'Still there?' }]
        }
      ],
      {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
      }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Wait for input'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await stack.service.stop()
    const persisted = await new A2aTaskStore(stack.app.db, 'researcher').load(pending.id)
    expect(persisted?.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(persisted?.metadata?.a2aPending).toMatchObject({
      kind: 'question',
      id: 'q-stop',
      handle: 'researcher'
    })
    const room = stack.foundation.orchestrator.listRooms()[0]!
    expect(stack.foundation.orchestrator.snapshot(room.id)?.tasks[0]?.status.state).toBe(
      'working'
    )
  })

  it('completes a suspended input-required task when the room prompt is answered out of band', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'approval', approvalId: 'approve-out', title: 'Approve outside A2A?' },
            { kind: 'event', event: { type: 'text.delta', delta: 'Out-of-band complete' } }
          ]
        }
      ],
      {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
      }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Needs room approval'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(pendingHandle(pending)).toBe('researcher')
    const room = stack.foundation.orchestrator.listRooms()[0]!
    const receipt = await stack.foundation.orchestrator.respond(room.id, 'researcher', {
      kind: 'approval',
      approvalId: 'approve-out',
      decision: 'approved'
    })
    expect(receipt?.status).toBe('accepted')
    const done = await waitForSdkTask(
      () => client.getTask(getRequest(pending.id)),
      (task) => task.status?.state === TaskState.TASK_STATE_COMPLETED
    )
    expect(artifactText(done)).toBe('Out-of-band complete')
    expect(done.metadata?.a2aPending).toBeNull()
  })

  it('suspends on a team member approval and routes the follow-up to that member', async () => {
    const stack = await createStack(
      [
        {
          steps: [{ kind: 'approval', approvalId: 'hold-coord', title: 'Coordinator hold' }]
        },
        {
          steps: [{ kind: 'approval', approvalId: 'hold-member', title: 'Member hold' }]
        },
        {
          steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'Team member done' } }]
        }
      ],
      {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'launch', kind: 'team', targetId: writerTeam.id }]
      }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/launch/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Coordinate the team'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(pendingHandle(pending)).toBe('researcher')
    const room = stack.foundation.orchestrator.listRooms()[0]!
    await stack.foundation.orchestrator.delegate(
      { roomId: room.id, from: 'researcher' },
      { to: 'writer', instruction: 'Draft the launch section' }
    )
    await waitFor(() =>
      stack.foundation.orchestrator
        .snapshot(room.id)!
        .events.some(
          (event) =>
            event.type === 'runtime' &&
            event.event.type === 'approval.requested' &&
            event.event.approvalId === 'hold-member'
        )
    )
    const receipt = await stack.foundation.orchestrator.respond(room.id, 'researcher', {
      kind: 'approval',
      approvalId: 'hold-coord',
      decision: 'approved'
    })
    expect(receipt?.status).toBe('accepted')
    const memberPending = await waitForSdkTask(
      () => client.getTask(getRequest(pending.id)),
      (task) =>
        task.status?.state === TaskState.TASK_STATE_INPUT_REQUIRED &&
        pendingHandle(task) === 'writer'
    )
    expect(memberPending.metadata?.a2aPending).toMatchObject({
      kind: 'approval',
      id: 'hold-member',
      handle: 'writer'
    })
    const done = (await client.sendMessage(
      sendRequest('approve', { contextId: pending.contextId, taskId: pending.id })
    )) as SdkTask
    expect(done.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(done)).toBe('Team member done')
    expect(done.metadata?.a2aPending).toBeNull()
    const answered = stack.foundation.orchestrator
      .snapshot(room.id)!
      .events.find(
        (event) =>
          event.type === 'runtime' &&
          event.event.type === 'approval.answered' &&
          event.event.approvalId === 'hold-member'
      )
    expect(
      answered?.type === 'runtime' && answered.event.type === 'approval.answered'
        ? answered.event.decision
        : null
    ).toBe('approved')
  })

  it('does not attribute an earlier team prompt to a queued second task on the same context', async () => {
    const stack = await createStack(
      [
        {
          steps: [{ kind: 'approval', approvalId: 'hold-first', title: 'First hold' }]
        },
        {
          steps: [{ kind: 'approval', approvalId: 'hold-member', title: 'Member hold' }]
        },
        {
          steps: [{ kind: 'event', event: { type: 'text.delta', delta: 'First complete' } }]
        },
        {
          steps: [
            { kind: 'approval', approvalId: 'hold-second', title: 'Second hold' },
            { kind: 'event', event: { type: 'text.delta', delta: 'Second complete' } }
          ]
        }
      ],
      {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'launch', kind: 'team', targetId: writerTeam.id }]
      }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/launch/.well-known/agent-card.json'
    )
    const contextId = 'queued-task-context'
    const first = (await client.sendMessage(
      sendRequest('First task', { contextId })
    )) as SdkTask
    expect(first.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(pendingHandle(first)).toBe('researcher')
    const firstMapping = first.metadata?.a2a as { roomTaskId: string }
    const room = stack.foundation.orchestrator.listRooms()[0]!
    await stack.foundation.orchestrator.delegate(
      { roomId: room.id, from: 'researcher' },
      { to: 'writer', instruction: 'Earlier member work' }
    )
    await waitFor(() =>
      stack.foundation.orchestrator
        .snapshot(room.id)!
        .events.some(
          (event) =>
            event.type === 'runtime' &&
            event.event.type === 'approval.requested' &&
            event.event.approvalId === 'hold-member'
        )
    )

    let secondResolved: SdkTask | null = null
    const secondSend = client
      .sendMessage(sendRequest('Second task', { contextId }))
      .then((task) => {
        secondResolved = task as SdkTask
        return task
      })
    await waitFor(() =>
      stack.foundation.orchestrator
        .snapshot(room.id)!
        .tasks.some(
          (task) =>
            task.id !== firstMapping.roomTaskId && task.status.state === 'submitted'
        )
    )
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(secondResolved).toBeNull()

    const firstReceipt = await stack.foundation.orchestrator.respond(room.id, 'researcher', {
      kind: 'approval',
      approvalId: 'hold-first',
      decision: 'approved'
    })
    expect(firstReceipt?.status).toBe('accepted')
    const memberReceipt = await stack.foundation.orchestrator.respond(room.id, 'writer', {
      kind: 'approval',
      approvalId: 'hold-member',
      decision: 'approved'
    })
    expect(memberReceipt?.status).toBe('accepted')
    const second = (await secondSend) as SdkTask
    expect(second.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(second.metadata?.a2aPending).toMatchObject({
      kind: 'approval',
      id: 'hold-second',
      handle: 'researcher'
    })
    const done = (await client.sendMessage(
      sendRequest('approve', { contextId: second.contextId, taskId: second.id })
    )) as SdkTask
    expect(done.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(done)).toBe('Second complete')
  })

  it('serves SubscribeToTask for an input-required task and streams the follow-up completion', async () => {
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'approval', approvalId: 'a-sub', title: 'Proceed?' },
            { kind: 'event', event: { type: 'text.delta', delta: 'Subscribed completion' } }
          ]
        }
      ],
      { enabled: true, mode: 'loopback', exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }] }
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Start subscribed work'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    const stream = client.resubscribeTask(subscribeRequest(pending.id))
    const first = await stream.next()
    expect(first.done).toBe(false)
    expect(first.value?.payload?.$case).toBe('task')
    const followUp = client.sendMessage(
      sendRequest('yes', { contextId: pending.contextId, taskId: pending.id })
    )
    const seen: number[] = [
      first.value?.payload?.$case === 'task'
        ? (first.value.payload.value.status?.state ?? -1)
        : -1
    ]
    for await (const event of stream) {
      if (event.payload?.$case === 'statusUpdate') {
        seen.push(event.payload.value.status?.state ?? -1)
      }
      if (event.payload?.$case === 'task') {
        seen.push(event.payload.value.status?.state ?? -1)
      }
      if (
        event.payload?.$case === 'statusUpdate' &&
        event.payload.value.status?.state === TaskState.TASK_STATE_COMPLETED
      ) {
        break
      }
    }
    const done = (await followUp) as SdkTask
    expect(done.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(seen).toContain(TaskState.TASK_STATE_COMPLETED)
  })

  it('refuses missing exposure targets in status and routes', async () => {
    const stack = await createStack([], {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'ghost', kind: 'agent', targetId: 'missing-bot' }]
    })
    const state = await stack.service.getState()
    expect(state.status.running).toBe(true)
    expect(state.status.exposures).toEqual([
      {
        id: 'ghost',
        kind: 'agent',
        targetId: 'missing-bot',
        name: 'missing-bot',
        available: false,
        error: 'Agent not found: missing-bot'
      }
    ])
    const baseUrl = state.status.baseUrl!
    const card = await fetch(`${baseUrl}/a2a/ghost/.well-known/agent-card.json`)
    expect(card.status).toBe(404)
    const rpc = await fetch(`${baseUrl}/a2a/ghost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'A2A-Version': '1.0' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'SendMessage',
        params: sendRequest('hi')
      })
    })
    expect(rpc.status).toBe(404)
  })

  it('requires bearer auth on LAN/card/RPC routes and accepts SDK auth headers', async () => {
    const token = 'lan-secret-token-123456'
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'event', event: { type: 'text.delta', delta: 'Authorized result' } }
          ]
        }
      ],
      {
        enabled: true,
        mode: 'lan',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
      },
      { token }
    )
    const state = await stack.service.getState()
    expect(state.status.running).toBe(true)
    expect(state.status.baseUrl).toMatch(/^http:\/\//)
    const baseUrl = state.status.baseUrl!
    const cardUrl = `${baseUrl}/a2a/researcher/.well-known/agent-card.json`
    const rpcUrl = `${baseUrl}/a2a/researcher`

    const unauthCard = await fetch(cardUrl)
    expect(unauthCard.status).toBe(401)
    const unauthRpc = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'A2A-Version': '1.0' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'SendMessage',
        params: sendRequest('hi')
      })
    })
    expect(unauthRpc.status).toBe(401)
    const wrongToken = await fetch(cardUrl, { headers: { Authorization: 'Bearer wrong-token' } })
    expect(wrongToken.status).toBe(401)

    const authHeaders = { Authorization: `Bearer ${token}` }
    const authFetch: typeof fetch = (input, init) =>
      fetch(input, {
        ...init,
        headers: { ...(init?.headers as Record<string, string> | undefined), ...authHeaders }
      })
    const factory = new ClientFactory(
      ClientFactoryOptions.createFrom(ClientFactoryOptions.default, {
        transports: [new JsonRpcTransportFactory({ fetchImpl: authFetch })],
        cardResolver: new DefaultAgentCardResolver({ fetchImpl: authFetch })
      })
    )
    const client = await factory.createFromUrl(baseUrl, '/a2a/researcher/.well-known/agent-card.json')
    const result = (await client.sendMessage(sendRequest('Auth please'), {
      serviceParameters: { Authorization: `Bearer ${token}` }
    })) as SdkTask
    expect(result.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(result)).toBe('Authorized result')
  })

  it('rejects LAN mode without a sufficient token and loopback token mode still enforces auth', async () => {
    const short = await createStack(
      [],
      { enabled: true, mode: 'lan', exposures: [] },
      { token: 'short' }
    )
    const state = await short.service.getState()
    expect(state.status.running).toBe(false)
    expect(state.status.error).toContain('LAN mode requires a bearer token')

    const loopback = await createStack(
      [],
      {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
      },
      { token: 'loopback-token-123456' }
    )
    const loopbackState = await loopback.service.getState()
    expect(loopbackState.status.running).toBe(true)
    const card = await fetch(
      `${loopbackState.status.baseUrl}/a2a/researcher/.well-known/agent-card.json`
    )
    expect(card.status).toBe(401)
  })

  it('applies settings live, restarts on port, and stops cleanly', async () => {
    const stack = await createStack([], {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    })
    const first = await stack.service.getState()
    expect(first.status.running).toBe(true)
    const firstPort = first.status.port

    stack.setToken('loop-token')
    await stack.service.apply({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'launch', kind: 'team', targetId: writerTeam.id }]
    })
    const second = await stack.service.getState()
    expect(second.status.running).toBe(true)
    expect(second.settings.exposures[0]?.id).toBe('launch')
    expect(second.status.exposures[0]?.available).toBe(true)
    expect(second.status.exposures[0]?.jsonRpcUrl).toContain('/a2a/launch')
    const oldUrl = `http://127.0.0.1:${firstPort}/a2a/researcher/.well-known/agent-card.json`
    const oldStatus = await fetch(oldUrl)
      .then((response) => response.status)
      .catch(() => 0)
    expect(oldStatus).not.toBe(200)
    const newCard = await fetch(second.status.baseUrl + '/a2a/launch/.well-known/agent-card.json')
    expect(newCard.status).toBe(401)

    await stack.service.stop()
    const stopped = await stack.service.getState()
    expect(stopped.status.running).toBe(false)
    expect(stopped.status.baseUrl).toBeUndefined()
    const stoppedStatus = await fetch(second.status.baseUrl + '/a2a/launch/.well-known/agent-card.json')
      .then((response) => response.status)
      .catch(() => 0)
    expect(stoppedStatus).not.toBe(200)
  })

  it('resumes a preserved input-required task after restart and completes its follow-up', async () => {
    const root = mkdtempSync(join(tmpdir(), 'a2a-restart-'))
    dirs.push(root)
    const databaseFile = join(root, 'app.db')
    const workspaceRoot = join(root, 'workspaces')
    mkdirSync(workspaceRoot, { recursive: true })
    const adapter = new RestartableAdapter()
    const settings: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    }
    const first = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const firstUrl = (await first.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      firstUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Start durable work'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    expect(pendingHandle(pending)).toBe('researcher')
    await closeStack(first)

    const second = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const secondUrl = (await second.service.getStatus()).baseUrl!
    const resumedClient = await new ClientFactory().createFromUrl(
      secondUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const loaded = await resumedClient.getTask(getRequest(pending.id))
    expect(loaded.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    const done = (await resumedClient.sendMessage(
      sendRequest('approve', { contextId: pending.contextId, taskId: pending.id })
    )) as SdkTask
    expect(done.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    expect(artifactText(done)).toContain('Resumed after restart')
    const fetched = await resumedClient.getTask(getRequest(pending.id))
    expect(fetched.status?.state).toBe(TaskState.TASK_STATE_COMPLETED)
    const room = second.foundation.orchestrator.listRooms()[0]!
    expect(second.foundation.orchestrator.snapshot(room.id)?.tasks[0]?.status.state).toBe(
      'completed'
    )
  })

  it('mirrors an out-of-band room answer through a watcher rehydrated after restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'a2a-restart-oob-'))
    dirs.push(root)
    const databaseFile = join(root, 'app.db')
    const workspaceRoot = join(root, 'workspaces')
    mkdirSync(workspaceRoot, { recursive: true })
    const adapter = new RestartableAdapter()
    const settings: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    }
    const first = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const firstUrl = (await first.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      firstUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Wait after restart'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await closeStack(first)

    const second = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const secondUrl = (await second.service.getStatus()).baseUrl!
    const resumedClient = await new ClientFactory().createFromUrl(
      secondUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const room = second.foundation.orchestrator.listRooms()[0]!
    const receipt = await second.foundation.orchestrator.respond(room.id, 'researcher', {
      kind: 'approval',
      approvalId: 'approve-restart',
      decision: 'approved'
    })
    expect(receipt?.status).toBe('accepted')
    const done = await waitForSdkTask(
      () => resumedClient.getTask(getRequest(pending.id)),
      (task) => task.status?.state === TaskState.TASK_STATE_COMPLETED
    )
    expect(artifactText(done)).toContain('Resumed after restart')
  })

  it('cancels a rehydrated input-required task after restart and stops its watcher', async () => {
    const root = mkdtempSync(join(tmpdir(), 'a2a-restart-cancel-'))
    dirs.push(root)
    const databaseFile = join(root, 'app.db')
    const workspaceRoot = join(root, 'workspaces')
    mkdirSync(workspaceRoot, { recursive: true })
    const adapter = new RestartableAdapter()
    const settings: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    }
    const first = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const firstUrl = (await first.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      firstUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Cancel after restart'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await closeStack(first)

    const second = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const room = second.foundation.orchestrator.listRooms()[0]!
    const snapshotSpy = vi.spyOn(second.foundation.orchestrator, 'snapshot')
    await waitFor(() => snapshotSpy.mock.calls.length > 0)
    const secondUrl = (await second.service.getStatus()).baseUrl!
    const resumedClient = await new ClientFactory().createFromUrl(
      secondUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const canceled = await resumedClient.cancelTask(cancelRequest(pending.id))
    expect(canceled.status?.state).toBe(TaskState.TASK_STATE_CANCELED)
    expect(second.foundation.orchestrator.snapshot(room.id)?.tasks[0]?.status.state).toBe(
      'canceled'
    )
    const callsAfterCancel = snapshotSpy.mock.calls.length
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(snapshotSpy.mock.calls.length).toBe(callsAfterCancel)
    const fetched = await resumedClient.getTask(getRequest(pending.id))
    expect(fetched.status?.state).toBe(TaskState.TASK_STATE_CANCELED)
  })

  it('fails preserved tasks whose exposure was removed while the app was closed', async () => {
    const root = mkdtempSync(join(tmpdir(), 'a2a-removed-closed-'))
    dirs.push(root)
    const databaseFile = join(root, 'app.db')
    const workspaceRoot = join(root, 'workspaces')
    mkdirSync(workspaceRoot, { recursive: true })
    const adapter = new RestartableAdapter()
    const first = await createPersistentStack({
      databaseFile,
      workspaceRoot,
      adapter,
      settings: {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
      }
    })
    const firstUrl = (await first.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      firstUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Wait while closed'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await closeStack(first)

    const second = await createPersistentStack({
      databaseFile,
      workspaceRoot,
      adapter,
      settings: { enabled: true, mode: 'loopback', exposures: [] }
    })
    const stored = await new A2aTaskStore(second.app.db, 'researcher').load(pending.id)
    expect(stored?.status?.state).toBe(TaskState.TASK_STATE_FAILED)
    expect(textStatus(stored!)).toContain('was removed')
  })

  it('preserves suspended tasks when a later exposure fails to start', async () => {
    const root = mkdtempSync(join(tmpdir(), 'a2a-startup-failure-'))
    dirs.push(root)
    const databaseFile = join(root, 'app.db')
    const workspaceRoot = join(root, 'workspaces')
    mkdirSync(workspaceRoot, { recursive: true })
    const adapter = new RestartableAdapter()
    const first = await createPersistentStack({
      databaseFile,
      workspaceRoot,
      adapter,
      settings: {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
      }
    })
    const firstUrl = (await first.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      firstUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Survive startup error'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await closeStack(first)

    const seed = openAppDatabase(databaseFile)
    seed.db
      .prepare(
        `INSERT INTO a2a_tasks
           (exposure_id, task_id, context_id, state, task_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run('broken', 'corrupt-task', 'ctx', 6, '{not-json', 1, 1)
    seed.close()

    const second = await createPersistentStack({
      databaseFile,
      workspaceRoot,
      adapter,
      settings: {
        enabled: true,
        mode: 'loopback',
        exposures: [
          { id: 'researcher', kind: 'agent', targetId: bot.id },
          { id: 'broken', kind: 'agent', targetId: bot.id }
        ]
      }
    })
    const status = await second.service.getStatus()
    expect(status.running).toBe(false)
    expect(status.error).toBeTruthy()
    const stored = await new A2aTaskStore(second.app.db, 'researcher').load(pending.id)
    expect(stored?.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
  })

  it('persists a follow-up as failed when the runtime cannot resume after restart', async () => {
    const root = mkdtempSync(join(tmpdir(), 'a2a-no-resume-'))
    dirs.push(root)
    const databaseFile = join(root, 'app.db')
    const workspaceRoot = join(root, 'workspaces')
    mkdirSync(workspaceRoot, { recursive: true })
    const adapter = new RestartableAdapter({ resume: false })
    const settings: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    }
    const first = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const firstUrl = (await first.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      firstUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Start work'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await closeStack(first)

    const second = await createPersistentStack({ databaseFile, workspaceRoot, adapter, settings })
    const secondUrl = (await second.service.getStatus()).baseUrl!
    const resumedClient = await new ClientFactory().createFromUrl(
      secondUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const failed = (await resumedClient.sendMessage(
      sendRequest('approve', { contextId: pending.contextId, taskId: pending.id })
    )) as SdkTask
    expect(failed.status?.state).toBe(TaskState.TASK_STATE_FAILED)
    expect(textStatus(failed)).toContain('Runtime cannot resume')
    const fetched = await resumedClient.getTask(getRequest(pending.id))
    expect(fetched.status?.state).toBe(TaskState.TASK_STATE_FAILED)
    expect(textStatus(fetched)).toContain('Runtime cannot resume')
  })

  it('mirrors an out-of-band answer through a rehydrated watcher after re-applying settings', async () => {
    const settings: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    }
    const stack = await createStack(
      [
        {
          steps: [
            { kind: 'approval', approvalId: 'approve-rehydrate', title: 'Approve after apply?' },
            { kind: 'event', event: { type: 'text.delta', delta: 'Completed after rehydrate' } }
          ]
        }
      ],
      settings
    )
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const pending = (await client.sendMessage(sendRequest('Needs approval'))) as SdkTask
    expect(pending.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await stack.service.apply(settings)
    const nextUrl = (await stack.service.getStatus()).baseUrl!
    const nextClient = await new ClientFactory().createFromUrl(
      nextUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const room = stack.foundation.orchestrator.listRooms()[0]!
    const receipt = await stack.foundation.orchestrator.respond(room.id, 'researcher', {
      kind: 'approval',
      approvalId: 'approve-rehydrate',
      decision: 'approved'
    })
    expect(receipt?.status).toBe('accepted')
    const done = await waitForSdkTask(
      () => nextClient.getTask(getRequest(pending.id)),
      (task) => task.status?.state === TaskState.TASK_STATE_COMPLETED
    )
    expect(artifactText(done)).toBe('Completed after rehydrate')
  })

  it('fails preserved tasks when their exposure is removed or retargeted on apply', async () => {
    const settings: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
    }
    const removed = await createStack(
      [{ steps: [{ kind: 'approval', approvalId: 'approve-removed', title: 'Hold' }] }],
      settings
    )
    const removedUrl = (await removed.service.getStatus()).baseUrl!
    const removedClient = await new ClientFactory().createFromUrl(
      removedUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const removedTask = (await removedClient.sendMessage(
      sendRequest('Hold for removal')
    )) as SdkTask
    expect(removedTask.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await removed.service.apply({ enabled: true, mode: 'loopback', exposures: [] })
    const removedStored = await new A2aTaskStore(removed.app.db, 'researcher').load(
      removedTask.id
    )
    expect(removedStored?.status?.state).toBe(TaskState.TASK_STATE_FAILED)
    expect(JSON.stringify(removedStored)).toContain('was removed')

    const retargeted = await createStack(
      [{ steps: [{ kind: 'approval', approvalId: 'approve-retarget', title: 'Hold' }] }],
      settings
    )
    const retargetedUrl = (await retargeted.service.getStatus()).baseUrl!
    const retargetedClient = await new ClientFactory().createFromUrl(
      retargetedUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const retargetedTask = (await retargetedClient.sendMessage(
      sendRequest('Hold for retarget')
    )) as SdkTask
    expect(retargetedTask.status?.state).toBe(TaskState.TASK_STATE_INPUT_REQUIRED)
    await retargeted.service.apply({
      enabled: true,
      mode: 'loopback',
      exposures: [{ id: 'researcher', kind: 'team', targetId: writerTeam.id }]
    })
    const retargetedStored = await new A2aTaskStore(retargeted.app.db, 'researcher').load(
      retargetedTask.id
    )
    expect(retargetedStored?.status?.state).toBe(TaskState.TASK_STATE_FAILED)
    expect(JSON.stringify(retargetedStored)).toContain('target changed')
  })

  it('persists a working task as canceled when the service stops', async () => {
    const root = mkdtempSync(join(tmpdir(), 'a2a-working-stop-'))
    dirs.push(root)
    const adapter = new RestartableAdapter({ mode: 'working' })
    const stack = await createPersistentStack({
      databaseFile: join(root, 'app.db'),
      workspaceRoot: join(root, 'workspaces'),
      adapter,
      settings: {
        enabled: true,
        mode: 'loopback',
        exposures: [{ id: 'researcher', kind: 'agent', targetId: bot.id }]
      }
    })
    const baseUrl = (await stack.service.getStatus()).baseUrl!
    const client = await new ClientFactory().createFromUrl(
      baseUrl,
      '/a2a/researcher/.well-known/agent-card.json'
    )
    const started = (await client.sendMessage(
      sendRequest('Work forever', { returnImmediately: true })
    )) as SdkTask
    expect(started.status?.state).not.toBe(TaskState.TASK_STATE_CANCELED)
    await waitFor(() => {
      const room = stack.foundation.orchestrator.listRooms()[0]
      return room ? stack.foundation.orchestrator.snapshot(room.id)?.tasks[0]?.status.state === 'working' : false
    })
    await stack.service.stop()
    const persisted = await new A2aTaskStore(stack.app.db, 'researcher').load(started.id)
    expect(persisted?.status?.state).toBe(TaskState.TASK_STATE_CANCELED)
    const room = stack.foundation.orchestrator.listRooms()[0]!
    expect(stack.foundation.orchestrator.snapshot(room.id)?.tasks[0]?.status.state).toBe(
      'canceled'
    )
  })
})
