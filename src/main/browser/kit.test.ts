import { beforeEach, describe, expect, it, vi } from 'vitest'

const wheelScroll = vi.fn<(deltaY: number) => Promise<string>>()
const evaluate = vi.fn<(script: string) => Promise<unknown>>()

vi.mock('@hyperbolictonic/hypagon-electron', () => ({
  ElectronTarget: class {
    constructor(
      public webContents: unknown,
      public options: unknown
    ) {}
  }
}))

vi.mock('@hyperbolictonic/hypagon-stealth', () => ({
  createHumanizedBrowserTools: () => ({
    host: { scrollBy: wheelScroll, evaluate },
    primitives: {},
    input: {}
  })
}))

vi.mock('@hyperbolictonic/hypagon-agent', () => ({
  detectSensitiveGate: () => null
}))

vi.mock('@hyperbolictonic/hypagon-browser', () => ({
  PrimitiveError: class extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message)
    }
  }
}))

import { createBrowserKit, type BrowserKit } from './kit'

const handle = { webContents: {} } as never

function build(pageVisible?: () => boolean): BrowserKit {
  return createBrowserKit(handle, {
    windowFocused: () => true,
    appVersion: '0.0.0-test',
    pageVisible
  })
}

beforeEach(() => {
  wheelScroll.mockReset().mockResolvedValue('wheel')
  evaluate.mockReset().mockResolvedValue(undefined)
})

describe('createBrowserKit scrollBy', () => {
  it('uses the humanised wheel while the page view is visible', async () => {
    const kit = build(() => true)
    await expect(kit.host.scrollBy!(320)).resolves.toBe('wheel')
    expect(wheelScroll).toHaveBeenCalledWith(320)
    expect(evaluate).not.toHaveBeenCalled()
  })

  it('falls back to window.scrollBy while the page view is hidden', async () => {
    const kit = build(() => false)
    await expect(kit.host.scrollBy!(-400)).resolves.toBe('Scrolled up 400px')
    expect(evaluate).toHaveBeenCalledWith("window.scrollBy({ top: -400, left: 0, behavior: 'instant' })")
    expect(wheelScroll).not.toHaveBeenCalled()
  })

  it('rejects a non-finite or zero delta before touching the page', async () => {
    const kit = build(() => false)
    await expect(kit.host.scrollBy!(0)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(kit.host.scrollBy!(Number.NaN)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(evaluate).not.toHaveBeenCalled()
    expect(wheelScroll).not.toHaveBeenCalled()
  })
})
