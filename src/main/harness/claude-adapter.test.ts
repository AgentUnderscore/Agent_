import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ClaudeRuntimeAdapter,
  type ClaudeRuntimeAdapterOptions
} from './claude-adapter'
import type { ClaudeLaunchSpec } from './claude-locate'
import type { ClaudeSdk } from './claude-sdk'

const ORIGINAL_RANDOM_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const AUTH_JSON = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  subscriptionType: 'pro'
})

const AUTH_ACTION =
  'Claude Code is not signed in. Run "claude auth login" or set ANTHROPIC_API_KEY.'

const SPEC: ClaudeLaunchSpec = {
  path: '/usr/bin/claude',
  source: 'discovered',
  args: [],
  shell: false
}

class FakeChild extends EventEmitter {
  readonly stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  readonly stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  pid = 4242
  kill = vi.fn()
}

interface SpawnOutcome {
  stdout?: string
  stderr?: string
  code?: number | null
  error?: Error
}

interface SpawnCall {
  command: string
  args: string[]
  options: unknown
}

function scriptedSpawn(outcomes: SpawnOutcome[]): {
  spawn: NonNullable<ClaudeRuntimeAdapterOptions['spawn']>
  calls: SpawnCall[]
} {
  const calls: SpawnCall[] = []
  let index = 0
  const spawn = ((command: string, args: string[], options: unknown) => {
    calls.push({ command, args, options })
    const outcome = outcomes[index++] ?? { code: 0 }
    const child = new FakeChild()
    Promise.resolve().then(() => {
      if (outcome.stdout) child.stdout.emit('data', outcome.stdout)
      if (outcome.stderr) child.stderr.emit('data', outcome.stderr)
      if (outcome.error) child.emit('error', outcome.error)
      else child.emit('close', outcome.code ?? 0)
    })
    return child as unknown as ChildProcess
  }) as unknown as NonNullable<ClaudeRuntimeAdapterOptions['spawn']>
  return { spawn, calls }
}

interface QueryParamsLike {
  prompt: unknown
  options: Record<string, unknown>
}

class FakeClaudeQuery {
  readonly close = vi.fn((): void => {
    this.end()
  })
  readonly initializationResult: ReturnType<typeof vi.fn>
  private ended = false
  private readonly waiters: Array<(result: IteratorResult<unknown>) => void> = []

  constructor(
    readonly params: QueryParamsLike,
    init: unknown,
    initError?: Error
  ) {
    this.initializationResult = vi.fn(async () => {
      if (initError) throw initError
      return init
    })
  }

  end(): void {
    if (this.ended) return
    this.ended = true
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined, done: true })
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<unknown> {
    return {
      next: () => {
        if (this.ended) return Promise.resolve({ value: undefined, done: true })
        return new Promise<IteratorResult<unknown>>((resolve) => {
          this.waiters.push(resolve)
        })
      }
    }
  }
}

interface AdapterSdk {
  sdk: ClaudeSdk
  queries: FakeClaudeQuery[]
  queryCalls: QueryParamsLike[]
}

function createAdapterSdk(
  options: { models?: unknown[]; initError?: Error } = {}
): AdapterSdk {
  const queries: FakeClaudeQuery[] = []
  const queryCalls: QueryParamsLike[] = []
  const query = vi.fn((params: unknown) => {
    const paramsLike = params as QueryParamsLike
    const instance = new FakeClaudeQuery(
      paramsLike,
      { models: options.models ?? [] },
      options.initError
    )
    queries.push(instance)
    queryCalls.push(paramsLike)
    return instance
  })
  const sdk = {
    query,
    tool: vi.fn((name: unknown) => ({ name })),
    createSdkMcpServer: vi.fn((serverOptions: unknown) => serverOptions)
  } as unknown as ClaudeSdk
  return { sdk, queries, queryCalls }
}

function uuidFor(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
}

const openSessions: Array<{ close(): Promise<void> }> = []

