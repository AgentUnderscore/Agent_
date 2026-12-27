import type { ClientMcpTool } from '@opencode/client/mcp'
import { describe, expect, it, vi } from 'vitest'
import type { BrowserState } from '../../shared/browser'
import { buildBrowserTools, type BrowserToolkit } from './bridge-tools'
import type { BrowserKit } from './kit'

const STATE: BrowserState = {
  url: 'https://example.com/',
  title: 'Example',
  loading: false,
  canGoBack: true,
  canGoForward: false,
  error: null
}

function setup(): {
  tools: ClientMcpTool[]
  source: BrowserToolkit
  primitives: { observe: ReturnType<typeof vi.fn>; act: ReturnType<typeof vi.fn>; find: ReturnType<typeof vi.fn> }
  target: { screenshot: ReturnType<typeof vi.fn> }
} {
  const primitives = {
    observe: vi.fn(async () => ({
      as: 'markdown',
      url: STATE.url,
      title: STATE.title,
      revision: 4,
      text: 'Example page [1] More'
    })),
    act: vi.fn(async (options: { action: string }) => ({ ok: true, action: options.action, delta: {} })),
    find: vi.fn(async () => ({ count: 1, total: 2, marks: [], text: '[1] button "Go"' }))
  }
  const target = {
    screenshot: vi.fn(async () => ({ png: new Uint8Array([137, 80, 78, 71]), width: 800, height: 600 }))
  }
  const source: BrowserToolkit = {
    state: () => STATE,
    navigate: vi.fn(async (url: string) => ({ ...STATE, url })),
    command: vi.fn(async () => STATE),
    kit: () => ({ primitives, target } as unknown as BrowserKit)
  }
  return { tools: buildBrowserTools(source), source, primitives, target }
}

async function call(
  tools: ClientMcpTool[],
  name: string,
  args: Record<string, unknown>
): Promise<{ content: Array<Record<string, unknown>> }> {
  const tool = tools.find((item) => item.name === name)
  if (!tool) throw new Error(`missing tool ${name}`)
  return (await tool.handler(args, { sessionID: 'ses_1' })) as unknown as {
    content: Array<Record<string, unknown>>
  }
}

async function callJSON(
  tools: ClientMcpTool[],
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const result = await call(tools, name, args)
  const part = result.content[0]
  expect(part?.type).toBe('text')
  return JSON.parse(String(part?.text))
}

describe('buildBrowserTools', () => {
  it('exposes the six browser tools', () => {
    const { tools } = setup()
    expect(tools.map((tool) => tool.name)).toEqual([
      'navigate',
      'observe',
      'act',
      'find',
      'history',
      'screenshot'
    ])
  })

  it('navigates through the browser service', async () => {
    const { tools, source } = setup()
    const state = await callJSON(tools, 'navigate', { url: 'example.org' })
    expect(source.navigate).toHaveBeenCalledWith('example.org')
    expect(state).toMatchObject({ url: 'example.org' })
  })

  it('observes with defaults and forwards component options', async () => {
    const { tools, primitives } = setup()
    const read = await callJSON(tools, 'observe', {})
    expect(primitives.observe).toHaveBeenCalledWith({})
    expect(read).toEqual({
      as: 'markdown',
      url: STATE.url,
      title: STATE.title,
      revision: 4,
      text: 'Example page [1] More'
    })

    await callJSON(tools, 'observe', {
      as: 'components',
      includeOffscreen: true,
      limit: 25,
      region: 7
    })
    expect(primitives.observe).toHaveBeenLastCalledWith({
      as: 'components',
      includeOffscreen: true,
      limit: 25,
      region: 7
    })
  })

  it('maps act arguments to the SDK options and keeps typed text exact', async () => {
    const { tools, primitives } = setup()
    const result = await callJSON(tools, 'act', {
      action: 'type',
      markId: 3,
      text: ' hello ',
      clearFirst: true,
      secret: true
    })
    expect(primitives.act).toHaveBeenCalledWith({
      action: 'type',
      markId: 3,
      text: ' hello ',
      clearFirst: true,
      secret: true
    })
    expect(result).toMatchObject({ ok: true, action: 'type' })
  })

  it('rejects unknown act actions before touching the browser', async () => {
    const { tools, primitives } = setup()
    await expect(call(tools, 'act', { action: 'delete' })).rejects.toThrow('invalid_input')
    expect(primitives.act).not.toHaveBeenCalled()
  })

  it('finds controls and runs history commands', async () => {
    const { tools, primitives, source } = setup()
    const found = await callJSON(tools, 'find', { role: 'button', name: 'Go', includeFrames: true })
    expect(primitives.find).toHaveBeenCalledWith({
      role: 'button',
      name: 'Go',
      includeFrames: true
    })
    expect(found).toEqual({ count: 1, total: 2, text: '[1] button "Go"' })

    await callJSON(tools, 'history', { action: 'back' })
    expect(source.command).toHaveBeenCalledWith('back')
    await expect(call(tools, 'history', {})).rejects.toThrow('invalid_input')
  })

  it('returns a screenshot as text metadata and a base64 image part', async () => {
    const { tools, target } = setup()
    const result = await call(tools, 'screenshot', { fullPage: true })
    expect(target.screenshot).toHaveBeenCalledWith({ fullPage: true })
    expect(JSON.parse(String(result.content[0]?.text))).toEqual({
      url: STATE.url,
      title: STATE.title,
      width: 800,
      height: 600
    })
    expect(result.content[1]).toEqual({
      type: 'image',
      data: Buffer.from([137, 80, 78, 71]).toString('base64'),
      mimeType: 'image/png'
    })
  })

  it('keeps the SDK error code on a primitive failure', async () => {
    const { tools, primitives } = setup()
    primitives.observe.mockRejectedValueOnce(
      Object.assign(new Error('Mark #9 could not be resolved.'), { code: 'STALE_REF' })
    )
    await expect(call(tools, 'observe', {})).rejects.toThrow('STALE_REF: Mark #9 could not be resolved.')
  })
})
