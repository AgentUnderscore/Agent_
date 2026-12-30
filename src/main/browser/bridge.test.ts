import { describe, expect, it, vi } from 'vitest'
import type { OpenCodePort } from '../opencode/port'
import { BrowserBridge } from './bridge'
import type { BrowserToolkit } from './bridge-tools'

const STATE = {
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  error: null,
  human: null,
  control: 'agent' as const
}

const source: BrowserToolkit = {
  state: () => STATE,
  navigate: async () => STATE,
  command: async () => STATE,
  kit: () => {
    throw new Error('not needed in the registration test')
  },
  human: {
    request: async () => ({ status: 'resolved', elapsedSeconds: 0 })
  },
  drive: async (options) => ({
    status: 'done',
    goal: options.goal,
    steps: [],
    message: 'Done.',
    durationMs: 0
  }),
  screen: async () => ({
    surface: 'browser_page',
    decision: 'disabled',
    screened: false,
    charCount: 0,
    outcomes: [],
    reviewReasons: [],
    totalLatencyMs: 0
  }),
  withActivity: async (_restore, task) => task()
}

describe('BrowserBridge', () => {
  it('registers the browser tools under the app_browser client-MCP name per directory', async () => {
    const close = vi.fn(async () => undefined)
    const clientMcp = vi.fn(async () => ({ close }))
    const port = { clientMcp } as unknown as OpenCodePort
    const bridge = new BrowserBridge(() => source, port)

    await bridge.ensure('C:/ws')

    expect(clientMcp).toHaveBeenCalledTimes(1)
    const [name, tools, directory] = clientMcp.mock.calls[0] as unknown as [
      string,
      Array<{ name: string }>,
      string
    ]
    expect(name).toBe('app_browser')
    expect(directory).toBe('C:/ws')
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

    await bridge.close()
    expect(close).toHaveBeenCalledTimes(1)
  })
})
