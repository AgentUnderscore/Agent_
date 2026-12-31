import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import type { CodexAppServerOptions } from './codex-app-server'
import { CodexRuntimeAdapter } from './codex-adapter'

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
        const result = handler(params)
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
    }
  }
}

function fakeLocate(): { command: string; args: string[]; shell: boolean } {
  return { command: 'codex', args: [], shell: false }
}

interface ProbeOutcome {
  stdout?: string
  stderr?: string
  code?: number | null
  error?: Error
}

function probeSpawn(outcome: ProbeOutcome): {
  spawn: NonNullable<CodexAppServerOptions['spawn']>
  spawnCalls: unknown[][]
} {
  const spawnCalls: unknown[][] = []
  const spawn = ((...args: unknown[]) => {
    spawnCalls.push(args)
    const child = new FakeCodexChild()
    queueMicrotask(() => {
      if (outcome.stdout) child.stdout.emit('data', outcome.stdout)
      if (outcome.stderr) child.stderr.emit('data', outcome.stderr)
      if (outcome.error) child.emit('error', outcome.error)
      else child.close(outcome.code ?? 0)
    })
    return child as unknown as ChildProcess
  }) as unknown as NonNullable<CodexAppServerOptions['spawn']>
  return { spawn, spawnCalls }
}

