import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSurfaceSubmitter, type A2uiActionSubmitter } from './a2ui-action-transport'
import type { A2uiActionRequest } from './a2ui-action-queue'

function request(patch: Partial<A2uiActionRequest> = {}): A2uiActionRequest {
  return {
    id: 'a2a_fixed',
    sessionID: 'ses_1',
    surfaceId: 'demo',
    action: 'answer',
    context: { choice: 'focused' },
    ...patch
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createSurfaceSubmitter', () => {
  it('uses the structured channel when preload exposes it', async () => {
    const submit = vi.fn(async () => ({}))
    vi.stubGlobal('window', { api: { a2uiSubmitAction: submit } })
    const fallback = vi.fn(async () => {})
    const sender = createSurfaceSubmitter(fallback)

    await sender(request({ sourceComponentId: 'send', timestamp: '2026-12-27T10:00:00.000Z' }))

    expect(fallback).not.toHaveBeenCalled()
    expect(submit).toHaveBeenCalledWith({
      id: 'a2a_fixed',
      sessionID: 'ses_1',
      surfaceId: 'demo',
      action: 'answer',
      context: { choice: 'focused' },
      sourceComponentId: 'send',
      timestamp: '2026-12-27T10:00:00.000Z'
    })
  })

  it('falls back to the prompt queue when the channel is missing', async () => {
    vi.stubGlobal('window', { api: {} })
    const fallback = vi.fn(async () => {})
    const sender = createSurfaceSubmitter(fallback)

    await sender(request())

    expect(fallback).toHaveBeenCalledWith(
      'ses_1',
      '[A2UI action] {"surfaceId":"demo","action":"answer","context":{"choice":"focused"}}'
    )
  })

  it('falls back to the prompt queue when the channel has no handler', async () => {
    vi.stubGlobal('window', {
      api: {
        a2uiSubmitAction: vi.fn(async () => {
          throw new Error("Error invoking remote method 'a2ui:submitAction': No handler registered")
        })
      }
    })
    const fallback = vi.fn(async () => {})
    const sender = createSurfaceSubmitter(fallback)

    await sender(request())

    expect(fallback).toHaveBeenCalledTimes(1)
  })

  it('does not fall back on a real send failure', async () => {
    vi.stubGlobal('window', {
      api: {
        a2uiSubmitAction: vi.fn(async () => {
          throw new Error('session offline')
        })
      }
    })
    const fallback = vi.fn(async () => {})
    const sender: A2uiActionSubmitter = createSurfaceSubmitter(fallback)

    await expect(sender(request())).rejects.toThrow('session offline')
    expect(fallback).not.toHaveBeenCalled()
  })
})
