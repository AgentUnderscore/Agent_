import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_GLOBAL_SCOPE_ID } from '../../../shared/memory'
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

function setup(): {
  forget: ReturnType<typeof vi.fn>
  invoke: (channel: string, ...args: unknown[]) => unknown
} {
  const forget = vi.fn(async () => true)
  registerMemoryHandlers({ memory: { forget } } as unknown as Services)
  const invoke = (channel: string, ...args: unknown[]): unknown => {
    const handler = electron.handlers.get(channel)
    if (!handler) throw new Error(`No handler registered for ${channel}`)
    return handler({}, ...args)
  }
  return { forget, invoke }
}

beforeEach(() => {
  electron.handlers.clear()
})

describe('registerMemoryHandlers', () => {
  it('registers only the user-only forget channel', () => {
    setup()
    expect([...electron.handlers.keys()]).toEqual(['memory:forget'])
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
})
