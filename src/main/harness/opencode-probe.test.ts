import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const spawn = vi.fn()

vi.mock('node:child_process', () => ({ spawn }))

const { fetchLatestOpenCodeVersion, parseOpenCodeVersion, probeOpenCodeVersion, upgradeOpenCode } =
  await import('./opencode-probe')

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
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('parseOpenCodeVersion', () => {
  it('extracts plain, prefixed and prerelease semantic versions', () => {
    expect(parseOpenCodeVersion('2.6.7')).toBe('2.6.7')
    expect(parseOpenCodeVersion('opencode v2.7.0')).toBe('2.7.0')
    expect(parseOpenCodeVersion('2.7.0-beta.1')).toBe('2.7.0-beta.1')
  })

  it('returns null when no version is present', () => {
    expect(parseOpenCodeVersion('opencode version unknown')).toBeNull()
    expect(parseOpenCodeVersion('')).toBeNull()
  })
})

describe('OpenCode CLI commands', () => {
  it('probes the installed version and parses stdout', async () => {
    const child = startChild()
    const pending = probeOpenCodeVersion()
    expect(spawn).toHaveBeenCalledWith('opencode', ['--version'], {
      windowsHide: true,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe']
    })

    child.stdout.emit('data', '2.6.7\n')
    child.emit('close', 0)

    await expect(pending).resolves.toEqual({ status: 'found', version: '2.6.7' })
  })

  it('classifies an ENOENT spawn failure as missing', async () => {
    const child = startChild()
    const pending = probeOpenCodeVersion()
    child.emit('error', Object.assign(new Error('spawn opencode ENOENT'), { code: 'ENOENT' }))
    await expect(pending).resolves.toEqual({ status: 'missing' })
  })

  it('classifies another spawn failure as a probe error', async () => {
    const child = startChild()
    const pending = probeOpenCodeVersion()
    child.emit('error', Object.assign(new Error('spawn opencode EACCES'), { code: 'EACCES' }))
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'spawn opencode EACCES'
    })
  })

  it('classifies a shell not-recognized failure as missing', async () => {
    const child = startChild()
    const pending = probeOpenCodeVersion()
    child.stderr.emit(
      'data',
      "'opencode' is not recognized as an internal or external command,\r\n"
    )
    child.emit('close', 1)
    await expect(pending).resolves.toEqual({ status: 'missing' })
  })

  it('classifies exit code 9009 as missing', async () => {
    const child = startChild()
    const pending = probeOpenCodeVersion()
    child.emit('close', 9009)
    await expect(pending).resolves.toEqual({ status: 'missing' })
  })

  it('classifies other non-zero exits as probe errors with the output message', async () => {
    const child = startChild()
    const pending = probeOpenCodeVersion()
    child.stderr.emit('data', 'permission denied\n')
    child.emit('close', 2)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'permission denied'
    })
  })

  it('reports an error when the probe output has no version', async () => {
    const child = startChild()
    const pending = probeOpenCodeVersion()
    child.stdout.emit('data', 'opencode version unknown\n')
    child.emit('close', 0)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'Could not read the OpenCode version.'
    })
  })

  it('times out a hanging probe, kills the tree on Windows and returns an error', async () => {
    vi.useFakeTimers()
    setPlatform('win32')
    const child = startChild()
    const pending = probeOpenCodeVersion()
    expect(spawn).toHaveBeenCalledWith('opencode', ['--version'], {
      windowsHide: true,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    await vi.advanceTimersByTimeAsync(5000)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'opencode --version timed out.'
    })
    expect(spawn).toHaveBeenCalledWith('taskkill', ['/pid', '4242', '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore'
    })
    expect(child.kill).not.toHaveBeenCalled()
    expect(child.stdout.destroy).toHaveBeenCalledTimes(1)
    expect(child.stderr.destroy).toHaveBeenCalledTimes(1)
  })

  it('times out a hanging probe and kills the child directly on POSIX', async () => {
    vi.useFakeTimers()
    setPlatform('linux')
    const child = startChild()
    const pending = probeOpenCodeVersion()
    expect(spawn).toHaveBeenCalledWith('opencode', ['--version'], {
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    await vi.advanceTimersByTimeAsync(5000)
    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'opencode --version timed out.'
    })
    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(child.stdout.destroy).toHaveBeenCalledTimes(1)
    expect(child.stderr.destroy).toHaveBeenCalledTimes(1)
  })

  it('resolves an upgrade that exits cleanly', async () => {
    const child = startChild()
    const pending = upgradeOpenCode()
    expect(spawn).toHaveBeenCalledWith('opencode', ['upgrade'], expect.any(Object))
    child.stdout.emit('data', 'updated')
    child.emit('close', 0)
    await expect(pending).resolves.toBeUndefined()
  })

  it('rejects an upgrade with a non-zero exit and a stderr summary', async () => {
    const child = startChild()
    const pending = upgradeOpenCode()
    child.stderr.emit('data', 'npm ERR!    network  down\n')
    child.emit('close', 1)
    await expect(pending).rejects.toThrow(/npm ERR! network down/)
  })

  it('rejects an upgrade when the process cannot spawn', async () => {
    const child = startChild()
    const pending = upgradeOpenCode()
    child.emit('error', new Error('spawn opencode ENOENT'))
    await expect(pending).rejects.toThrow(/ENOENT/)
  })

  it('times out a hanging upgrade with the longer timeout', async () => {
    vi.useFakeTimers()
    setPlatform('linux')
    const child = startChild()
    const pending = upgradeOpenCode()
    const rejection = expect(pending).rejects.toThrow(/opencode upgrade timed out/)

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    await rejection
    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(child.stdout.destroy).toHaveBeenCalledTimes(1)
    expect(child.stderr.destroy).toHaveBeenCalledTimes(1)
  })
})

describe('fetchLatestOpenCodeVersion', () => {
  it('reads the published version from the npm registry', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: '2.7.0' })
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchLatestOpenCodeVersion()).resolves.toBe('2.7.0')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://registry.npmjs.org/@opencode%2Fcli/latest',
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
    await expect(fetchLatestOpenCodeVersion()).rejects.toThrow(/registry returned 503/i)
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
    await expect(fetchLatestOpenCodeVersion()).rejects.toThrow(
      /Could not read the latest OpenCode version/
    )
  })
})
