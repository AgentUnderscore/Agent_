import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  buildClaudeMcpServers,
  buildClaudeMcpTool,
  jsonSchemaToZodShape,
  toMcpToolResult
} from './claude-host-tools'
import type { ClaudeSdk } from './claude-sdk'
import { HostToolRegistry } from './host-tools'

interface CapturedTool {
  name: string
  description: string
  shape: Record<string, z.ZodType>
  handler: (args: unknown, extra?: unknown) => Promise<unknown>
}

function fakeSdk(): {
  sdk: ClaudeSdk
  toolCalls: CapturedTool[]
  serverCalls: Array<Record<string, unknown>>
} {
  const toolCalls: CapturedTool[] = []
  const serverCalls: Array<Record<string, unknown>> = []
  const sdk = {
    tool: (
      name: string,
      description: string,
      shape: Record<string, z.ZodType>,
      handler: (args: unknown, extra?: unknown) => Promise<unknown>
    ) => {
      const definition: CapturedTool = { name, description, shape, handler }
      toolCalls.push(definition)
      return definition
    },
    createSdkMcpServer: (options: Record<string, unknown>) => {
      serverCalls.push(options)
      return { type: 'sdk', name: options.name, options }
    },
    query: vi.fn()
  } as unknown as ClaudeSdk
  return { sdk, toolCalls, serverCalls }
}

function textTool(name: string): ClientMcpTool {
  return {
    name,
    description: `${name} description`,
    inputSchema: {
      type: 'object',
      properties: {
        value: { type: 'string' }
      }
    },
    handler: async (args, ctx) => ({
      content: [{ type: 'text' as const, text: `${ctx.sessionID ?? 'none'}:${String(args.value ?? '')}` }]
    })
  }
}

describe('jsonSchemaToZodShape', () => {
  it('returns an empty shape when properties are missing or malformed', () => {
    expect(jsonSchemaToZodShape(undefined)).toEqual({})
    expect(jsonSchemaToZodShape(null)).toEqual({})
    expect(jsonSchemaToZodShape('not a schema')).toEqual({})
    expect(jsonSchemaToZodShape({ type: 'object' })).toEqual({})
    expect(jsonSchemaToZodShape({ properties: 'bad' })).toEqual({})
  })

  it('maps supported JSON schema types and applies required versus optional fields', () => {
    const shape = jsonSchemaToZodShape({
      type: 'object',
      required: ['name', 'mode', 'not-a-property'],
      properties: {
        name: { type: 'string', description: 'User name' },
        count: { type: 'number' },
        total: { type: 'integer' },
        flag: { type: 'boolean' },
        tags: { type: 'array' },
        meta: { type: 'object' },
        nothing: { type: 'null' },
        anything: { description: 'No explicit type' },
        mode: { type: 'string', enum: ['fast', 'safe'] },
        emptyDescription: { type: 'string', description: '' }
      }
    })

    expect(Object.keys(shape)).toEqual([
      'name',
      'count',
      'total',
      'flag',
      'tags',
      'meta',
      'nothing',
      'anything',
      'mode',
      'emptyDescription'
    ])
    expect(shape.name?.description).toBe('User name')
    expect(shape.emptyDescription?.description).toBeUndefined()

    const schema = z.object(shape)
    expect(
      schema.safeParse({
        name: 'Ada',
        mode: 'fast',
        count: 2,
        total: 3,
        flag: true,
        tags: ['a', 1],
        meta: { nested: true },
        nothing: null,
        anything: { free: true }
      }).success
    ).toBe(true)
    expect(schema.safeParse({ name: 'Ada', mode: 'fast' }).success).toBe(true)
    expect(schema.safeParse({ name: 'Ada' }).success).toBe(false)
    expect(schema.safeParse({ mode: 'fast' }).success).toBe(false)
    expect(schema.safeParse({ name: 'Ada', mode: 'slow' }).success).toBe(false)
    expect(schema.safeParse({ name: 'Ada', mode: 'fast', count: 'two' }).success).toBe(false)
    expect(schema.safeParse({ name: 'Ada', mode: 'fast', flag: 'yes' }).success).toBe(false)
    expect(schema.safeParse({ name: 'Ada', mode: 'fast', tags: 'not-array' }).success).toBe(false)
    expect(schema.safeParse({ name: 'Ada', mode: 'fast', meta: [] }).success).toBe(false)
    expect(schema.safeParse({ name: 'Ada', mode: 'fast', nothing: 'x' }).success).toBe(false)
  })

  it('falls back to the property type when an enum has non-string values', () => {
    const mixed = jsonSchemaToZodShape({
      properties: {
        mixed: { type: 'string', enum: ['a', 1] },
        onlyNumbers: { type: 'number', enum: [1, 2] }
      }
    })
    const schema = z.object(mixed)
    expect(schema.safeParse({ mixed: 'a', onlyNumbers: 1 }).success).toBe(true)
    expect(schema.safeParse({ mixed: 'b' }).success).toBe(true)
    expect(schema.safeParse({ mixed: 1 }).success).toBe(false)
  })
})

describe('toMcpToolResult', () => {
  it('maps text and image content and preserves the error flag only when true', () => {
    expect(
      toMcpToolResult({
        content: [
          { type: 'text', text: 'hello' },
          { type: 'image', data: 'base64', mimeType: 'image/png' }
        ]
      })
    ).toEqual({
      content: [
        { type: 'text', text: 'hello' },
        { type: 'image', data: 'base64', mimeType: 'image/png' }
      ]
    })
    expect(toMcpToolResult({ content: [], isError: false })).toEqual({ content: [] })
    expect(toMcpToolResult({ content: [{ type: 'text', text: 'bad' }], isError: true })).toEqual({
      content: [{ type: 'text', text: 'bad' }],
      isError: true
    })
  })
})

