import type { ClientMcpTool } from '@opencode/client/mcp'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { A2UI_CATALOG_ID, A2UI_COMPONENT_NAMES, A2UI_MAX_INPUT_CHARS } from '../../shared/a2ui'
import type { OpenCodePort } from '../opencode/port'
import { A2uiBridge } from './bridge'
import { buildA2uiTools } from './bridge-tools'
import type { A2uiChooser } from './choose'

const ROOT = resolve('ws')

const VALID = {
  title: 'Demo',
  messages: [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'demo',
        catalogId: A2UI_CATALOG_ID
      }
    },
    {
      version: '1.0',
      updateComponents: {
        surfaceId: 'demo',
        components: [
          { id: 'root', component: 'Column', children: ['hello'] },
          { id: 'hello', component: 'Text', text: 'Hello' }
        ]
      }
    }
  ]
}

async function callText(
  tools: ClientMcpTool[],
  name: string,
  args: Record<string, unknown>
): Promise<string> {
  const tool = tools.find((item) => item.name === name)
  if (!tool) throw new Error(`missing tool ${name}`)
  const result = await tool.handler(args, { sessionID: 'ses_1' })
  return result.content[0]?.type === 'text' ? result.content[0].text : ''
}

async function call(
  tools: ClientMcpTool[],
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  return JSON.parse(await callText(tools, name, args))
}

describe('buildA2uiTools', () => {
  it('acknowledges a valid v1.0 render call with its surface ids', async () => {
    const tools = buildA2uiTools()
    const ack = await call(tools, 'render', VALID)

    expect(ack).toEqual({
      ok: true,
      catalogId: A2UI_CATALOG_ID,
      protocolVersion: '1.0',
      surfaceIds: ['demo'],
      messageCount: 2,
      componentCount: 2
    })
  })

  it('rejects a non-1.0 message version', async () => {
    const tools = buildA2uiTools()
    const wrong = {
      messages: [{ ...VALID.messages[0], version: '0.9' }]
    }

    await expect(call(tools, 'render', wrong)).rejects.toThrow('invalid_input')
  })

  it('rejects invalid component ids before they reach the renderer', async () => {
    const tools = buildA2uiTools()
    const wrong = {
      messages: [
        VALID.messages[0],
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'demo',
            components: [
              { id: 'root', component: 'Column', children: ['s-cheapest'] },
              { id: 's-cheapest', component: 'Text', text: 'Cheapest' }
            ]
          }
        }
      ]
    }

    await expect(call(tools, 'render', wrong)).rejects.toThrow('UAX #31')
    await expect(call(tools, 'render', wrong)).rejects.toThrow('s-cheapest')
  })

  it('rejects an update targeting a surface not created in the same call', async () => {
    const tools = buildA2uiTools()
    const orphan = {
      messages: [
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'flightPricesJan27',
            components: [{ id: 'root', component: 'Text', text: 'Hi' }]
          }
        }
      ]
    }

    await expect(call(tools, 'render', orphan)).rejects.toThrow('createSurface')
    await expect(call(tools, 'render', orphan)).rejects.toThrow('flightPricesJan27')
  })

  it('rejects a component outside the allowlist', async () => {
    const tools = buildA2uiTools()
    const wrong = {
      messages: [
        VALID.messages[0],
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'demo',
            components: [{ id: 'root', component: 'RawHtml', text: '<script>' }]
          }
        }
      ]
    }

    await expect(call(tools, 'render', wrong)).rejects.toThrow('RawHtml')
  })

  it('rejects a payload over the shared character budget', async () => {
    const tools = buildA2uiTools()
    const huge = {
      title: 'x'.repeat(A2UI_MAX_INPUT_CHARS + 1),
      messages: VALID.messages
    }

    await expect(call(tools, 'render', huge)).rejects.toThrow('invalid_input')
  })

  it('hands a valid render call to the sink with the issuing session', async () => {
    const seen: Array<{ sessionID: string; title?: string }> = []
    const tools = buildA2uiTools(async (sessionID, input) => {
      seen.push({ sessionID, title: input.title })
    })
    const ack = await call(tools, 'render', VALID)

    expect(seen).toEqual([{ sessionID: 'ses_1', title: 'Demo' }])
    expect(ack).toMatchObject({ ok: true, surfaceIds: ['demo'], componentCount: 2 })
  })

  it('still acknowledges a valid call when the surface sink fails', async () => {
    const tools = buildA2uiTools(async () => {
      throw new Error('disk full')
    })
    const ack = await call(tools, 'render', VALID)

    expect(ack).toMatchObject({ ok: true, surfaceIds: ['demo'] })
  })

  it('rejects a message with two operations', async () => {
    const tools = buildA2uiTools()
    const wrong = {
      messages: [
        {
          version: '1.0',
          createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID },
          deleteSurface: { surfaceId: 'demo' }
        }
      ]
    }

    await expect(call(tools, 'render', wrong)).rejects.toThrow('exactly one operation')
  })

  it('describes the visual-first rule and points at the reference tool', () => {
    const tools = buildA2uiTools()
    const render = tools.find((tool) => tool.name === 'render')
    expect(render?.description).toContain('ASCII art')
    expect(render?.description).toContain('reference')
    expect(render?.description).toContain('UAX #31')
    expect(render?.description).toContain('self-contained')
  })
})

