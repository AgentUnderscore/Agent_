import type { ClientMcpTool } from '@opencode/client/mcp'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { A2UI_CATALOG_ID, A2UI_MAX_INPUT_CHARS } from '../../shared/a2ui'
import type { OpenCodePort } from '../opencode/port'
import { A2uiBridge } from './bridge'
import { buildA2uiTools } from './bridge-tools'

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

async function call(
  tools: ClientMcpTool[],
  name: string,
  args: Record<string, unknown>
): Promise<unknown> {
  const tool = tools.find((item) => item.name === name)
  if (!tool) throw new Error(`missing tool ${name}`)
  const result = await tool.handler(args, { sessionID: 'ses_1' })
  const text = result.content[0]?.type === 'text' ? result.content[0].text : ''
  return JSON.parse(text)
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
})

describe('A2uiBridge', () => {
  it('registers the render tool under the a2ui name', async () => {
    const clientMcp = vi.fn<
      (
        name: string,
        tools: ClientMcpTool[],
        directory: string
      ) => Promise<{ close(): Promise<void> }>
    >(async () => ({ close: async () => {} }))
    const bridge = new A2uiBridge({ clientMcp } as unknown as OpenCodePort)

    await bridge.ensure(ROOT)

    const [name, tools] = clientMcp.mock.calls[0]
    expect(name).toBe('a2ui')
    expect(tools.map((tool) => tool.name)).toEqual(['render'])
  })
})
