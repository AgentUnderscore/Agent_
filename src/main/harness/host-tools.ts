import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'

/**
 * When to use: a host tool handler returned an OpenCode client-MCP result and
 * an MCP transport (Claude SDK server or ACP stdio bridge) needs the standard
 * MCP `content`/`isError` shape.
 */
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

/** One named group of host tools, in the same shape OpenCode's bridges use. */
export interface HostToolSource {
  name: string
  tools: ClientMcpTool[]
}

/**
 * When to use: a harness transport (Claude's in-process SDK MCP server, or a
 * later transport) needs the app's existing bridge tool handlers without
 * depending on OpenCode's DirectoryBridge. Bridges register lazy builders so
 * per-call settings and services are read when a session starts.
 */
export class HostToolRegistry {
  private readonly providers = new Map<string, () => ClientMcpTool[]>()

  /** Register or replace one named tool source, preserving insertion order. */
  register(name: string, build: () => ClientMcpTool[]): void {
    this.providers.set(name, build)
  }

  /** Whether a source with this name is registered. */
  has(name: string): boolean {
    return this.providers.has(name)
  }

  /** Build every registered source's current tools, skipping empty sources. */
  list(): HostToolSource[] {
    const sources: HostToolSource[] = []
    for (const [name, build] of this.providers) {
      const tools = build()
      if (tools.length > 0) sources.push({ name, tools })
    }
    return sources
  }
}