describe('CodexRuntimeAdapter', () => {
  it('exposes the codex id and advertises peer-room capabilities', async () => {
    const adapter = new CodexRuntimeAdapter()
    expect(adapter.id).toBe('codex')
    expect(await adapter.capabilities()).toMatchObject({
      steer: true,
      queue: true,
      approvals: true,
      questions: true,
      resume: true,
      modelSelection: true,
      reasoningEffort: true,
      fastMode: true,
      modes: ['default'],
      configOptions: { reasoningEffort: true, fastMode: true, fastServiceTier: 'priority' },
      compact: false,
      fork: false,
      diff: true,
      streaming: 'token',
      sandbox: 'sandboxed'
    })

    const first = await adapter.capabilities()
    first.modes.push('mutated')
    expect((await adapter.capabilities()).modes).toEqual(['default'])
  })

  it.each<{ name: string; outcome: ProbeOutcome; expected: Record<string, unknown> }>([
    {
      name: 'found',
      outcome: { stdout: 'codex-cli 0.149.1\n' },
      expected: { available: true, version: '0.149.1' }
    },
    {
      name: 'missing',
      outcome: {
        error: Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' })
      },
      expected: { available: false, reason: 'Codex CLI is not installed or not on PATH' }
    },
    {
      name: 'error',
      outcome: { stderr: 'permission denied\n', code: 1 },
      expected: { available: false, reason: 'permission denied' }
    }
  ])('maps a $name CLI probe result', async ({ outcome, expected }) => {
    const { spawn, spawnCalls } = probeSpawn(outcome)
    const adapter = new CodexRuntimeAdapter({ spawn, locate: fakeLocate })
    await expect(adapter.probe()).resolves.toMatchObject(expected)
    expect(spawnCalls).toHaveLength(1)
    expect(spawnCalls[0]?.[0]).toBe('codex')
    expect(spawnCalls[0]?.[1]).toEqual(['--version'])
  })

  it('opens a session with workspace, model and metadata settings', async () => {
    const codex = createFakeCodex()
    const adapter = new CodexRuntimeAdapter({
      spawn: codex.spawn,
      locate: fakeLocate,
      disposeTimeoutMs: 20
    })

    const session = await adapter.openSession({
      sessionId: 'room-codex',
      workspace: { path: '/work/room' },
      model: 'gpt-5-codex',
      metadata: { reasoningEffort: 'high', fastMode: true }
    })
    try {
      expect(session.id).toBe('room-codex')
      expect(session.nativeRef).toBe('thread-1')
      expect(codex.requestsFor('thread/start')[0]?.params).toMatchObject({
        cwd: '/work/room',
        approvalPolicy: 'on-request',
        sandbox: 'workspace-write',
        model: 'gpt-5-codex',
        serviceTier: 'priority'
      })

      await session.send({ text: 'hello' }, 'queue')
      expect(codex.requestsFor('turn/start')[0]?.params).toMatchObject({
        threadId: 'thread-1',
        input: [{ type: 'text', text: 'hello', text_elements: [] }],
        model: 'gpt-5-codex',
        effort: 'high',
        serviceTier: 'priority'
      })
    } finally {
      await session.close()
    }
  })

  it('reads metadata fallbacks, resumes the native thread and applies adapter policy options', async () => {
    const codex = createFakeCodex()
    const adapter = new CodexRuntimeAdapter({
      spawn: codex.spawn,
      locate: fakeLocate,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      disposeTimeoutMs: 20
    })

    const session = await adapter.openSession({
      sessionId: 'resumed-codex',
      workspace: { path: '/work/room' },
      metadata: {
        model: 'gpt-meta',
        reasoningEffort: 'low',
        fastMode: false,
        nativeRef: 'thread-persisted'
      }
    })
    try {
      expect(codex.requestsFor('thread/resume')[0]?.params).toMatchObject({
        threadId: 'thread-persisted',
        cwd: '/work/room',
        approvalPolicy: 'never',
        sandbox: 'read-only',
        model: 'gpt-meta'
      })
      expect(codex.requestsFor('thread/resume')[0]?.params).not.toHaveProperty('serviceTier')
      expect(codex.requestsFor('thread/start')).toHaveLength(0)
      expect(session.nativeRef).toBe('thread-persisted')

      await session.send({ text: 'hello' }, 'queue')
      const turnParams = codex.requestsFor('turn/start')[0]?.params
      expect(turnParams).toMatchObject({
        threadId: 'thread-persisted',
        effort: 'low'
      })
      expect(turnParams).not.toHaveProperty('serviceTier')
    } finally {
      await session.close()
    }
  })

  it('rejects opening a session without a workspace directory before spawning', async () => {
    const spawnCalls: unknown[][] = []
    const spawn = ((...args: unknown[]) => {
      spawnCalls.push(args)
      return new FakeCodexChild() as unknown as ChildProcess
    }) as unknown as NonNullable<CodexAppServerOptions['spawn']>
    const adapter = new CodexRuntimeAdapter({ spawn, locate: fakeLocate })

    await expect(adapter.openSession({})).rejects.toThrow(
      'Codex session requires a workspace directory'
    )
    await expect(adapter.openSession({ workspace: { path: '   ' } })).rejects.toThrow(
      'Codex session requires a workspace directory'
    )
    expect(spawnCalls).toHaveLength(0)
  })

  it('maps the raw model catalog and caches it after one app-server spawn', async () => {
    const codex = createFakeCodex()
    codex.on('model/list', () => ({
      data: [
        {
          id: 'gpt-5-codex',
          displayName: 'GPT-5 Codex',
          description: 'Coding model',
          isDefault: true,
          supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }],
          serviceTiers: [{ id: 'priority', name: 'Fast' }],
          defaultReasoningEffort: 'medium'
        },
        { model: 'gpt-5-mini', displayName: 'GPT-5 mini' },
        { displayName: 'No id' }
      ]
    }))
    const adapter = new CodexRuntimeAdapter({
      spawn: codex.spawn,
      locate: fakeLocate,
      disposeTimeoutMs: 20
    })

    const expected = [
      {
        id: 'gpt-5-codex',
        name: 'GPT-5 Codex',
        description: 'Coding model',
        isDefault: true,
        reasoningEfforts: ['low', 'high'],
        defaultReasoningEffort: 'medium',
        serviceTiers: [{ id: 'priority', name: 'Fast' }]
      },
      { id: 'gpt-5-mini', name: 'GPT-5 mini' }
    ]
    const first = await adapter.listModels()
    expect(first).toEqual(expected)
    expect(codex.requestsFor('initialize')).toHaveLength(1)
    expect(codex.requestsFor('model/list')[0]?.params).toEqual({ limit: 100 })
    expect(codex.spawnCalls).toHaveLength(1)

    first.push({ id: 'injected', name: 'injected' })
    first[0]!.name = 'mutated'
    const second = await adapter.listModels()
    expect(second).toEqual(expected)
    expect(codex.spawnCalls).toHaveLength(1)
  })
})
