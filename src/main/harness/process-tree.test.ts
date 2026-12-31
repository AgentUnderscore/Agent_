import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { terminateProcessTree, type ProcessTreeOptions } from './process-tree'

type TreeChild = Parameters<typeof terminateProcessTree>[0]

interface FakeChild {
  pid: number | undefined
  kill: ReturnType<typeof vi.fn>
}

function fakeChild(pid: number | undefined): FakeChild {
  return { pid, kill: vi.fn() }
}

function terminate(child: FakeChild, options: ProcessTreeOptions): void {
  terminateProcessTree(child as unknown as TreeChild, options)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('terminateProcessTree on Windows', () => {
  it('spawns taskkill /T /F for the process tree', () => {
    const spawn = vi.fn(() => new EventEmitter())
    const child = fakeChild(4242)
    terminate(child, { platform: 'win32', spawn: spawn as unknown as ProcessTreeOptions['spawn'] })

    expect(spawn).toHaveBeenCalledWith('taskkill', ['/pid', '4242', '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore'
    })
    expect(child.kill).not.toHaveBeenCalled()
  })

  it('falls back to killing the child when taskkill emits an async error', () => {
    const killer = new EventEmitter()
    const spawn = vi.fn(() => killer)
    const child = fakeChild(4242)
    terminate(child, { platform: 'win32', spawn: spawn as unknown as ProcessTreeOptions['spawn'] })

    expect(child.kill).not.toHaveBeenCalled()
    expect(() => killer.emit('error', new Error('ENOENT'))).not.toThrow()
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('kills the child directly when the pid is unknown', () => {
    const spawn = vi.fn()
    const child = fakeChild(undefined)
    terminate(child, { platform: 'win32', spawn: spawn as unknown as ProcessTreeOptions['spawn'] })

    expect(spawn).not.toHaveBeenCalled()
    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(child.kill).toHaveBeenCalledWith(undefined)
  })

  it('falls back to killing the child when taskkill cannot spawn', () => {
    const spawn = vi.fn(() => {
      throw new Error('ENOENT')
    })
    const child = fakeChild(4242)
    terminate(child, { platform: 'win32', spawn: spawn as unknown as ProcessTreeOptions['spawn'] })

    expect(spawn).toHaveBeenCalledTimes(1)
    expect(child.kill).toHaveBeenCalledTimes(1)
  })
})

describe('terminateProcessTree on POSIX', () => {
  it('sends SIGTERM to the process group then escalates to SIGKILL after the grace period', () => {
    vi.useFakeTimers()
    const kill = vi.fn(() => true)
    const child = fakeChild(4242)

    terminate(child, { platform: 'linux', kill, graceMs: 100 })

    expect(kill).toHaveBeenCalledTimes(1)
    expect(kill).toHaveBeenCalledWith(-4242, 'SIGTERM')
    expect(child.kill).not.toHaveBeenCalled()

    vi.advanceTimersByTime(99)
    expect(kill).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    expect(kill).toHaveBeenCalledTimes(2)
    expect(kill).toHaveBeenLastCalledWith(-4242, 'SIGKILL')
    expect(child.kill).not.toHaveBeenCalled()
  })

  it('uses a 500ms grace period by default', () => {
    vi.useFakeTimers()
    const kill = vi.fn(() => true)
    const child = fakeChild(4242)

    terminate(child, { platform: 'darwin', kill })

    vi.advanceTimersByTime(499)
    expect(kill).not.toHaveBeenCalledWith(-4242, 'SIGKILL')
    vi.advanceTimersByTime(1)
    expect(kill).toHaveBeenCalledWith(-4242, 'SIGKILL')
  })

  it('kills the child directly with SIGTERM when the pid is unknown', () => {
    const kill = vi.fn(() => true)
    const child = fakeChild(undefined)
    terminate(child, { platform: 'linux', kill })

    expect(kill).not.toHaveBeenCalled()
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
  })

  it('falls back to child.kill SIGTERM when signaling the group throws', () => {
    vi.useFakeTimers()
    const kill = vi.fn(() => {
      throw new Error('ESRCH')
    })
    const child = fakeChild(4242)

    terminate(child, { platform: 'linux', kill, graceMs: 100 })

    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')

    vi.advanceTimersByTime(1000)
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('falls back to child.kill SIGKILL when the group escalation throws', () => {
    vi.useFakeTimers()
    const kill = vi
      .fn()
      .mockImplementationOnce(() => true)
      .mockImplementationOnce(() => {
        throw new Error('ESRCH')
      })
    const child = fakeChild(4242)

    terminate(child, { platform: 'linux', kill, graceMs: 100 })
    vi.advanceTimersByTime(100)

    expect(kill).toHaveBeenNthCalledWith(1, -4242, 'SIGTERM')
    expect(kill).toHaveBeenNthCalledWith(2, -4242, 'SIGKILL')
    expect(child.kill).toHaveBeenCalledWith('SIGKILL')
  })
})
