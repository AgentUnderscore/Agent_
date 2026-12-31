import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodexLaunchSpec } from './codex-locate'

const spawn = vi.fn()

vi.mock('node:child_process', () => ({ spawn }))

const { fetchLatestCodexVersion, parseCodexVersion, probeCodexVersion, upgradeCodex } =
  await import('./codex-probe')

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', {
    value: platform,
    configurable: true,
    enumerable: originalPlatform?.enumerable ?? true
  })
}

class FakeChild extends EventEmitter {
  readonly stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  readonly stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  pid = 4242
  kill = vi.fn()
}

const SPEC: CodexLaunchSpec = { command: 'codex', args: [], shell: false }

function locateSpec(spec: CodexLaunchSpec = SPEC): () => CodexLaunchSpec {
  return () => spec
}

function startChild(): FakeChild {
  const child = new FakeChild()
  spawn.mockReturnValue(child as unknown as ChildProcess)
  return child
}

beforeEach(() => {
  spawn.mockReset()
})

afterEach(() => {
  if (originalPlatform) Object.defineProperty(process, 'platform', originalPlatform)
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('parseCodexVersion', () => {
  it('extracts plain, prefixed and prerelease versions', () => {
    expect(parseCodexVersion('0.42.0')).toBe('0.42.0')
    expect(parseCodexVersion('codex-cli v0.43.1')).toBe('0.43.1')
    expect(parseCodexVersion('0.44.0-alpha.2')).toBe('0.44.0-alpha.2')
  })

  it('returns null when no version is present', () => {
    expect(parseCodexVersion('codex version unknown')).toBeNull()
    expect(parseCodexVersion('')).toBeNull()
  })
})

describe('probeCodexVersion', () => {
  it('spawns codex --version with the located launch spec and parses stdout', async () => {
    const child = startChild()
    const spec: CodexLaunchSpec = {
      command: 'C:\\node\\node.exe',
      args: ['codex.js'],
      shell: false,
      path: 'C:\\Tools\\codex.cmd'
    }
    const pending = probeCodexVersion({ locate: locateSpec(spec) })

    expect(spawn).toHaveBeenCalledWith('C:\\node\\node.exe', ['codex.js', '--version'], {
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    child.stdout.emit('data', 'codex-cli 0.42.0\n')
    child.emit('close', 0)

    await expect(pending).resolves.toEqual({ status: 'found', version: '0.42.0' })
  })

  it('parses a version reported on stderr', async () => {
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })
    child.stderr.emit('data', '0.42.0\n')
    child.emit('close', 0)
    await expect(pending).resolves.toEqual({ status: 'found', version: '0.42.0' })
  })

  it('classifies an ENOENT spawn failure as missing', async () => {
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })
    child.emit('error', Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' }))
    await expect(pending).resolves.toEqual({ status: 'missing' })
  })

  it('classifies another spawn failure as a probe error', async () => {
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })
    child.emit('error', Object.assign(new Error('spawn codex EACCES'), { code: 'EACCES' }))
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'spawn codex EACCES'
    })
  })

  it('classifies a shell not-recognized failure as missing', async () => {
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })
    child.stderr.emit('data', "'codex' is not recognized as an internal or external command,\r\n")
    child.emit('close', 1)
    await expect(pending).resolves.toEqual({ status: 'missing' })
  })

  it('classifies exit code 9009 as missing', async () => {
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })
    child.emit('close', 9009)
    await expect(pending).resolves.toEqual({ status: 'missing' })
  })

  it('classifies other non-zero exits as probe errors with the output summary', async () => {
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })
    child.stderr.emit('data', 'permission   denied\n')
    child.emit('close', 2)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'permission denied'
    })
  })

  it('reports an error when the probe output has no version', async () => {
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })
    child.stdout.emit('data', 'codex version unknown\n')
    child.emit('close', 0)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'Could not read the Codex version.'
    })
  })

  it('honors a custom probe timeout', async () => {
    vi.useFakeTimers()
    setPlatform('linux')
    vi.spyOn(process, 'kill').mockImplementation(() => true)
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec(), timeoutMs: 50 })

    await vi.advanceTimersByTimeAsync(50)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'codex --version timed out.'
    })
    expect(process.kill).toHaveBeenCalledWith(-4242, 'SIGTERM')
    expect(child.stdout.destroy).toHaveBeenCalledTimes(1)
    expect(child.stderr.destroy).toHaveBeenCalledTimes(1)
  })

  it('times out a hanging probe, kills the tree with taskkill on Windows and returns an error', async () => {
    vi.useFakeTimers()
    setPlatform('win32')
    const child = startChild()
    const pending = probeCodexVersion({ locate: locateSpec() })

    await vi.advanceTimersByTimeAsync(5000)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'codex --version timed out.'
    })
    expect(spawn).toHaveBeenCalledWith('taskkill', ['/pid', '4242', '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore'
    })
    expect(child.kill).not.toHaveBeenCalled()
    expect(child.stdout.destroy).toHaveBeenCalledTimes(1)
    expect(child.stderr.destroy).toHaveBeenCalledTimes(1)
  })
})

describe('upgradeCodex', () => {
  it('runs codex update and resolves on a clean exit', async () => {
    const child = startChild()
    const pending = upgradeCodex({ locate: locateSpec() })

    expect(spawn).toHaveBeenCalledWith('codex', ['update'], {
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    child.stdout.emit('data', 'updated\n')
    child.emit('close', 0)
    await expect(pending).resolves.toBeUndefined()
  })

  it('rejects with a collapsed stderr summary on non-zero exit', async () => {
    const child = startChild()
    const pending = upgradeCodex({ locate: locateSpec() })
    child.stderr.emit('data', 'npm ERR!    network   down\n')
    child.emit('close', 1)
    await expect(pending).rejects.toThrow('npm ERR! network down')
  })

  it('rejects when the process cannot spawn', async () => {
    const child = startChild()
    const pending = upgradeCodex({ locate: locateSpec() })
    child.emit('error', new Error('spawn codex ENOENT'))
    await expect(pending).rejects.toThrow(/ENOENT/)
  })

  it('times out a hanging upgrade with the long timeout and terminates the process', async () => {
    vi.useFakeTimers()
    setPlatform('linux')
    vi.spyOn(process, 'kill').mockImplementation(() => true)
    const child = startChild()
    const pending = upgradeCodex({ locate: locateSpec() })
    const rejection = expect(pending).rejects.toThrow('codex update timed out.')

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    await rejection
    expect(process.kill).toHaveBeenCalledWith(-4242, 'SIGTERM')
    expect(child.stdout.destroy).toHaveBeenCalledTimes(1)
    expect(child.stderr.destroy).toHaveBeenCalledTimes(1)
  })
})

describe('fetchLatestCodexVersion', () => {
  it('reads the published version from the npm registry', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: '0.42.0' })
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchLatestCodexVersion()).resolves.toBe('0.42.0')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://registry.npmjs.org/@openai%2Fcodex/latest',
      expect.objectContaining({
        headers: { accept: 'application/json' },
        signal: expect.anything()
      })
    )
  })

  it('rejects a non-ok registry response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, json: vi.fn() }))
    )
    await expect(fetchLatestCodexVersion()).rejects.toThrow(/registry returned 503/i)
  })

  it('rejects a response without a readable version', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ version: 'not-a-version' })
      }))
    )
    await expect(fetchLatestCodexVersion()).rejects.toThrow(
      /Could not read the latest Codex version/
    )
  })
})
