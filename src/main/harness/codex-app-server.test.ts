import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CodexAppServer,
  JsonRpcRequestError,
  type CodexAppServerOptions,
  type CodexNotification
} from './codex-app-server'
import type { CodexLaunchSpec } from './codex-locate'

class FakeStdin extends EventEmitter {
  write = vi.fn<(chunk: string) => boolean>(() => true)
  end = vi.fn()
}

class FakeChild extends EventEmitter {
  readonly stdout = new EventEmitter()
  readonly stderr = new EventEmitter()
  readonly stdin = new FakeStdin()
  pid = 4242
  kill = vi.fn()
}

const DEFAULT_SPEC: CodexLaunchSpec = { command: 'codex', args: [], shell: false }

interface SetupOptions extends Partial<CodexAppServerOptions> {
  spec?: CodexLaunchSpec
}

interface SetupResult {
  server: CodexAppServer
  child: FakeChild
  spawn: ReturnType<typeof vi.fn>
  terminate: ReturnType<typeof vi.fn>
}

function setup(options: SetupOptions = {}): SetupResult {
  const { spec = DEFAULT_SPEC, ...rest } = options
  const child = new FakeChild()
  const spawn = vi.fn(() => child as unknown as ChildProcess)
  const terminate = vi.fn()
  const server = new CodexAppServer({
    locate: () => spec,
    spawn: spawn as unknown as CodexAppServerOptions['spawn'],
    env: { CODEX_TEST: '1' },
    requestTimeoutMs: 1000,
    disposeTimeoutMs: 100,
    terminate: terminate as unknown as CodexAppServerOptions['terminate'],
    ...rest
  })
  return { server, child, spawn, terminate }
}

function messages(child: FakeChild): Array<Record<string, unknown>> {
  return child.stdin.write.mock.calls.map(
    ([chunk]) => JSON.parse(chunk as string) as Record<string, unknown>
  )
}

function rawWrites(child: FakeChild): string[] {
  return child.stdin.write.mock.calls.map(([chunk]) => chunk as string)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('CodexAppServer spawn', () => {
  it('spawns codex app-server with piped stdio, hidden window and detached POSIX group', () => {
    const { spawn, child } = setup()

    expect(spawn).toHaveBeenCalledWith('codex', ['app-server'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
      env: { CODEX_TEST: '1' },
      detached: process.platform !== 'win32'
    })
    expect(child.stdout.listenerCount('data')).toBe(1)
    expect(child.stderr.listenerCount('data')).toBe(1)
  })

  it('appends app-server after located leading args and forwards the shell flag', () => {
    const { spawn } = setup({
      spec: { command: 'C:\\node\\node.exe', args: ['codex.js'], shell: true }
    })

    expect(spawn).toHaveBeenCalledWith(
      'C:\\node\\node.exe',
      ['codex.js', 'app-server'],
      expect.objectContaining({ shell: true })
    )
  })
})

describe('CodexAppServer initialize', () => {
  it('sends the experimental API capability with the default client info', async () => {
    const { server, child } = setup()
    const pending = server.initialize()

    expect(messages(child)).toEqual([
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          clientInfo: { name: 'agent-underscore', title: 'Agent_', version: '0.1.0' },
          capabilities: { experimentalApi: true, requestAttestation: false }
        }
      }
    ])
    expect(rawWrites(child)[0]?.endsWith('\n')).toBe(true)

    const response = {
      jsonrpc: '2.0',
      id: 1,
      result: { userAgent: 'codex/0.42.0', platformOs: 'windows' }
    }
    child.stdout.emit('data', `${JSON.stringify(response)}\n`)
    await expect(pending).resolves.toEqual({
      userAgent: 'codex/0.42.0',
      platformOs: 'windows'
    })
  })

  it('forwards custom clientInfo to the handshake', async () => {
    const { server, child } = setup({
      clientInfo: { name: 'custom', title: 'Custom', version: '9.9.9' }
    })
    const pending = server.initialize()

    expect(messages(child)[0]).toMatchObject({
      method: 'initialize',
      params: {
        clientInfo: { name: 'custom', title: 'Custom', version: '9.9.9' },
        capabilities: { experimentalApi: true }
      }
    })

    child.stdout.emit('data', `${JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} })}\n`)
    await pending
  })
})

