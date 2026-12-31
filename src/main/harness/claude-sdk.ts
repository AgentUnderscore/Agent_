import type {
  CanUseTool,
  Options,
  PermissionResult,
  Query,
  SDKMessage,
  SDKUserMessage,
  createSdkMcpServer,
  query,
  tool
} from '@anthropic-ai/claude-agent-sdk'

/** The subset of `@anthropic-ai/claude-agent-sdk` the adapter uses at runtime. */
export interface ClaudeSdk {
  query: typeof query
  tool: typeof tool
  createSdkMcpServer: typeof createSdkMcpServer
}

/** Options accepted by the SDK `query()` entry point used by the Claude session. */
export type ClaudeQueryOptions = Options

/** The control handle returned by `query()`. */
export type ClaudeQuery = Query

/** One message yielded by the SDK query stream. */
export type ClaudeSdkMessage = SDKMessage

/** One streaming-input user message sent to the SDK query. */
export type ClaudeSdkUserMessage = SDKUserMessage

/** One permission decision returned from the `canUseTool` callback. */
export type ClaudePermissionDecision = PermissionResult

/** Options passed to the `canUseTool` callback. */
export type ClaudeCanUseToolOptions = Parameters<CanUseTool>[2]

/** One in-process SDK MCP server created with `createSdkMcpServer()`. */
export type ClaudeMcpServer = ReturnType<typeof createSdkMcpServer>

/** One tool definition created with the SDK's `tool()` helper. */
export type ClaudeMcpTool = ReturnType<typeof tool>

/**
 * When to use: a Claude runtime session needs the SDK's `query`, `tool` and
 * `createSdkMcpServer` exports. Loaded lazily because the SDK is ESM-only and
 * heavy; tests inject a fake implementation instead of importing it.
 */
export async function loadClaudeSdk(): Promise<ClaudeSdk> {
  const mod = await import('@anthropic-ai/claude-agent-sdk')
  return {
    query: mod.query,
    tool: mod.tool,
    createSdkMcpServer: mod.createSdkMcpServer
  }
}
