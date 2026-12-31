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
  listCandidates: ReturnType<typeof vi.fn>
  promoteCandidate: ReturnType<typeof vi.fn>
  archiveCandidate: ReturnType<typeof vi.fn>
  getSettings: ReturnType<typeof vi.fn>
  saveSettings: ReturnType<typeof vi.fn>
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  const forget = vi.fn(async () => true)
  const listCandidates = vi.fn(async () => [])
  const promoteCandidate = vi.fn(async (id: string) => ({ id, status: 'active' }))
  const archiveCandidate = vi.fn(async (id: string) => ({ id, status: 'archived' }))
  const getSettings = vi.fn(async () => state)
  const saveSettings = vi.fn(async (): Promise<MemorySettingsSaveResult> => ({
    saved: true,
    state
  }))
  registerMemoryHandlers({
    memory: { forget },
    memoryLearning: { listCandidates, promoteCandidate, archiveCandidate },
    memorySettings: { getSettings, saveSettings }
  } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return {
    forget,
    listCandidates,
    promoteCandidate,
    archiveCandidate,
    getSettings,
    saveSettings,
    invoke
  }
}

beforeEach(() => {
  electron.handlers.clear()
})

describe('registerMemoryHandlers', () => {
  it('registers forget, candidate review and memory settings read/save channels', () => {
    setup()
    expect([...electron.handlers.keys()].sort()).toEqual([
      'memory:archive',
      'memory:forget',
      'memory:getSettings',
      'memory:listCandidates',
      'memory:promote',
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

  it('lists candidates as the local user with optional limit validation', async () => {
    const { listCandidates, invoke } = setup()
    const uiContext = {
      principal: { kind: 'user', id: 'local' },
      globalScopeId: DEFAULT_GLOBAL_SCOPE_ID,
      origin: 'ui'
    }
    await expect(invoke('memory:listCandidates')).resolves.toEqual([])
    expect(listCandidates).toHaveBeenCalledWith(uiContext, {})
    await expect(invoke('memory:listCandidates', { limit: 25 })).resolves.toEqual([])
    expect(listCandidates).toHaveBeenLastCalledWith(uiContext, { limit: 25 })
    expect(() => invoke('memory:listCandidates', { limit: 0 })).toThrow()
    expect(() => invoke('memory:listCandidates', { limit: 201 })).toThrow()
    expect(listCandidates).toHaveBeenCalledTimes(2)
  })

  it('promotes and archives candidates as the local user with validated ids', async () => {
    const { promoteCandidate, archiveCandidate, invoke } = setup()
    const uiContext = {
      principal: { kind: 'user', id: 'local' },
      globalScopeId: DEFAULT_GLOBAL_SCOPE_ID,
      origin: 'ui'
    }
    await expect(invoke('memory:promote', { id: '  rec-1  ' })).resolves.toEqual({
      id: 'rec-1',
      status: 'active'
    })
    expect(promoteCandidate).toHaveBeenCalledWith('rec-1', uiContext)
    await expect(invoke('memory:archive', { id: 'rec-2' })).resolves.toEqual({
      id: 'rec-2',
      status: 'archived'
    })
    expect(archiveCandidate).toHaveBeenCalledWith('rec-2', uiContext)
    promoteCandidate.mockRejectedValueOnce(new Error('Memory candidate is no longer awaiting review'))
    await expect(invoke('memory:promote', { id: 'rec-3' })).rejects.toThrow(
      /no longer awaiting review/
    )
    expect(() => invoke('memory:promote', { id: '  ' })).toThrow()
    expect(() => invoke('memory:archive', {})).toThrow()
    expect(promoteCandidate).toHaveBeenCalledTimes(2)
    expect(archiveCandidate).toHaveBeenCalledTimes(1)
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
    expect(() => invoke('memory:saveSettings', { apiKey: 'x', clearApiKey: true })).toThrow()
    expect(saveSettings).not.toHaveBeenCalled()
  })
})