describe('CodexAppServer request framing', () => {
  it('frames JSONL requests and parses chunked, concatenated and garbage lines', async () => {
    const { server, child } = setup()

    const first = server.request('thread/start', { model: 'gpt-5' })
    const second = server.request('thread/resume')
    const third = server.request('turn/start', { text: 'hi' })

    expect(messages(child)).toEqual([
      { jsonrpc: '2.0', id: 1, method: 'thread/start', params: { model: 'gpt-5' } },
      { jsonrpc: '2.0', id: 2, method: 'thread/resume' },
      { jsonrpc: '2.0', id: 3, method: 'turn/start', params: { text: 'hi' } }
    ])
    expect(messages(child)[1]).not.toHaveProperty('params')
    expect(rawWrites(child).every((chunk) => chunk.endsWith('\n'))).toBe(true)

    const responseOne = {
      jsonrpc: '2.0',
      id: 1,
      result: { thread: { id: 'thr-1' } }
    }
    const responseTwo = { jsonrpc: '2.0', id: 2, result: { thread: { id: 'thr-2' } } }
    const responseThree = { jsonrpc: '2.0', id: 3, result: { turn: { id: 'turn-1' } } }
    const threeText = JSON.stringify(responseThree)

    child.stdout.emit('data', `${JSON.stringify(responseOne).slice(0, 20)}`)
    child.stdout.emit(
      'data',
      `${JSON.stringify(responseOne).slice(20)}\n\nnot json\n[1,2]\n${JSON.stringify(responseTwo)}\n${threeText.slice(0, 10)}`
    )

    await expect(first).resolves.toEqual({ thread: { id: 'thr-1' } })
    await expect(second).resolves.toEqual({ thread: { id: 'thr-2' } })

    child.stdout.emit('data', `${threeText.slice(10)}\n`)
    await expect(third).resolves.toEqual({ turn: { id: 'turn-1' } })
  })

  it('rejects with JsonRpcRequestError when the server returns an error response', async () => {
    const { server, child } = setup()
    const pending = server.request('thread/resume', { threadId: 'x' })

    child.stdout.emit(
      'data',
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32004, message: 'not found' }
      })}\n`
    )

    const rejection = pending.catch((error: unknown) => error)
    const error = await rejection
    expect(error).toBeInstanceOf(JsonRpcRequestError)
    expect(error).toMatchObject({
      name: 'JsonRpcRequestError',
      code: -32004,
      message: 'thread/resume: not found'
    })
  })

  it('defaults a malformed JSON-RPC error to code -32000 and a generic message', async () => {
    const { server, child } = setup()
    const pending = server.request('thread/start')

    child.stdout.emit(
      'data',
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, error: { message: 42 } })}\n`
    )

    await expect(pending).rejects.toMatchObject({
      name: 'JsonRpcRequestError',
      code: -32000,
      message: 'thread/start: JSON-RPC error'
    })
  })

  it('ignores responses for unknown request ids', async () => {
    const { server, child } = setup()
    child.stdout.emit(
      'data',
      `${JSON.stringify({ jsonrpc: '2.0', id: 999, result: { stale: true } })}\n`
    )

    const pending = server.request('thread/start')
    child.stdout.emit(
      'data',
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { ok: true } })}\n`
    )
    await expect(pending).resolves.toEqual({ ok: true })
  })

  it('times out a request after requestTimeoutMs', async () => {
    vi.useFakeTimers()
    const { server } = setup({ requestTimeoutMs: 250 })
    const pending = server.request('slow/method')
    const rejection = expect(pending).rejects.toThrow('Codex app-server slow/method timed out.')

    await vi.advanceTimersByTimeAsync(250)
    await rejection
  })

  it('rejects when stdin cannot be written', async () => {
    const { server, child } = setup()
    child.stdin.write.mockImplementation(() => {
      throw new Error('pipe closed')
    })

    await expect(server.request('turn/start')).rejects.toThrow(
      'Could not send turn/start to Codex app-server'
    )
  })

  it('rejects pending and later requests when the process exits, including the stderr tail', async () => {
    const { server, child } = setup()
    const pending = server.request('turn/start')
    const rejection = expect(pending).rejects.toThrow(
      'Codex app-server exited with code 1: warn line boom'
    )

    child.stderr.emit('data', 'warn   line\n')
    child.stderr.emit('data', 'boom\n')
    child.emit('close', 1)

    await rejection
    await expect(server.request('later')).rejects.toThrow(
      'Codex app-server exited with code 1: warn line boom'
    )
  })
})

describe('CodexAppServer notifications and server requests', () => {
  it('sends one-way notifications without an id and skips writes after exit', () => {
    const { server, child } = setup()
    server.notify('initialized')
    server.notify('turn/steer', { text: 'hi' })

    expect(messages(child)).toEqual([
      { jsonrpc: '2.0', method: 'initialized' },
      { jsonrpc: '2.0', method: 'turn/steer', params: { text: 'hi' } }
    ])
    expect(messages(child)[0]).not.toHaveProperty('id')

    child.emit('close', 0)
    const writesBefore = child.stdin.write.mock.calls.length
    server.notify('after/exit')
    expect(child.stdin.write).toHaveBeenCalledTimes(writesBefore)
  })

  it('routes notifications to listeners and stops after unsubscribe', () => {
    const { server, child } = setup()
    const received: CodexNotification[] = []
    const listener = vi.fn((notification: CodexNotification) => {
      received.push(notification)
    })
    const off = server.onNotification(listener)

    const started = {
      jsonrpc: '2.0',
      method: 'turn/started',
      params: { turn: { id: 'turn-1' } }
    }
    const delta = {
      jsonrpc: '2.0',
      method: 'item/agentMessage/delta',
      params: { itemId: 'm1', delta: 'Hel' }
    }
    child.stdout.emit('data', `${JSON.stringify(started)}\n${JSON.stringify(delta)}\n`)

    expect(listener).toHaveBeenCalledTimes(2)
    expect(received).toEqual([
      { method: 'turn/started', params: { turn: { id: 'turn-1' } } },
      { method: 'item/agentMessage/delta', params: { itemId: 'm1', delta: 'Hel' } }
    ])

    off()
    child.stdout.emit(
      'data',
      `${JSON.stringify({ jsonrpc: '2.0', method: 'turn/completed', params: {} })}\n`
    )
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('keeps dispatching notifications when one listener throws', () => {
    const { server, child } = setup()
    const bad = vi.fn(() => {
      throw new Error('listener failed')
    })
    const good = vi.fn()
    server.onNotification(bad)
    server.onNotification(good)

    child.stdout.emit(
      'data',
      `${JSON.stringify({ jsonrpc: '2.0', method: 'thread/compacted', params: {} })}\n`
    )

    expect(bad).toHaveBeenCalledTimes(1)
    expect(good).toHaveBeenCalledWith({ method: 'thread/compacted', params: {} })
  })

  it('answers unsupported server requests with -32601 when no handler is set', () => {
    const { server, child } = setup()
    child.stdout.emit(
      'data',
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 'srv-1',
        method: 'item/commandExecution/requestApproval',
        params: { itemId: 'cmd-1' }
      })}\n`
    )

    expect(messages(child)).toEqual([
      {
        jsonrpc: '2.0',
        id: 'srv-1',
        error: {
          code: -32601,
          message: 'Unsupported server request: item/commandExecution/requestApproval'
        }
      }
    ])

    server.onServerRequest(() => ({ ok: true }))
    server.onServerRequest(null)
    child.stdout.emit(
      'data',
      `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'item/tool/call', params: {} })}\n`
    )
    expect(messages(child)[1]).toEqual({
      jsonrpc: '2.0',
      id: 2,
      error: { code: -32601, message: 'Unsupported server request: item/tool/call' }
    })
  })

  it('routes server requests to an async handler and returns its result', async () => {
    const { server, child } = setup()
    const handler = vi.fn(async (method: string, params: unknown) => ({ method, params }))
    server.onServerRequest(handler)

    child.stdout.emit(
      'data',
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method: 'item/tool/call',
        params: { tool: 'delegate', arguments: { to: 'bob' } }
      })}\n`
    )

    await vi.waitFor(() =>
      expect(messages(child)).toEqual([
        {
          jsonrpc: '2.0',
          id: 7,
          result: {
            method: 'item/tool/call',
            params: { tool: 'delegate', arguments: { to: 'bob' } }
          }
        }
      ])
    )
    expect(handler).toHaveBeenCalledWith('item/tool/call', {
      tool: 'delegate',
      arguments: { to: 'bob' }
    })
  })

  it('normalizes an undefined handler result to null', async () => {
    const { server, child } = setup()
    server.onServerRequest(() => undefined)

    child.stdout.emit(
      'data',
      `${JSON.stringify({ jsonrpc: '2.0', id: 'srv-9', method: 'item/tool/call', params: {} })}\n`
    )

    await vi.waitFor(() =>
      expect(messages(child)).toEqual([{ jsonrpc: '2.0', id: 'srv-9', result: null }])
    )
  })

  it('maps handler failures to JSON-RPC errors honoring JsonRpcRequestError codes', async () => {
    const { server, child } = setup()
    server.onServerRequest((method) => {
      if (method === 'first') throw new JsonRpcRequestError(4001, 'approval denied')
      if (method === 'second') throw new Error('kaboom')
      throw 'plain text failure'
    })

    child.stdout.emit(
      'data',
      [
        { jsonrpc: '2.0', id: 1, method: 'first', params: {} },
        { jsonrpc: '2.0', id: 2, method: 'second', params: {} },
        { jsonrpc: '2.0', id: 3, method: 'third', params: {} }
      ]
        .map((message) => `${JSON.stringify(message)}\n`)
        .join('')
    )

    await vi.waitFor(() => expect(messages(child)).toHaveLength(3))
    expect(messages(child)).toEqual(
      expect.arrayContaining([
        {
          jsonrpc: '2.0',
          id: 1,
          error: { code: 4001, message: 'approval denied' }
        },
        {
          jsonrpc: '2.0',
          id: 2,
          error: { code: -32603, message: 'kaboom' }
        },
        {
          jsonrpc: '2.0',
          id: 3,
          error: { code: -32603, message: 'plain text failure' }
        }
      ])
    )
  })
})

describe('CodexAppServer exit handling', () => {
  it('notifies exit listeners once with the stderr tail and calls late subscribers immediately', () => {
    const { server, child } = setup()
    const early = vi.fn()
    const removed = vi.fn()
    const offRemoved = server.onExit(removed)
    server.onExit(early)
    offRemoved()

    child.stderr.emit('data', 'fatal: bad config\n')
    child.emit('close', 3)

    expect(early).toHaveBeenCalledTimes(1)
    expect(removed).not.toHaveBeenCalled()
    const error = early.mock.calls[0]?.[0] as Error
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toBe('Codex app-server exited with code 3: fatal: bad config')

    const late = vi.fn()
    server.onExit(late)
    expect(late).toHaveBeenCalledWith(error)
    expect(late).toHaveBeenCalledTimes(1)
  })

  it('treats a spawn error event as exit and rejects pending requests with it', async () => {
    const { server, child } = setup()
    const onExit = vi.fn()
    server.onExit(onExit)
    const pending = server.request('thread/start')
    const failure = new Error('spawn codex ENOENT')

    child.emit('error', failure)

    await expect(pending).rejects.toBe(failure)
    expect(onExit).toHaveBeenCalledWith(failure)

    child.emit('close', 1)
    expect(onExit).toHaveBeenCalledTimes(1)
  })
})

describe('CodexAppServer stream errors', () => {
  it('does not throw when stdout or stderr emits an error', () => {
    const { child } = setup()

    expect(() => child.stdout.emit('error', new Error('EPIPE'))).not.toThrow()
    expect(() => child.stderr.emit('error', new Error('EPIPE'))).not.toThrow()
  })

  it('treats a stdin error as an exit and rejects pending requests', async () => {
    const { server, child } = setup()
    const onExit = vi.fn()
    server.onExit(onExit)
    const pending = server.request('thread/start')
    void pending.catch(() => undefined)
    const outcome = pending.then(
      () => null,
      (error: unknown) => error
    )
    const failure = new Error('EPIPE')

    expect(() => child.stdin.emit('error', failure)).not.toThrow()
    await expect(outcome).resolves.toBeInstanceOf(Error)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(onExit.mock.calls[0]?.[0]).toBeInstanceOf(Error)
    await expect(server.request('later')).rejects.toBeInstanceOf(Error)
  })
})

describe('CodexAppServer dispose', () => {
  it('ends stdin, calls terminate and waits for the process to exit', async () => {
    const { server, child, terminate } = setup()
    const pending = server.request('turn/start')
    const rejection = expect(pending).rejects.toThrow('Codex app-server exited with code 0')

    const disposal = server.dispose()
    expect(child.stdin.end).toHaveBeenCalledTimes(1)
    expect(terminate).toHaveBeenCalledTimes(1)
    expect(terminate).toHaveBeenCalledWith(child)

    child.emit('close', 0)
    await disposal
    await rejection

    await server.dispose()
    expect(child.stdin.end).toHaveBeenCalledTimes(1)
    expect(terminate).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the process has already exited', async () => {
    const { server, child, terminate } = setup()
    child.emit('close', 0)

    await expect(server.dispose()).resolves.toBeUndefined()
    expect(terminate).not.toHaveBeenCalled()
    expect(child.stdin.end).not.toHaveBeenCalled()
  })

  it('still resolves when stdin ends with an error', async () => {
    const { server, child, terminate } = setup()
    child.stdin.end.mockImplementation(() => {
      throw new Error('already closed')
    })

    const disposal = server.dispose()
    expect(terminate).toHaveBeenCalledTimes(1)
    child.emit('close', 0)
    await expect(disposal).resolves.toBeUndefined()
  })

  it('records a terminate failure and resolves the disposal', async () => {
    const terminate = vi.fn(() => {
      throw new Error('kill failed')
    })
    const { server } = setup({
      terminate: terminate as unknown as CodexAppServerOptions['terminate']
    })
    const pending = server.request('thread/start')
    const rejection = expect(pending).rejects.toThrow('kill failed')

    await expect(server.dispose()).resolves.toBeUndefined()
    await rejection
    expect(terminate).toHaveBeenCalledTimes(1)
  })

  it('stops waiting after disposeTimeoutMs and marks the server exited', async () => {
    vi.useFakeTimers()
    const { server, child, terminate } = setup({ disposeTimeoutMs: 50 })
    const pending = server.request('turn/start')
    const rejection = expect(pending).rejects.toThrow('Codex app-server did not exit in time')

    const disposal = server.dispose()
    await vi.advanceTimersByTimeAsync(50)
    await disposal
    await rejection

    expect(terminate).toHaveBeenCalledTimes(1)
    await expect(server.request('later')).rejects.toThrow('Codex app-server did not exit in time')
    child.emit('close', 0)
  })
})