afterEach(async () => {
  for (const session of openSessions.splice(0)) await session.close().catch(() => undefined)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ClaudeRuntimeAdapter capabilities and probe', () => {
  it('exposes the claude id and advertises capture, control and fork capabilities', async () => {
    const adapter = new ClaudeRuntimeAdapter()
    expect(adapter.id).toBe('claude')

    expect(await adapter.capabilities()).toMatchObject({
      steer: true,
      queue: true,
      approvals: true,
      questions: true,
      resume: true,
      modelSelection: true,
      reasoningEffort: true,
      fastMode: true,
      modes: ['default', 'acceptEdits', 'plan'],
      configOptions: { reasoningEffort: true, fastMode: true, modes: true },
      compact: false,
      fork: true,
      diff: false,
      streaming: 'token',
      sandbox: 'host'
    })

    const first = await adapter.capabilities()
    first.modes.push('mutated')
    expect((await adapter.capabilities()).modes).toEqual([
      'default',
      'acceptEdits',
      'plan'
    ])
  })

  it('supports a custom adapter id', () => {
    expect(new ClaudeRuntimeAdapter({ id: 'claude-custom' }).id).toBe('claude-custom')
  })

  it('probes the CLI version and authentication state', async () => {
    const { spawn, calls } = scriptedSpawn([
      { stdout: '2.1.327 (Claude Code)\n', code: 0 },
      { stdout: AUTH_JSON, code: 0 }
    ])
    const adapter = new ClaudeRuntimeAdapter({ spawn, locate: async () => SPEC })

    await expect(adapter.probe()).resolves.toEqual({
      available: true,
      version: '2.1.327'
    })
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({ command: SPEC.path, args: ['--version'] })
    expect(calls[1]).toMatchObject({ command: SPEC.path, args: ['auth', 'status'] })
  })

  it('reports a missing CLI without spawning', async () => {
    const { spawn, calls } = scriptedSpawn([])
    const adapter = new ClaudeRuntimeAdapter({ spawn, locate: () => null })

    await expect(adapter.probe()).resolves.toEqual({
      available: false,
      reason: 'Claude Code CLI is not installed or not on PATH'
    })
    expect(calls).toHaveLength(0)
  })

  it('reports an unauthenticated CLI with the login instruction', async () => {
    const { spawn } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stdout: JSON.stringify({ loggedIn: false, authMethod: 'none' }), code: 0 }
    ])
    const adapter = new ClaudeRuntimeAdapter({ spawn, locate: () => SPEC })

    await expect(adapter.probe()).resolves.toEqual({
      available: false,
      reason: AUTH_ACTION
    })
  })

  it('reports an auth command failure reason and a version probe error', async () => {
    const authFail = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stderr: 'token expired\n', code: 1 }
    ])
    const unauthenticated = new ClaudeRuntimeAdapter({
      spawn: authFail.spawn,
      locate: () => SPEC
    })
    await expect(unauthenticated.probe()).resolves.toEqual({
      available: false,
      reason: 'token expired'
    })

    const versionFail = scriptedSpawn([{ stderr: 'permission denied\n', code: 1 }])
    const errored = new ClaudeRuntimeAdapter({
      spawn: versionFail.spawn,
      locate: () => SPEC
    })
    await expect(errored.probe()).resolves.toEqual({
      available: false,
      reason: 'permission denied'
    })
  })

  it('reports a locate failure as an unavailable probe', async () => {
    const adapter = new ClaudeRuntimeAdapter({
      locate: async () => {
        throw new Error('locate failed')
      }
    })
    await expect(adapter.probe()).resolves.toEqual({
      available: false,
      reason: 'locate failed'
    })
  })
})

