import { z } from 'zod'
import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import type { ClaudeMcpServer, ClaudeMcpTool, ClaudeSdk } from './claude-sdk'
import type { HostToolRegistry } from './host-tools'
import { asRecord, messageOf } from './records'

function zodField(raw: unknown): z.ZodType {
  const schema = asRecord(raw) ?? {}
  const rawEnum = schema.enum
  if (Array.isArray(rawEnum) && rawEnum.length > 0) {
    const strings = rawEnum.filter((value): value is string => typeof value === 'string')
    if (strings.length === rawEnum.length) {
      return z.enum(strings as [string, ...string[]])
    }
  }
  switch (schema.type) {
    case 'string':
      return z.string()
    case 'number':
    case 'integer':
      return z.number()
    case 'boolean':
      return z.boolean()
    case 'array':
      return z.array(z.unknown())
    case 'object':
      return z.record(z.string(), z.unknown())
    case 'null':
      return z.null()
    default:
      return z.unknown()
  }
}

/**
 * When to use: an MCP tool schema authored as a plain JSON schema (the shape
 * every bridge tool already declares) must become the Zod raw shape that the
 * Agent SDK's `tool()` helper expects. Types and descriptions are preserved;
 * handlers still validate every bounded field themselves.
 */
export function jsonSchemaToZodShape(schema: unknown): Record<string, z.ZodType> {
  const root = asRecord(schema)
  const properties = asRecord(root?.properties)
  if (!properties) return {}
  const required = new Set(
    Array.isArray(root?.required)
      ? root.required.filter((value): value is string => typeof value === 'string')
      : []
  )
  const shape: Record<string, z.ZodType> = {}
  for (const [key, raw] of Object.entries(properties)) {
    const property = asRecord(raw) ?? {}
    let field = zodField(property)
    if (typeof property.description === 'string' && property.description) {
      field = field.describe(property.description)
    }
    shape[key] = required.has(key) ? field : field.optional()
  }
  return shape
}

/** Convert one OpenCode-compatible bridge result into an MCP CallToolResult. */
export function toMcpToolResult(result: ClientMcpToolResult): {
  content: Array<
    { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
  >
  isError?: boolean
} {
  return {
    content: result.content.map((item) =>
      item.type === 'text'
        ? { type: 'text' as const, text: item.text }
        : { type: 'image' as const, data: item.data, mimeType: item.mimeType }
    ),
    ...(result.isError ? { isError: true } : {})
  }
}

/** Wrap one bridge tool handler as an in-process SDK MCP tool bound to a session. */
export function buildClaudeMcpTool(
  sdk: ClaudeSdk,
  tool: ClientMcpTool,
  sessionID: string
): ClaudeMcpTool {
  const shape = jsonSchemaToZodShape(tool.inputSchema)
  return sdk.tool(
    tool.name,
    tool.description ?? tool.name,
    shape,
    async (args: Record<string, unknown>) => {
      try {
        return toMcpToolResult(await tool.handler(args ?? {}, { sessionID }))
      } catch (error) {
        return {
          content: [{ type: 'text' as const, text: messageOf(error) }],
          isError: true
        }
      }
    }
  )
}

/**
 * When to use: opening a Claude session that should see the app's host tools.
 * Builds one in-process SDK MCP server per registered source (same server and
 * tool names as the OpenCode bridges), bound to the calling runtime session id.
 */
export function buildClaudeMcpServers(
  sdk: ClaudeSdk,
  registry: HostToolRegistry,
  sessionID: string
): Record<string, ClaudeMcpServer> {
  const servers: Record<string, ClaudeMcpServer> = {}
  for (const source of registry.list()) {
    const tools = source.tools.map((tool) => buildClaudeMcpTool(sdk, tool, sessionID))
    if (tools.length === 0) continue
    servers[source.name] = sdk.createSdkMcpServer({
      name: source.name,
      version: '1.0.0',
      tools,
      alwaysLoad: true
    })
  }
  return servers
}
