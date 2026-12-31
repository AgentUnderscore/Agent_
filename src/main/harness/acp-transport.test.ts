import { spawn, type ChildProcess } from 'node:child_process'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import type { AcpSdk } from './acp-sdk'
import { AcpClientTransport, type AcpTransportHandlers } from './acp-transport'

interface FakeConnection {
  closed: Promise<void>
  close: ReturnType<typeof vi.fn>
  agent: Record<string, unknown>
}

function fakeSdk(connection: FakeConnection): AcpSdk {
  const client = {
    onRequest: () => client,
    onNotification: () => client,
    connect: () => connection
  }
  return {
    ndJsonStream: () => ({}),
    client: () => client,
    methods: {
      client: {
        session: {
          requestPermission: 'session/request_permission',
          update: 'session/update'
        },
        fs: { readTextFile: 'fs/read_text_file', writeTextFile: 'fs/write_text_file' }
      }
    }
  } as unknown as AcpSdk
}

const handlers: AcpTransportHandlers = {
  update: () => undefined,
  requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }),
  readTextFile: async () => ({ content: '' }),
  writeTextFile: async () => ({})
}

describe('AcpClientTransport connection close', () => {
  it('terminates the child process when the SDK connection closes unexpectedly', async () => {
    let resolveClosed!: () => void
    const connection: FakeConnection = {
      closed: new Promise<void>((resolve) => {
        resolveClosed = resolve
      }),
      close: vi.fn(),
      agent: {}
    }
    let child: ChildProcess | undefined
    const spawnSpy = ((...args: Parameters<typeof spawn>) => {
      child = spawn(...args)
      return child
    }) as unknown as typeof spawn
    let exited: Promise<void> | undefined
    const terminate = vi.fn((target: ChildProcess) => {
      exited = new Promise<void>((resolve) => target.once('exit', () => resolve()))
      target.kill()
    })
    const onExit = vi.fn<(error: Error | null) => void>()
    const exitReported = new Promise<void>((resolve) => {
      onExit.mockImplementation(() => resolve())
    })

    try {
      await AcpClientTransport.connect({
        command: process.execPath,
        args: ['-e', 'setInterval(() => {}, 1000)'],
        cwd: tmpdir(),
        handlers,
        spawn: spawnSpy,
        sdk: fakeSdk(connection),
        terminate,
        onExit,
        disposeTimeoutMs: 1000
      })
      resolveClosed()
      await exitReported

      expect(terminate).toHaveBeenCalledTimes(1)
      expect(terminate).toHaveBeenCalledWith(child)
      expect(onExit).toHaveBeenCalledTimes(1)
      expect(onExit.mock.calls[0]?.[0]).toBeInstanceOf(Error)
      expect((onExit.mock.calls[0]?.[0] as Error).message).toBe('ACP agent connection closed')
      await exited
      expect(child?.exitCode !== null || child?.signalCode !== null).toBe(true)
    } finally {
      if (child && child.exitCode === null && child.signalCode === null) child.kill()
    }
  }, 10000)
})