describe('ClaudeRuntimeAdapter openSession', () => {
  it('rejects a session without a workspace before locating or spawning', async () => {
    const locate = vi.fn(() => SPEC)
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({ locate, sdk })

    await expect(adapter.openSession({})).rejects.toThrow(
      'Claude session requires a workspace directory'
    )
    await expect(adapter.openSession({ workspace: { path: '   ' } })).rejects.toThrow(
      'Claude session requires a workspace directory'
    )
    expect(locate).not.toHaveBeenCalled()
    expect(queryCalls).toHaveLength(0)
  })

  it('rejects a session when the Claude CLI is missing', async () => {
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({ locate: () => null, sdk })

    await expect(
      adapter.openSession({ workspace: { path: '/work/room' } })
    ).rejects.toThrow('Claude Code CLI is not installed or not on PATH')
    expect(queryCalls).toHaveLength(0)
  })

  it('opens a fresh session with a UUID id and default query options', async () => {
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      sdk,
      disposeTimeoutMs: 20
    })

    const session = await adapter.openSession({ workspace: { path: '/work/room' } })
    openSessions.push(session)

    expect(session.id).toMatch(ORIGINAL_RANDOM_UUID_RE)
    expect(session.nativeRef).toBe(session.id)
    expect(queryCalls).toHaveLength(1)
    expect(queryCalls[0]?.options).toMatchObject({
      pathToClaudeCodeExecutable: SPEC.path,
      cwd: '/work/room',
      settingSources: [],
      permissionMode: 'default',
      sessionId: session.id
    })
    expect(queryCalls[0]?.options).not.toHaveProperty('resume')
    expect(queryCalls[0]?.options).not.toHaveProperty('forkSession')
  })

  it('maps model, effort, fast mode and permission mode from metadata', async () => {
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      sdk,
      disposeTimeoutMs: 20
    })
    const sessionId = uuidFor(500)

    const session = await adapter.openSession({
      sessionId,
      workspace: { path: '/work/room' },
      metadata: {
        model: 'claude-sonnet-4',
        reasoningEffort: 'low',
        fastMode: true,
        mode: 'acceptEdits'
      }
    })
    openSessions.push(session)

    expect(session.id).toBe(sessionId)
    expect(session.nativeRef).toBe(sessionId)
    expect(queryCalls[0]?.options).toMatchObject({
      cwd: '/work/room',
      sessionId,
      model: 'claude-sonnet-4',
      effort: 'low',
      settings: { fastMode: true },
      permissionMode: 'acceptEdits'
    })
    expect(queryCalls[0]?.options).not.toHaveProperty('resume')
  })

  it('lets explicit request fields override metadata and honors explicit fastMode false', async () => {
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      sdk,
      disposeTimeoutMs: 20
    })

    const session = await adapter.openSession({
      sessionId: uuidFor(501),
      workspace: { path: '/work/room' },
      model: 'request-model',
      reasoningEffort: 'high',
      fastMode: false,
      mode: 'plan',
      metadata: {
        model: 'meta-model',
        reasoningEffort: 'low',
        fastMode: true,
        mode: 'acceptEdits'
      }
    })
    openSessions.push(session)

    expect(queryCalls[0]?.options).toMatchObject({
      model: 'request-model',
      effort: 'high',
      permissionMode: 'plan'
    })
    expect(queryCalls[0]?.options).not.toHaveProperty('settings')

    const second = await adapter.openSession({
      sessionId: uuidFor(502),
      workspace: { path: '/work/room' },
      metadata: { fastMode: false }
    })
    openSessions.push(second)
    expect(queryCalls[1]?.options).not.toHaveProperty('settings')
  })

  it.each(['nativeRef', 'claudeSessionId', 'sessionRef'])(
    'resumes the native session from metadata.%s',
    async (key) => {
      const { sdk, queryCalls } = createAdapterSdk()
      const adapter = new ClaudeRuntimeAdapter({
        locate: () => SPEC,
        sdk,
        disposeTimeoutMs: 20
      })

      const session = await adapter.openSession({
        sessionId: uuidFor(503),
        workspace: { path: '/work/room' },
        metadata: { [key]: 'persisted-ref' }
      })
      openSessions.push(session)

      expect(queryCalls[0]?.options).toMatchObject({ resume: 'persisted-ref' })
      expect(queryCalls[0]?.options).not.toHaveProperty('sessionId')
      expect(queryCalls[0]?.options).not.toHaveProperty('forkSession')
      expect(session.nativeRef).toBe('persisted-ref')
    }
  )

  it('falls back to a fresh session when resuming a missing native session fails', async () => {
    const { sdk, queries, queryCalls } = createAdapterSdk()
    const queryMock = sdk.query as unknown as ReturnType<typeof vi.fn>
    const original = queryMock.getMockImplementation() as (params: unknown) => unknown
    let call = 0
    queryMock.mockImplementation((params: unknown) => {
      const instance = original(params) as FakeClaudeQuery
      call += 1
      if (call === 1) {
        instance.initializationResult.mockRejectedValueOnce(new Error('No conversation found'))
      }
      return instance
    })
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      sdk,
      disposeTimeoutMs: 20
    })

    const session = await adapter.openSession({
      sessionId: uuidFor(505),
      workspace: { path: '/work/room' },
      metadata: { nativeRef: 'missing-ref' }
    })
    openSessions.push(session)

    expect(queryCalls).toHaveLength(2)
    expect(queryCalls[0]?.options).toMatchObject({ resume: 'missing-ref' })
    expect(queryCalls[1]?.options).not.toHaveProperty('resume')
    expect(queryCalls[1]?.options).toMatchObject({ sessionId: uuidFor(505) })
    expect(session.nativeRef).toBe(uuidFor(505))
    expect(queries[0]?.close).toHaveBeenCalledTimes(1)
  })

  it('ignores an unsafe native ref from metadata', async () => {
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      sdk,
      disposeTimeoutMs: 20
    })

    const session = await adapter.openSession({
      sessionId: uuidFor(506),
      workspace: { path: '/work/room' },
      metadata: { nativeRef: 'ref & calc' }
    })
    openSessions.push(session)

    expect(queryCalls[0]?.options).not.toHaveProperty('resume')
    expect(queryCalls[0]?.options).toMatchObject({ sessionId: uuidFor(506) })
  })

  it('forks a persisted session when metadata requests a fork', async () => {
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      sdk,
      disposeTimeoutMs: 20
    })
    const sessionId = uuidFor(504)

    const session = await adapter.openSession({
      sessionId,
      workspace: { path: '/work/room' },
      metadata: { nativeRef: 'persisted-ref', fork: true }
    })
    openSessions.push(session)

    expect(session.id).toBe(sessionId)
    expect(session.nativeRef).toBe(sessionId)
    expect(queryCalls[0]?.options).toMatchObject({
      resume: 'persisted-ref',
      forkSession: true,
      sessionId
    })
  })

  it('ignores fork metadata when there is no native session to fork', async () => {
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      sdk,
      disposeTimeoutMs: 20
    })
    const sessionId = uuidFor(505)

    const session = await adapter.openSession({
      sessionId,
      workspace: { path: '/work/room' },
      metadata: { fork: true }
    })
    openSessions.push(session)

    expect(queryCalls[0]?.options).not.toHaveProperty('resume')
    expect(queryCalls[0]?.options).not.toHaveProperty('forkSession')
    expect(queryCalls[0]?.options).toMatchObject({ sessionId })
  })
})