describe('buildClaudeMcpTool', () => {
  it('registers the bridge schema and routes calls with the runtime session id', async () => {
    const { sdk, toolCalls } = fakeSdk()
    const handler = vi.fn(
      async (
        args: Record<string, unknown>,
        ctx: { sessionID?: string }
      ): Promise<ClientMcpToolResult> => ({
        content: [{ type: 'text', text: `${ctx.sessionID}:${String(args.to)}` }]
      })
    )
    const tool: ClientMcpTool = {
      name: 'delegate',
      description: 'Delegate a task',
      inputSchema: {
        type: 'object',
        required: ['to'],
        properties: { to: { type: 'string', description: 'Target handle' } }
      },
      handler
    }

    buildClaudeMcpTool(sdk, tool, 'sess-7')

    expect(toolCalls).toHaveLength(1)
    const captured = toolCalls[0]!
    expect(captured.name).toBe('delegate')
    expect(captured.description).toBe('Delegate a task')
    expect(Object.keys(captured.shape)).toEqual(['to'])
    expect(captured.shape.to?.safeParse('bob').success).toBe(true)

    await expect(captured.handler({ to: 'bob' })).resolves.toEqual({
      content: [{ type: 'text', text: 'sess-7:bob' }]
    })
    expect(handler).toHaveBeenCalledWith({ to: 'bob' }, { sessionID: 'sess-7' })

    await expect(captured.handler(undefined)).resolves.toEqual({
      content: [{ type: 'text', text: 'sess-7:undefined' }]
    })
    expect(handler).toHaveBeenLastCalledWith({}, { sessionID: 'sess-7' })
  })

  it('defaults the description and schema and maps handler errors to error results', async () => {
    const { sdk, toolCalls } = fakeSdk()
    const handler = vi.fn(
      async (): Promise<ClientMcpToolResult> => ({ content: [{ type: 'text', text: 'ok' }] })
    )
    const tool: ClientMcpTool = { name: 'ping', handler }

    buildClaudeMcpTool(sdk, tool, 'sess-1')

    const captured = toolCalls[0]!
    expect(captured.description).toBe('ping')
    expect(captured.shape).toEqual({})
    await expect(captured.handler({})).resolves.toEqual({
      content: [{ type: 'text', text: 'ok' }]
    })

    handler.mockRejectedValueOnce(new Error('boom'))
    await expect(captured.handler({})).resolves.toEqual({
      content: [{ type: 'text', text: 'boom' }],
      isError: true
    })

    handler.mockRejectedValueOnce('plain failure')
    await expect(captured.handler({})).resolves.toEqual({
      content: [{ type: 'text', text: 'plain failure' }],
      isError: true
    })

    handler.mockResolvedValueOnce({
      content: [{ type: 'text', text: 'failed' }],
      isError: true
    })
    await expect(captured.handler({})).resolves.toEqual({
      content: [{ type: 'text', text: 'failed' }],
      isError: true
    })
  })
})

describe('buildClaudeMcpServers', () => {
  it('builds one SDK server per non-empty source with compatible names and bound tools', async () => {
    const registry = new HostToolRegistry()
    registry.register('room', () => [textTool('delegate')])
    registry.register('empty', () => [])
    registry.register('app_browser', () => [textTool('observe')])
    const { sdk, toolCalls, serverCalls } = fakeSdk()

    const servers = buildClaudeMcpServers(sdk, registry, 'sess-9')

    expect(Object.keys(servers)).toEqual(['room', 'app_browser'])
    expect(serverCalls).toHaveLength(2)
    expect(serverCalls[0]).toMatchObject({
      name: 'room',
      version: '1.0.0',
      alwaysLoad: true,
      tools: [expect.objectContaining({ name: 'delegate' })]
    })
    expect(serverCalls[1]).toMatchObject({
      name: 'app_browser',
      version: '1.0.0',
      alwaysLoad: true,
      tools: [expect.objectContaining({ name: 'observe' })]
    })
    expect(toolCalls.map((call) => call.name)).toEqual(['delegate', 'observe'])

    for (const serverName of Object.keys(servers)) {
      expect(serverName).toMatch(/^[a-zA-Z0-9_-]+$/)
      for (const toolName of ['delegate', 'observe']) {
        expect(`mcp__${serverName}__${toolName}`).toMatch(
          /^mcp__[a-zA-Z0-9_-]+__[a-zA-Z0-9_-]+$/
        )
      }
    }

    await expect(toolCalls[0]!.handler({ value: 'v' })).resolves.toEqual({
      content: [{ type: 'text', text: 'sess-9:v' }]
    })
    await expect(toolCalls[1]!.handler({})).resolves.toEqual({
      content: [{ type: 'text', text: 'sess-9:' }]
    })
  })

  it('returns no servers when the registry is empty or every source is empty', () => {
    const registry = new HostToolRegistry()
    registry.register('empty', () => [])
    const { sdk, serverCalls } = fakeSdk()

    expect(buildClaudeMcpServers(sdk, registry, 'sess-1')).toEqual({})
    expect(serverCalls).toHaveLength(0)
  })
})
