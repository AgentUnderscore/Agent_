import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateHandlers } from './service'

const mockUpdater = vi.hoisted(() => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  return {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    allowPrerelease: false,
    allowDowngrade: false,
    channel: null as string | null,
    checkForUpdates: vi.fn(async (): Promise<unknown> => ({})),
    quitAndInstall: vi.fn(),
    on(event: string, listener: (...args: unknown[]) => void): void {
      listeners.set(event, [...(listeners.get(event) ?? []), listener])
    },
    emit(event: string, ...args: unknown[]): void {
      for (const listener of listeners.get(event) ?? []) listener(...args)
    },
    removeAllListeners(): void {
      listeners.clear()
    }
  }
})

vi.mock('electron-updater', () => ({ autoUpdater: mockUpdater }))

import { createElectronUpdateBackend } from './backend'

function handlers(): UpdateHandlers & Record<string, ReturnType<typeof vi.fn>> {
  return {
    checking: vi.fn(),
    available: vi.fn(),
    progress: vi.fn(),
    downloaded: vi.fn(),
    notAvailable: vi.fn(),
    error: vi.fn()
  }
}

beforeEach(() => {
  mockUpdater.removeAllListeners()
  mockUpdater.checkForUpdates.mockClear()
  mockUpdater.quitAndInstall.mockClear()
})

describe('createElectronUpdateBackend', () => {
  it('enables background download and install on quit', () => {
    createElectronUpdateBackend()
    expect(mockUpdater.autoDownload).toBe(true)
    expect(mockUpdater.autoInstallOnAppQuit).toBe(true)
  })

  it('forwards updater events and install calls', async () => {
    const backend = createElectronUpdateBackend()
    const sink = handlers()
    backend.subscribe(sink)

    mockUpdater.emit('checking-for-update')
    mockUpdater.emit('update-available', { version: '0.2.0' })
    mockUpdater.emit('download-progress', { percent: 42 })
    mockUpdater.emit('update-downloaded', { version: '0.2.0' })
    mockUpdater.emit('update-not-available')
    mockUpdater.emit('error', new Error('offline'))

    expect(sink.checking).toHaveBeenCalledTimes(1)
    expect(sink.available).toHaveBeenCalledWith('0.2.0')
    expect(sink.progress).toHaveBeenCalledWith(42)
    expect(sink.downloaded).toHaveBeenCalledWith('0.2.0')
    expect(sink.notAvailable).toHaveBeenCalledTimes(1)
    expect(sink.error).toHaveBeenCalledWith('offline')

    await backend.check()
    expect(mockUpdater.checkForUpdates).toHaveBeenCalledTimes(1)
    backend.install()
    expect(mockUpdater.quitAndInstall).toHaveBeenCalledTimes(1)
  })

  it('rejects a check the updater reports as unavailable', async () => {
    mockUpdater.checkForUpdates.mockResolvedValueOnce(null)
    const backend = createElectronUpdateBackend()
    await expect(backend.check()).rejects.toThrow(/not available/)
  })

  it('drops stale events and keeps auto-install off after a channel change', async () => {
    const backend = createElectronUpdateBackend()
    const sink = handlers()
    backend.subscribe(sink)
    backend.setChannel('stable')
    await backend.check()

    mockUpdater.emit('checking-for-update')
    mockUpdater.emit('update-available', { version: '0.2.0' })
    mockUpdater.emit('download-progress', { percent: 42 })
    expect(sink.checking).toHaveBeenCalledTimes(1)
    expect(sink.available).toHaveBeenCalledWith('0.2.0')
    expect(sink.progress).toHaveBeenCalledWith(42)

    backend.setChannel('prerelease')
    expect(mockUpdater.autoInstallOnAppQuit).toBe(false)
    mockUpdater.emit('download-progress', { percent: 80 })
    mockUpdater.emit('update-downloaded', { version: '0.2.0' })
    expect(sink.progress).toHaveBeenCalledTimes(1)
    expect(sink.progress).toHaveBeenLastCalledWith(42)
    expect(sink.downloaded).not.toHaveBeenCalled()
    expect(mockUpdater.autoInstallOnAppQuit).toBe(false)

    await backend.check()
    mockUpdater.emit('update-available', { version: '0.3.0-beta.1' })
    mockUpdater.emit('download-progress', { percent: 50 })
    mockUpdater.emit('update-downloaded', { version: '0.3.0-beta.1' })
    expect(sink.available).toHaveBeenLastCalledWith('0.3.0-beta.1')
    expect(sink.progress).toHaveBeenLastCalledWith(50)
    expect(sink.downloaded).toHaveBeenCalledWith('0.3.0-beta.1')
    expect(mockUpdater.autoInstallOnAppQuit).toBe(true)
  })

  it('maps stable and prerelease channels onto electron-updater settings', () => {
    const backend = createElectronUpdateBackend()

    backend.setChannel('stable')
    expect(mockUpdater.channel).toBe('latest')
    expect(mockUpdater.allowPrerelease).toBe(false)
    expect(mockUpdater.allowDowngrade).toBe(false)

    backend.setChannel('prerelease')
    expect(mockUpdater.channel).toBe('beta')
    expect(mockUpdater.allowPrerelease).toBe(true)
    expect(mockUpdater.allowDowngrade).toBe(false)
  })
})
