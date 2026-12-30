import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import { describe, expect, it, vi } from 'vitest'
import type { DelegateRequest, DelegateResult } from '../../shared/harness/room'
import type { OpenCodePort } from '../opencode/port'
import { DelegateBridge } from './delegate-bridge'
import { buildDelegateTools, type DelegateSessionPort } from './delegate-tools'

function fakePort(result: Partial<DelegateResult> = {}): DelegateSessionPort {
  return {
    delegateFromSession: vi.fn(async () => ({
      taskId: 'task-1',
      status: 'submitted' as const,
      ...result
    }))
  }
}

async function call(
  tools: ClientMcpTool[],
  args: Record<string, unknown>,
  ctx: { sessionID?: string } = { sessionID: 'ses-open' }
): Promise<ClientMcpToolResult> {
  const tool = tools.find((entry) => entry.name === 'delegate')
  if (!tool) throw new Error('Missing delegate tool')
  return tool.handler(args, ctx)
}

function payload(result: Awaited<ReturnType<typeof call>>): Record<string, unknown> {
  const [part] = result.content
  if (!part || part.type !== 'text') throw new Error('Expected text content')
  return JSON.parse(part.text) as Record<string, unknown>
}

describe('buildDelegateTools', () => {
  it('exposes one delegate tool with the expected contract', () => {
    const tools = buildDelegateTools(fakePort())
    expect(tools.map((tool) => tool.name)).toEqual(['delegate'])
    expect(tools[0]?.inputSchema).toMatchObject({
      type: 'object',
      required: ['to', 'instruction']
    })
  })

  it('normalizes the target and passes inputs, wait and timeout to the port', async () => {
    const port = fakePort()
    const tools = buildDelegateTools(port)
    const result = await call(tools, {
      to: '@Beta',
      instruction: '  draft the launch note  ',
      wait: true,
      timeoutMs: 2500,
      inputs: [
        { kind: 'text', text: 'brief' },
        { kind: 'file', uri: 'file:///workspace/brief.md', name: 'brief.md' },
        { kind: 'data', data: { budget: 100 } }
      ]
    })
    expect(port.delegateFromSession).toHaveBeenCalledWith('ses-open', {
      to: 'beta',
      instruction: 'draft the launch note',
      inputs: [
        { kind: 'text', text: 'brief' },
        { kind: 'file', uri: 'file:///workspace/brief.md', name: 'brief.md' },
        { kind: 'data', data: { budget: 100 } }
      ],
      wait: true,
      timeoutMs: 2500
    } satisfies DelegateRequest)
    expect(payload(result)).toEqual({ taskId: 'task-1', status: 'submitted' })
  })

  it('refuses calls without a session, invalid parts, and wraps port failures', async () => {
    const tools = buildDelegateTools(fakePort())
    await expect(
      call(tools, { to: 'beta', instruction: 'work' }, {})
    ).rejects.toThrow(/invalid_input/)
    await expect(
      call(tools, { to: 'beta', instruction: 'work', inputs: [{ kind: 'other' }] })
    ).rejects.toThrow(/invalid_input/)
    const failing = buildDelegateTools({
      delegateFromSession: async () => {
        throw new Error('Delegation cycle')
      }
    })
    await expect(call(failing, { to: 'beta', instruction: 'work' })).rejects.toThrow(
      /failed: Delegation cycle/
    )
  })
})

describe('DelegateBridge', () => {
  it('registers the delegate tool under the room client-MCP name', async () => {
    const close = vi.fn(async () => {})
    const clientMcp = vi.fn(async () => ({ close }))
    const port = {
      clientMcp
    } as unknown as OpenCodePort
    const delegate = fakePort()
    const bridge = new DelegateBridge(port, delegate)
    await bridge.ensure('/workspace/room')
    expect(clientMcp).toHaveBeenCalledTimes(1)
    const [name, tools, directory] = clientMcp.mock.calls[0] as unknown as [
      string,
      ClientMcpTool[],
      string
    ]
    expect(name).toBe('room')
    expect(directory).toBe('/workspace/room')
    expect(tools.map((tool) => tool.name)).toEqual(['delegate'])
    await bridge.close()
    expect(close).toHaveBeenCalled()
  })
})
