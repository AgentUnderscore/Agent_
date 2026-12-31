import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeSdkUserMessage } from './claude-sdk'
import {
  ClaudeInputQueue,
  claudeInputText,
  createClaudeProcessSpawner,
  createClaudeUserMessage,
  type ClaudeProcessSpawner
} from './claude-process'

type SpawnFn = typeof import('node:child_process').spawn

class FakeSpawnedChild extends EventEmitter {
  readonly stdin = new EventEmitter()
  readonly stdout = new EventEmitter()
  readonly stderr = new EventEmitter()
  pid: number | undefined = 1234
  kill = vi.fn((signal?: NodeJS.Signals | number): boolean => {
    void signal
    return true
  })
}

interface SpawnCall {
  command: string
  args: readonly string[]
  options: Record<string, unknown>
}

function fakeSpawn(): {
  spawnFn: SpawnFn
  calls: SpawnCall[]
  children: FakeSpawnedChild[]
} {
  const calls: SpawnCall[] = []
  const children: FakeSpawnedChild[] = []
  const spawnFn = (
    command: string,
    args: readonly string[],
    options: Record<string, unknown>
  ): FakeSpawnedChild => {
    calls.push({ command, args, options })
    const child = new FakeSpawnedChild()
    children.push(child)
    return child
  }
  return {
    spawnFn: spawnFn as unknown as SpawnFn,
    calls,
    children
  }
}

function spawnParams(
  overrides: Partial<Record<string, unknown>> & { signal: AbortSignal }
): Parameters<ClaudeProcessSpawner>[0] {
  return {
    command: 'claude',
    args: ['-p', 'hello'],
    cwd: '/work/room',
    env: { PATH: '/usr/bin', ANTHROPIC_API_KEY: 'test-key' },
    ...overrides
  } as unknown as Parameters<ClaudeProcessSpawner>[0]
}