describe('A2UI reference tool', () => {
  it('returns the compact index, one component, or one group on demand', async () => {
    const tools = buildA2uiTools()
    expect(tools.map((tool) => tool.name)).toEqual(['render', 'reference'])

    const index = await callText(tools, 'reference', {})
    for (const name of A2UI_COMPONENT_NAMES) expect(index).toContain(name)
    expect(index).toContain('@path')

    const bar = await callText(tools, 'reference', { component: 'barchart' })
    expect(bar).toContain('BarChart (charts)')
    expect(bar).toContain('Props:')
    expect(bar).toContain('Example:')

    const charts = await callText(tools, 'reference', { group: 'charts' })
    expect(charts).toContain('ScatterChart')
    expect(charts).not.toContain('DataTable')
  })

  it('rejects unknown components with the available names', async () => {
    const tools = buildA2uiTools()
    await expect(call(tools, 'reference', { component: 'RawHtml' })).rejects.toThrow(
      'Unknown A2UI component'
    )
    await expect(call(tools, 'reference', { group: 'maps' })).rejects.toThrow('invalid_input')
  })
})

describe('A2UI chooser tool', () => {
  const chooser = (result: Awaited<ReturnType<A2uiChooser['choose']>>): A2uiChooser => ({
    choose: vi.fn(async () => result)
  })

  it('exposes choose only when a chooser is wired and relays its JSON result', async () => {
    const fake = chooser({
      ok: true,
      useA2ui: true,
      fallback: 'agent',
      component: 'BarChart',
      group: 'charts',
      confidence: 0.9,
      threshold: 0.55,
      reason: 'visual'
    })
    const tools = buildA2uiTools(undefined, fake)
    expect(tools.map((tool) => tool.name)).toEqual(['render', 'reference', 'choose'])
    expect(
      await call(tools, 'choose', { content: 'Monthly revenue chart', title: 'Revenue' })
    ).toMatchObject({
      useA2ui: true,
      component: 'BarChart'
    })
    expect(fake.choose).toHaveBeenCalledWith({ content: 'Monthly revenue chart', title: 'Revenue' })
  })

  it('rejects empty choose input instead of calling Jev', async () => {
    const fake = chooser({
      ok: false,
      useA2ui: false,
      fallback: 'agent',
      reason: 'disabled'
    })
    const tools = buildA2uiTools(undefined, fake)
    await expect(call(tools, 'choose', { content: '   ' })).rejects.toThrow('invalid_input')
    expect(fake.choose).not.toHaveBeenCalled()
  })
})

describe('A2uiBridge', () => {
  it('registers render, reference and the optional chooser under the a2ui name', async () => {
    const clientMcp = vi.fn<
      (
        name: string,
        tools: ClientMcpTool[],
        directory: string
      ) => Promise<{ close(): Promise<void> }>
    >(async () => ({ close: async () => {} }))
    const fake: A2uiChooser = {
      choose: async () => ({
        ok: false,
        useA2ui: false,
        fallback: 'agent',
        reason: 'unavailable'
      })
    }
    const bridge = new A2uiBridge({ clientMcp } as unknown as OpenCodePort, undefined, fake)

    await bridge.ensure(ROOT)

    const [name, tools] = clientMcp.mock.calls[0]
    expect(name).toBe('a2ui')
    expect(tools.map((tool) => tool.name)).toEqual(['render', 'reference', 'choose'])
  })
})
