import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StorageInfo, StorageTargetInspection } from '../../../shared/storage-settings'
import type { Services } from '../../composition'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  relaunch: vi.fn(),
  quit: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
      electron.handlers.set(channel, handler)
    })
  },
  app: { relaunch: electron.relaunch, quit: electron.quit }
}))

const { registerStorageHandlers } = await import('./storage')

const info: StorageInfo = {
  current: 'C:\\data',
  defaultRoot: 'C:\\userData',
  source: 'bootstrap',
  pendingMove: null
}

const inspection: StorageTargetInspection = {
  target: 'C:\\target',
  exists: true,
  hasAppData: true,
  entries: ['settings.json']
}

function setup(): {
  storage: {
    info: ReturnType<typeof vi.fn>
    inspectTarget: ReturnType<typeof vi.fn>
    requestMove: ReturnType<typeof vi.fn>
    cancelMove: ReturnType<typeof vi.fn>
  }
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  const storage = {
    info: vi.fn(() => info),
    inspectTarget: vi.fn(() => inspection),
    requestMove: vi.fn(() => info),
    cancelMove: vi.fn(() => info)
  }
  registerStorageHandlers({ storage } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return { storage, invoke }
}

beforeEach(() => {
  electron.handlers.clear()
  electron.relaunch.mockReset()
  electron.quit.mockReset()
})

describe('registerStorageHandlers', () => {
  it('registers info, inspect, request, cancel and restart channels', () => {
    setup()
    expect([...electron.handlers.keys()].sort()).toEqual([
      'storage:cancelMove',
      'storage:info',
      'storage:inspectTarget',
      'storage:requestMove',
      'storage:restart'
    ])
  })

  it('delegates info, inspect, request and cancel to the storage service', () => {
    const { invoke, storage } = setup()
    expect(invoke('storage:info')).toBe(info)
    expect(invoke('storage:inspectTarget', { target: '  C:\\target  ' })).toBe(inspection)
    expect(storage.inspectTarget).toHaveBeenCalledWith('C:\\target')
    expect(
      invoke('storage:requestMove', {
        target: 'C:\\target',
        existingChoice: 'start-fresh',
        extra: true
      })
    ).toBe(info)
    expect(storage.requestMove).toHaveBeenCalledWith({
      target: 'C:\\target',
      existingChoice: 'start-fresh'
    })
    expect(invoke('storage:cancelMove')).toBe(info)
    expect(storage.cancelMove).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid inspect and request inputs before calling the service', () => {
    const { invoke, storage } = setup()
    expect(() => invoke('storage:inspectTarget', { target: '  ' })).toThrow()
    expect(() =>
      invoke('storage:requestMove', { target: 'C:\\target', existingChoice: 'delete' })
    ).toThrow()
    expect(storage.inspectTarget).not.toHaveBeenCalled()
    expect(storage.requestMove).not.toHaveBeenCalled()
  })

  it('relaunches and then quits the app', async () => {
    const { invoke } = setup()
    invoke('storage:restart')
    expect(electron.relaunch).toHaveBeenCalledTimes(1)
    expect(electron.quit).not.toHaveBeenCalled()
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(electron.quit).toHaveBeenCalledTimes(1)
  })
})