function message(text: string): ClaudeSdkUserMessage {
  return createClaudeUserMessage({ text }, 'sess-1')
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('claudeInputText', () => {
  it('returns plain text input', () => {
    expect(claudeInputText({ text: 'hello' })).toBe('hello')
    expect(claudeInputText({ text: '' })).toBe('')
  })

  it('appends file, data and fallback text parts joined by newlines', () => {
    expect(
      claudeInputText({
        text: '',
        parts: [
          { kind: 'file', uri: 'file:///a.txt', name: 'a.txt' },
          { kind: 'file', uri: 'file:///b.txt' },
          { kind: 'data', data: { answer: 42 } },
          { kind: 'text', text: 'from part' }
        ]
      })
    ).toBe(
      '[file: file:///a.txt (a.txt)]\n[file: file:///b.txt]\n{"answer":42}\nfrom part'
    )
  })

  it('ignores text parts when the input already has text', () => {
    expect(
      claudeInputText({
        text: 'hello',
        parts: [
          { kind: 'text', text: 'ignored' },
          { kind: 'data', data: [1, 2] }
        ]
      })
    ).toBe('hello\n[1,2]')
  })

  it('falls back to String for unserializable data parts', () => {
    const data: Record<string, unknown> = {}
    data.self = data
    expect(claudeInputText({ text: '', parts: [{ kind: 'data', data }] })).toBe('[object Object]')
  })
})

describe('createClaudeUserMessage', () => {
  it('builds a streaming-input user message bound to the session', () => {
    expect(createClaudeUserMessage({ text: 'hello' }, 'sess-9')).toEqual({
      type: 'user',
      message: { role: 'user', content: 'hello' },
      parent_tool_use_id: null,
      session_id: 'sess-9'
    })
  })
})

describe('ClaudeInputQueue', () => {
  it('yields buffered messages in order and ends on close', async () => {
    const queue = new ClaudeInputQueue()
    const iterator = queue[Symbol.asyncIterator]()
    const first = message('first')
    const second = message('second')

    expect(queue.push(first)).toBe(true)
    expect(queue.push(second)).toBe(true)
    await expect(iterator.next()).resolves.toEqual({ value: first, done: false })
    await expect(iterator.next()).resolves.toEqual({ value: second, done: false })

    const pending = iterator.next()
    queue.close()
    await expect(pending).resolves.toEqual({ value: undefined, done: true })
    expect(queue.isClosed).toBe(true)
    expect(queue.push(message('after close'))).toBe(false)
  })

  it('resolves a waiting iterator when a message is pushed later', async () => {
    const queue = new ClaudeInputQueue()
    const iterator = queue[Symbol.asyncIterator]()
    const waiting = iterator.next()

    const next = message('late')
    expect(queue.push(next)).toBe(true)
    await expect(waiting).resolves.toEqual({ value: next, done: false })
  })

  it('wakes every waiting iterator on close and ignores repeated close', async () => {
    const queue = new ClaudeInputQueue()
    const iterator = queue[Symbol.asyncIterator]()
    const first = iterator.next()
    const second = iterator.next()

    queue.close()
    queue.close()
    await expect(first).resolves.toEqual({ value: undefined, done: true })
    await expect(second).resolves.toEqual({ value: undefined, done: true })
    expect(queue.isClosed).toBe(true)
  })
})

describe('createClaudeProcessSpawner', () => {
  it('spawns a detached POSIX process with piped stdio and forwards cwd and env', () => {
    const { spawnFn, calls } = fakeSpawn()
    const controller = new AbortController()
    const spawner = createClaudeProcessSpawner(spawnFn, 'linux')
    const env = { PATH: '/usr/bin', ANTHROPIC_API_KEY: 'test-key' }

    spawner(spawnParams({ cwd: '/work/room', env, signal: controller.signal }))

    expect(calls).toEqual([
      {
        command: 'claude',
        args: ['-p', 'hello'],
        options: {
          cwd: '/work/room',
          env,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
          shell: false,
          detached: true
        }
      }
    ])
  })

  it('swallows spawn stream errors instead of crashing the process', () => {
    const { spawnFn, children } = fakeSpawn()
    const controller = new AbortController()
    const spawner = createClaudeProcessSpawner(spawnFn, 'linux')
    spawner(spawnParams({ signal: controller.signal }))
    const child = children[0]!

    expect(child.listenerCount('error')).toBeGreaterThan(0)
    expect(child.stdin.listenerCount('error')).toBeGreaterThan(0)
    expect(child.stdout.listenerCount('error')).toBeGreaterThan(0)
    expect(child.stderr.listenerCount('error')).toBeGreaterThan(0)
    expect(() => {
      child.emit('error', new Error('spawn failed'))
      child.stdin.emit('error', new Error('stdin failed'))
      child.stdout.emit('error', new Error('stdout failed'))
      child.stderr.emit('error', new Error('stderr failed'))
    }).not.toThrow()
  })

  it.each([
    { command: 'C:\\Tools\\claude.exe', direct: true },
    { command: 'C:\\Tools\\claude', direct: true },
    { command: 'C:\\Tools\\claude.cmd', direct: false },
    { command: 'C:\\Tools\\claude.bat', direct: false }
  ])('on Windows spawns $command directly=$direct', ({ command, direct }) => {
    const { spawnFn, calls } = fakeSpawn()
    const controller = new AbortController()
    const spawner = createClaudeProcessSpawner(spawnFn, 'win32')

    spawner(spawnParams({ command, signal: controller.signal }))

    if (direct) {
      expect(calls[0]?.command).toBe(command)
      expect(calls[0]?.args).toEqual(['-p', 'hello'])
      expect(calls[0]?.options).toMatchObject({
        shell: false,
        detached: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      })
      expect(calls[0]?.options).not.toHaveProperty('windowsVerbatimArguments')
    } else {
      const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe'
      expect(calls[0]?.command).toBe(comspec)
      expect(calls[0]?.args).toEqual(['/d', '/s', '/c', `""${command}" "-p" "hello""`])
      expect(calls[0]?.options).toMatchObject({
        shell: false,
        windowsVerbatimArguments: true,
        detached: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      })
    }
  })

  it('quotes Windows shim paths and arguments with spaces and shell metacharacters', () => {
    const { spawnFn, calls } = fakeSpawn()
    const controller = new AbortController()
    const spawner = createClaudeProcessSpawner(spawnFn, 'win32')

    spawner(
      spawnParams({
        command: 'C:\\Program Files\\Claude\\claude.cmd',
        args: ['--model', 'sonnet & calc', 'a|b', 'quote"here'],
        signal: controller.signal
      })
    )

    expect(calls[0]?.args).toEqual([
      '/d',
      '/s',
      '/c',
      '""C:\\Program Files\\Claude\\claude.cmd" "--model" "sonnet & calc" "a|b" "quote\\"here""'
    ])
    expect(calls[0]?.options).toMatchObject({
      shell: false,
      windowsVerbatimArguments: true
    })
  })

  it('terminates the POSIX process tree when the forwarded signal aborts', () => {
    vi.useFakeTimers()
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true)
    const { spawnFn } = fakeSpawn()
    const controller = new AbortController()
    const spawner = createClaudeProcessSpawner(spawnFn, 'linux')

    spawner(spawnParams({ signal: controller.signal }))
    controller.abort()

    expect(kill).toHaveBeenCalledWith(-1234, 'SIGTERM')
    vi.advanceTimersByTime(500)
    expect(kill).toHaveBeenCalledWith(-1234, 'SIGKILL')
  })

  it('overrides child.kill to terminate the whole tree', () => {
    vi.useFakeTimers()
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true)
    const { spawnFn } = fakeSpawn()
    const controller = new AbortController()
    const spawner = createClaudeProcessSpawner(spawnFn, 'linux')

    const child = spawner(spawnParams({ signal: controller.signal })) as unknown as FakeSpawnedChild
    expect(child.kill('SIGTERM')).toBe(true)
    expect(kill).toHaveBeenCalledWith(-1234, 'SIGTERM')
  })

  it('removes the abort listener once the child exits', () => {
    vi.useFakeTimers()
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => true)
    const { spawnFn, children } = fakeSpawn()
    const controller = new AbortController()
    const spawner = createClaudeProcessSpawner(spawnFn, 'linux')

    spawner(spawnParams({ signal: controller.signal }))
    children[0]!.emit('exit', 0)
    controller.abort()

    expect(kill).not.toHaveBeenCalled()
  })
})