describe('ClaudeRuntimeAdapter listModels', () => {
  it('maps ModelInfo fields, dedupes models and caches within modelCacheMs', async () => {
    vi.useFakeTimers()
    let now = 1_000
    const { spawn, calls } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stdout: AUTH_JSON, code: 0 },
      { stdout: '2.1.327\n', code: 0 },
      { stdout: AUTH_JSON, code: 0 }
    ])
    const rawModels = [
      {
        value: 'default',
        displayName: 'Default (recommended)',
        description: 'Balanced default model',
        supportedEffortLevels: ['low', 'high'],
        supportsFastMode: true
      },
      {
        value: 'claude-sonnet-4',
        displayName: 'Sonnet 4',
        supportedEffortLevels: ['', 3, 'medium'],
        supportsFastMode: false
      },
      { value: 'claude-haiku-4' },
      { displayName: 'No value' },
      { value: 'default', displayName: 'Duplicate default' }
    ]
    const { sdk, queryCalls, queries } = createAdapterSdk({ models: rawModels })
    const adapter = new ClaudeRuntimeAdapter({
      locate: () => SPEC,
      spawn,
      sdk,
      now: () => now,
      modelCacheMs: 1_000
    })
    const expected = [
      {
        id: 'default',
        name: 'Default (recommended)',
        description: 'Balanced default model',
        isDefault: true,
        reasoningEfforts: ['low', 'high'],
        supportsFastMode: true
      },
      {
        id: 'claude-sonnet-4',
        name: 'Sonnet 4',
        reasoningEfforts: ['medium']
      },
      { id: 'claude-haiku-4', name: 'claude-haiku-4' }
    ]

    const first = await adapter.listModels()
    expect(first).toEqual(expected)
    expect(calls).toHaveLength(2)
    expect(queryCalls).toHaveLength(1)
    expect(queryCalls[0]?.options).toMatchObject({
      pathToClaudeCodeExecutable: SPEC.path,
      settingSources: [],
      permissionMode: 'default'
    })
    expect(queries[0]?.initializationResult).toHaveBeenCalledTimes(1)
    expect(queries[0]?.close).toHaveBeenCalledTimes(1)

    first.push({ id: 'injected', name: 'injected' })
    first[0]!.name = 'mutated'
    const second = await adapter.listModels()
    expect(second).toEqual(expected)
    expect(calls).toHaveLength(2)
    expect(queryCalls).toHaveLength(1)

    now += 1_000
    const third = await adapter.listModels()
    expect(third).toEqual(expected)
    expect(calls).toHaveLength(4)
    expect(queryCalls).toHaveLength(2)
  })

  it('returns an empty catalog when the CLI is missing', async () => {
    vi.useFakeTimers()
    const { spawn, calls } = scriptedSpawn([])
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({ locate: () => null, spawn, sdk })

    await expect(adapter.listModels()).resolves.toEqual([])
    expect(calls).toHaveLength(0)
    expect(queryCalls).toHaveLength(0)
  })

  it('returns an empty catalog without querying when the CLI is unauthenticated', async () => {
    vi.useFakeTimers()
    const { spawn, calls } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stdout: JSON.stringify({ loggedIn: false }), code: 0 }
    ])
    const { sdk, queryCalls } = createAdapterSdk()
    const adapter = new ClaudeRuntimeAdapter({ locate: () => SPEC, spawn, sdk })

    await expect(adapter.listModels()).resolves.toEqual([])
    expect(calls).toHaveLength(2)
    expect(queryCalls).toHaveLength(0)
  })

  it('returns an empty catalog when model initialization fails and still closes the query', async () => {
    vi.useFakeTimers()
    const { spawn } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stdout: AUTH_JSON, code: 0 }
    ])
    const { sdk, queryCalls, queries } = createAdapterSdk({
      initError: new Error('boot failed')
    })
    const adapter = new ClaudeRuntimeAdapter({ locate: () => SPEC, spawn, sdk })

    await expect(adapter.listModels()).resolves.toEqual([])
    expect(queryCalls).toHaveLength(1)
    expect(queries[0]?.close).toHaveBeenCalledTimes(1)
  })
})
