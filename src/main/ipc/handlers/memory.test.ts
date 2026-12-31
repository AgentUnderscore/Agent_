import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_GLOBAL_SCOPE_ID } from '../../../shared/memory'
import type { MemorySettingsSaveResult, MemorySettingsState } from '../../../shared/memory-settings'
import type { Services } from '../../composition'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn((channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => {
      electron.handlers.set(channel, handler)
    })
  }
}))

const { registerMemoryHandlers } = await import('./memory')

const state: MemorySettingsState = {
  settings: {
    endpoint: 'https://example.test/v1/embeddings',
    model: 'embed-model',
    dimensions: 4,
    batchSize: 8,
    embeddingsEnabled: true
  },
  apiKeyConfigured: true,
  keySource: 'stored',
  fingerprint: 'fp',
  activeIndex: null,
  rebuildPending: false,
  recordCount: 0,
  embeddingCount: 0,
  jobs: { pending: 0, failing: 0 },
  lexicalBackend: 'fts5',
  vectorBackend: 'sqlite-vec',
  status: 'ready',
  degradedReason: null
}

function setup(): {
  forget: ReturnType<typeof vi.fn>
  getSettings: ReturnType<typeof vi.fn>
  saveSettings: ReturnType<typeof vi.fn>
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  const forget = vi.fn(async () => true)
  const getSettings = vi.fn(async () => state)
  const saveSettings = vi.fn(async (): Promise<MemorySettingsSaveResult> => ({
    saved: true,
    state
  }))
  registerMemoryHandlers({
    memory: { forget },
    memorySettings: { getSettings, saveSettings }
  } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return { forget, getSettings, saveSettings, invoke }
}

beforeEach(() => {
  electron.handlers.clear()
})

describe('registerMemoryHandlers', () => {
  it('registers forget plus memory settings read/save channels', () => {
    setup()
    expect([...electron.handlers.keys()].sort()).toEqual([
      'memory:forget',
      'memory:getSettings',
      'memory:saveSettings'
    ])
  })

  it('forgets as the local user and returns the deleted flag', async () => {
    const { forget, invoke } = setup()
    await expect(invoke('memory:forget', { id: '  rec-1  ' })).resolves.toBe(true)
    expect(forget).toHaveBeenCalledWith('rec-1', {
      principal: { kind: 'user', id: 'local' },
      globalScopeId: DEFAULT_GLOBAL_SCOPE_ID,
      origin: 'ui'
    })
  })

  it('rejects invalid forget input before touching the service', () => {
    const { forget, invoke } = setup()
    expect(() => invoke('memory:forget', { id: '   ' })).toThrow()
    expect(() => invoke('memory:forget', {})).toThrow()
    expect(forget).not.toHaveBeenCalled()
  })

  it('reads and saves memory settings with validated input', async () => {
    const { getSettings, saveSettings, invoke } = setup()
    await expect(invoke('memory:getSettings')).resolves.toBe(state)
    expect(getSettings).toHaveBeenCalledTimes(1)
    const input = {
      settings: state.settings,
      apiKey: 'write-only-key',
      confirmRebuild: true,
      extra: 'ignored'
    }
    await expect(invoke('memory:saveSettings', input)).resolves.toEqual({ saved: true, state })
    expect(saveSettings).toHaveBeenCalledWith({
      settings: state.settings,
      apiKey: 'write-only-key',
      confirmRebuild: true
    })
  })

  it('rejects invalid memory settings input before calling the service', () => {
    const { saveSettings, invoke } = setup()
    expect(() =>
      invoke('memory:saveSettings', { settings: { ...state.settings, dimensions: 0 } })
    ).toThrow()
    expect(() =>
      invoke('memory:saveSettings', { apiKey: 'x', clearApiKey: true })
    ).toThrow()
    expect(saveSettings).not.toHaveBeenCalled()
  })
})
