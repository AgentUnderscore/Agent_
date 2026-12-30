import type { ClientMcpTool } from '@opencode/client/mcp'
import { describe, expect, it, vi } from 'vitest'
import type { BrowserState } from '../../shared/browser'
import type { ScreenVerdict } from '../screen/contracts'
import { SCREEN_REVIEW_NOTE, SCREEN_UNSCREENED_NOTE } from '../screen/report'
import { buildBrowserTools, type BrowserToolkit } from './bridge-tools'
import type { BrowserKit } from './kit'
import type { BrowserScreen } from './screen'

vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: () => ({
      getSize: () => ({ width: 1280, height: 720 }),
      resize: () => ({ toJPEG: () => Buffer.from([255, 216, 255]) }),
      toJPEG: () => Buffer.from([255, 216, 255])
    })
  }
}))

const STATE: BrowserState = {
  url: 'https://example.com/',
  title: 'Example',
  loading: false,
  canGoBack: true,
  canGoForward: false,
  error: null,
  human: null,
  control: 'agent'
}

const MARK = {
  id: 1,
  tag: 'BUTTON',
  role: 'button',
  text: 'Create account',
  actions: ['click'],
  rect: { x: 10, y: 20, width: 100, height: 30 },
  center: { x: 60, y: 35 }
}

const SELECT_MARK = {
  id: 4,
  tag: 'SELECT',
  role: 'combobox',
  text: 'Country',
  value: 'US',
  actions: ['select'],
  options: [
    { index: 1, label: 'United States', value: 'US', selected: true },
    { index: 2, label: 'Canada', value: 'CA', disabled: true }
  ],
  rect: { x: 10, y: 60, width: 160, height: 30 },
  center: { x: 90, y: 75 }
}

