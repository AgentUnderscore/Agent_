import { describe, expect, it, vi } from 'vitest'
import type { OpenCodePort } from '../opencode/port'
import { withBrowserSessionTeardown } from './wiring'

// Keep this test free of Electron: electron-browser imports the electron module
// at runtime, which tries to download the binary when install scripts were skipped.
vi.mock('./electron-browser', () => ({
  createBrowserService: vi.fn()
}))

describe('withBrowserSessionTeardown', () => {
  it('destroys the browser session after removeSession succeeds and delegates other calls', async () => {
    const removeSession = vi.fn(async () => undefined)
    const prompt = vi.fn(async () => undefined)
    const port = { removeSession, prompt } as unknown as OpenCodePort
    const destroy = vi.fn()
    const wrapped = withBrowserSessionTeardown(port, { destroy })

    await wrapped.removeSession('ses_1')

    expect(removeSession).toHaveBeenCalledWith('ses_1')
    expect(destroy).toHaveBeenCalledWith('ses_1')

    await wrapped.prompt('ses_1', 'hello')
    expect(prompt).toHaveBeenCalledWith('ses_1', 'hello')
  })

  it('leaves the browser session alive when removing it from the server fails', async () => {
    const removeSession = vi.fn(async () => {
      throw new Error('remove failed')
    })
    const port = { removeSession } as unknown as OpenCodePort
    const destroy = vi.fn()
    const wrapped = withBrowserSessionTeardown(port, { destroy })

    await expect(wrapped.removeSession('ses_1')).rejects.toThrow('remove failed')
    expect(destroy).not.toHaveBeenCalled()
  })
})