function setup(options: { screen?: BrowserScreen; state?: Partial<BrowserState> } = {}): {
  tools: ClientMcpTool[]
  source: BrowserToolkit
  primitives: {
    observe: ReturnType<typeof vi.fn>
    act: ReturnType<typeof vi.fn>
    find: ReturnType<typeof vi.fn>
  }
  host: {
    injectMarks: ReturnType<typeof vi.fn>
    removeMarks: ReturnType<typeof vi.fn>
    pressKey: ReturnType<typeof vi.fn>
    evaluate: ReturnType<typeof vi.fn>
    snapshotRenderedPage: ReturnType<typeof vi.fn>
    harvest: ReturnType<typeof vi.fn>
  }
  target: { screenshot: ReturnType<typeof vi.fn> }
  human: { request: ReturnType<typeof vi.fn> }
  drive: ReturnType<typeof vi.fn>
  withActivity: ReturnType<typeof vi.fn>
} {
  const primitives = {
    observe: vi.fn(async () => ({
      as: 'markdown',
      url: STATE.url,
      title: STATE.title,
      revision: 4,
      text: 'Example page [1] More'
    })),
    act: vi.fn(async (options: { action: string }) => ({
      ok: true,
      action: options.action,
      delta: {}
    })),
    find: vi.fn(async () => ({ count: 1, total: 2, marks: [], text: '[1] button "Go"' }))
  }
  const host = {
    injectMarks: vi.fn(async () => [MARK]),
    removeMarks: vi.fn(async () => undefined),
    pressKey: vi.fn(async (key: string) => `Pressed key: ${key}`),
    evaluate: vi.fn(async (script: string) =>
      script.includes('cloneNode') ? '<body>rendered</body>' : { title: 'Example' }
    ),
    snapshotRenderedPage: vi.fn(async () => ({ content: 'button "Go"', stats: { nodeCount: 1 } })),
    harvest: vi.fn(async () => ({ content: '# Example' }))
  }
  const target = {
    screenshot: vi.fn(async () => ({
      png: new Uint8Array([137, 80, 78, 71]),
      width: 800,
      height: 600
    }))
  }
  const human = {
    request: vi.fn(async () => ({
      status: 'resolved' as const,
      elapsedSeconds: 3,
      notes: 'User confirmed in the browser panel.'
    }))
  }
  const drive = vi.fn(async (options: { goal: string }) => ({
    status: 'done' as const,
    goal: options.goal,
    steps: [],
    message: 'Goal already satisfied.',
    durationMs: 2
  }))
  const withActivity = vi.fn(async <T>(_restore: boolean, task: () => T | Promise<T>) => task())
  const state: BrowserState = { ...STATE, ...options.state }
  const source: BrowserToolkit = {
    state: () => state,
    navigate: vi.fn(async (url: string) => ({ ...state, url })),
    command: vi.fn(async () => state),
    kit: () => ({ primitives, host, target }) as unknown as BrowserKit,
    human,
    drive,
    screen:
      options.screen ??
      (async () => ({
        surface: 'browser_page',
        decision: 'disabled',
        screened: false,
        charCount: 0,
        outcomes: [],
        reviewReasons: [],
        totalLatencyMs: 0
      })),
    withActivity: withActivity as BrowserToolkit['withActivity']
  }
  return {
    tools: buildBrowserTools(() => source),
    source,
    primitives,
    host,
    target,
    human,
    drive,
    withActivity
  }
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
  it('exposes the eleven browser tools in tier order', () => {
    const { tools } = setup()
    expect(tools.map((tool) => tool.name)).toEqual([
      'navigate',
      'observe',
      'act',
      'find',
      'drive',
      'history',
      'screenshot',
      'snapshot',
      'press_key',
      'evaluate_javascript',
      'request_human'
    ])
  })

  it('prefixes tiered tool descriptions and leaves history untiered', () => {
    const { tools } = setup()
    const description = (name: string): string =>
      tools.find((tool) => tool.name === name)?.description ?? ''
    expect(description('navigate')).toMatch(/^\[TIER 1 · prefer\] /)
    expect(description('observe')).toMatch(/^\[TIER 1 · prefer\] /)
    expect(description('act')).toMatch(/^\[TIER 1 · prefer\] /)
    expect(description('find')).toMatch(/^\[TIER 1 · prefer\] /)
    expect(description('drive')).toMatch(/^\[TIER 1 · prefer\] /)
    expect(description('screenshot')).toMatch(/^\[TIER 2 · fallback\] /)
    expect(description('snapshot')).toMatch(/^\[TIER 2 · fallback\] /)
    expect(description('press_key')).toMatch(/^\[TIER 2 · fallback\] /)
    expect(description('evaluate_javascript')).toMatch(/^\[TIER 3 · use deliberately\] /)
    expect(description('history')).not.toMatch(/^\[TIER/)
    expect(description('request_human')).not.toMatch(/^\[TIER/)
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

  it('maps select, scroll, sealed-token and offscreen act options', async () => {
    const { tools, primitives } = setup()
    await callJSON(tools, 'act', { action: 'select', markId: 4, value: 'CA' })
    expect(primitives.act).toHaveBeenLastCalledWith({ action: 'select', markId: 4, value: 'CA' })

    await callJSON(tools, 'act', { action: 'scroll', deltaY: -400 })
    expect(primitives.act).toHaveBeenLastCalledWith({ action: 'scroll', deltaY: -400 })

    await callJSON(tools, 'act', {
      action: 'click',
      sealedToken: 'sealed_abc',
      targetExact: true,
      includeOffscreen: true
    })
    expect(primitives.act).toHaveBeenLastCalledWith({
      action: 'click',
      sealedToken: 'sealed_abc',
      targetExact: true,
      includeOffscreen: true
    })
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

  it('returns a plain screenshot as text metadata and a base64 PNG part', async () => {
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

  it('captures a Set-of-Marks screenshot, then removes the badges', async () => {
    const { tools, host, target } = setup()
    const result = await call(tools, 'screenshot', { marks: true, includeOffscreen: true })
    expect(host.injectMarks).toHaveBeenCalledWith({ includeOffscreen: true })
    expect(target.screenshot).toHaveBeenCalledWith({ fullPage: false })
    expect(host.removeMarks).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(result.content[0]?.text))).toMatchObject({
      url: STATE.url,
      title: STATE.title,
      detail: 'full',
      count: 1,
      marks: [{ id: 1, tag: 'BUTTON', role: 'button', text: 'Create account' }],
      marksText: '[#1] <BUTTON role=button> "Create account"'
    })
    expect(result.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png' })
  })

  it('includes native select options in marks rows and the marks table', async () => {
    const { tools, host } = setup()
    host.injectMarks.mockResolvedValueOnce([SELECT_MARK])
    const result = await call(tools, 'screenshot', { marks: true, detail: 'markdown' })
    const payload = JSON.parse(String(result.content[0]?.text))
    expect(payload.marksText).toBe(
      '[#4] <SELECT role=combobox> "Country" {value="US"} options=[1:United States (selected), 2:Canada (disabled)]'
    )
    expect(payload.marks).toEqual([
      {
        id: 4,
        tag: 'SELECT',
        role: 'combobox',
        text: 'Country',
        value: 'US',
        actions: ['select'],
        options: SELECT_MARK.options
      }
    ])
  })

  it('returns a marks-only table without taking an image for detail=markdown', async () => {
    const { tools, host, target } = setup()
    const result = await call(tools, 'screenshot', { marks: true, detail: 'markdown' })
    expect(target.screenshot).not.toHaveBeenCalled()
    expect(host.removeMarks).toHaveBeenCalledTimes(1)
    expect(result.content).toHaveLength(1)
    expect(JSON.parse(String(result.content[0]?.text))).toMatchObject({
      detail: 'markdown',
      count: 1,
      marksText: '[#1] <BUTTON role=button> "Create account"'
    })
  })

  it('encodes detail=economy as a JPEG image part', async () => {
    const { tools } = setup()
    const result = await call(tools, 'screenshot', { marks: true, detail: 'economy' })
    expect(result.content[1]).toEqual({
      type: 'image',
      data: Buffer.from([255, 216, 255]).toString('base64'),
      mimeType: 'image/jpeg'
    })
  })

  it('rejects marks together with fullPage', async () => {
    const { tools, host } = setup()
    await expect(call(tools, 'screenshot', { marks: true, fullPage: true })).rejects.toThrow(
      'invalid_input'
    )
    expect(host.injectMarks).not.toHaveBeenCalled()
  })

  it('snapshots rendered content in each format', async () => {
    const { tools, host } = setup()
    const ax = await callJSON(tools, 'snapshot', { waitUntilIdleMs: 0 })
    expect(host.snapshotRenderedPage).toHaveBeenCalledWith({ format: 'ax_tree' })
    expect(ax).toEqual({
      format: 'ax_tree',
      url: STATE.url,
      title: STATE.title,
      content: 'button "Go"'
    })

    const markdown = await callJSON(tools, 'snapshot', {
      format: 'markdown',
      waitUntilIdleMs: 0
    })
    expect(host.harvest).toHaveBeenCalledWith({ includeMarks: false, includeOffscreen: false })
    expect(markdown).toMatchObject({ format: 'markdown', content: '# Example' })

    const html = await callJSON(tools, 'snapshot', {
      format: 'html',
      waitUntilIdleMs: 0,
      pierceShadowDom: false
    })
    expect(String(host.evaluate.mock.calls[0]?.[0])).toContain('cloneNode')
    expect(html).toMatchObject({ format: 'html', content: '<body>rendered</body>' })
  })

  it('presses one key and returns the SDK result', async () => {
    const { tools, host } = setup()
    const result = await callJSON(tools, 'press_key', { key: 'Tab' })
    expect(host.pressKey).toHaveBeenCalledWith('Tab')
    expect(result).toEqual({ result: 'Pressed key: Tab' })
    await expect(call(tools, 'press_key', {})).rejects.toThrow('invalid_input')
  })

  it('evaluates JavaScript in the page and JSON-serializes the result', async () => {
    const { tools, host } = setup()
    const result = await callJSON(tools, 'evaluate_javascript', { script: 'document.title' })
    expect(host.evaluate).toHaveBeenCalledWith('document.title')
    expect(result).toEqual({ result: { title: 'Example' } })
    await expect(call(tools, 'evaluate_javascript', {})).rejects.toThrow('invalid_input')
  })

  it('requests a human with the current URL and returns the resolution', async () => {
    const { tools, human } = setup()
    const result = await callJSON(tools, 'request_human', {
      reason: 'Please solve the CAPTCHA',
      timeoutSeconds: 60,
      bringToFront: false
    })
    expect(human.request).toHaveBeenCalledWith(
      { reason: 'Please solve the CAPTCHA', timeoutSeconds: 60, bringToFront: false },
      STATE.url
    )
    expect(result).toEqual({
      status: 'resolved',
      elapsedSeconds: 3,
      notes: 'User confirmed in the browser panel.'
    })
    await expect(call(tools, 'request_human', {})).rejects.toThrow('invalid_input')
    await expect(
      call(tools, 'request_human', { reason: 'help', timeoutSeconds: 2 })
    ).rejects.toThrow('invalid_input')
  })

  it('runs browser_drive with values and budgets and returns the transcript', async () => {
    const { tools, drive } = setup()
    const result = await callJSON(tools, 'drive', {
      goal: 'Sign in',
      values: { Email: 'a@b.test' },
      maxSteps: 5,
      threshold: 0.6,
      dryRun: true
    })
    expect(drive).toHaveBeenCalledWith({
      goal: 'Sign in',
      values: { Email: 'a@b.test' },
      maxSteps: 5,
      threshold: 0.6,
      dryRun: true
    })
    expect(result).toEqual({
      status: 'done',
      goal: 'Sign in',
      steps: [],
      message: 'Goal already satisfied.',
      durationMs: 2
    })
    await expect(call(tools, 'drive', {})).rejects.toThrow('invalid_input')
    await expect(call(tools, 'drive', { goal: 'x', values: { Email: 1 } })).rejects.toThrow(
      'invalid_input'
    )
  })

  it('attaches the screen report to content replies and passes URL and text', async () => {
    const verdict: ScreenVerdict = {
      surface: 'browser_page',
      decision: 'review',
      screened: true,
      charCount: 27,
      outcomes: [
        {
          detector: 'deterministic',
          status: 'screened',
          latencyMs: 0.1,
          scores: { maxConfidence: 0.9 },
          findings: [
            {
              detector: 'deterministic',
              ruleId: 'P1',
              category: 'Instruction Override',
              severity: 'high',
              confidence: 0.9,
              message: 'Matched Instruction Override pattern'
            }
          ]
        }
      ],
      reviewReasons: ['deterministic:P1'],
      totalLatencyMs: 1
    }
    const screen = vi.fn(async () => verdict)
    const { tools } = setup({ screen })
    const result = await callJSON(tools, 'observe', {})
    expect(screen).toHaveBeenCalledWith({
      surface: 'browser_page',
      source: STATE.url,
      text: `${STATE.title}\nExample page [1] More`
    })
    expect(result).toMatchObject({
      screen: {
        decision: 'review',
        screened: true,
        findings: [{ ruleId: 'P1', category: 'Instruction Override' }],
        note: SCREEN_REVIEW_NOTE
      }
    })

    await callJSON(tools, 'evaluate_javascript', { script: 'document.title' })
    expect(screen).toHaveBeenLastCalledWith({
      surface: 'browser_page',
      source: STATE.url,
      text: JSON.stringify({ title: 'Example' })
    })

    const marks = await call(tools, 'screenshot', { marks: true, detail: 'markdown' })
    const payload = JSON.parse(String(marks.content[0]?.text))
    expect(payload.screen.decision).toBe('review')
    expect(screen).toHaveBeenLastCalledWith(
      expect.objectContaining({
        surface: 'browser_page',
        text: expect.stringContaining('Create account')
      })
    )
  })

  it('keeps the tool reply when screening fails and marks it unscreened', async () => {
    const screen = vi.fn(async () => {
      throw new Error('screen unavailable')
    })
    const { tools } = setup({ screen })
    const result = await callJSON(tools, 'observe', {})
    expect(result).toMatchObject({
      text: 'Example page [1] More',
      screen: { decision: 'unscreened', screened: false, note: SCREEN_UNSCREENED_NOTE }
    })
  })

  it('reports unscreened instead of omitting the screen when a toolkit lacks one', async () => {
    const { tools, source } = setup()
    ;(source as { screen?: unknown }).screen = undefined
    const result = await callJSON(tools, 'observe', {})
    expect(result).toMatchObject({
      screen: { decision: 'unscreened', screened: false, note: SCREEN_UNSCREENED_NOTE }
    })
  })

  it('omits the screen report when screening is disabled in settings', async () => {
    const disabled: ScreenVerdict = {
      surface: 'browser_page',
      decision: 'disabled',
      screened: false,
      charCount: 0,
      outcomes: [],
      reviewReasons: [],
      totalLatencyMs: 0
    }
    const { tools } = setup({ screen: async () => disabled })
    const result = await callJSON(tools, 'observe', {})
    expect(result).toEqual({
      as: 'markdown',
      url: STATE.url,
      title: STATE.title,
      revision: 4,
      text: 'Example page [1] More'
    })
  })

  it('resolves the toolkit for the calling session id', async () => {
    const first = setup()
    const second = setup()
    const tools = buildBrowserTools((sessionID) =>
      sessionID === 'ses_b' ? second.source : first.source
    )

    await call(tools, 'navigate', { url: 'example.org' })

    expect(first.source.navigate).toHaveBeenCalledWith('example.org')
    expect(second.source.navigate).not.toHaveBeenCalled()

    const tool = tools.find((item) => item.name === 'navigate')
    await tool?.handler({ url: 'example.net' }, { sessionID: 'ses_b' })
    expect(second.source.navigate).toHaveBeenCalledWith('example.net')
  })

  it('blocks every agent tool while the user has explicitly taken over', async () => {
    const { tools, source, primitives, human, drive } = setup({ state: { control: 'user' } })

    for (const name of tools.map((item) => item.name)) {
      await expect(call(tools, name, { action: 'click' })).rejects.toThrow('human_control')
    }
    expect(source.navigate).not.toHaveBeenCalled()
    expect(source.command).not.toHaveBeenCalled()
    expect(primitives.observe).not.toHaveBeenCalled()
    expect(primitives.act).not.toHaveBeenCalled()
    expect(human.request).not.toHaveBeenCalled()
    expect(drive).not.toHaveBeenCalled()
  })

  it('marks tool calls in flight and skips waking a sleeping view only for navigate', async () => {
    const { tools, withActivity } = setup()
    await callJSON(tools, 'navigate', { url: 'example.org' })
    expect(withActivity).toHaveBeenNthCalledWith(1, false, expect.any(Function))
    await callJSON(tools, 'observe', {})
    expect(withActivity).toHaveBeenNthCalledWith(2, true, expect.any(Function))
  })

  it('keeps the SDK error code on a primitive failure', async () => {
    const { tools, primitives } = setup()
    primitives.observe.mockRejectedValueOnce(
      Object.assign(new Error('Mark #9 could not be resolved.'), { code: 'STALE_REF' })
    )
    await expect(call(tools, 'observe', {})).rejects.toThrow(
      'STALE_REF: Mark #9 could not be resolved.'
    )
  })
})
