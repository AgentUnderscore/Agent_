import type { McpServerInfo } from '../../shared/mcp'

/**
 * When to use: listing MCP servers for a workspace; merge servers skipped by
 * materialization into the status rows so missing-secret reasons are visible.
 */
export function withMaterializationIssues(
  infos: McpServerInfo[],
  issues: Record<string, string>
): McpServerInfo[] {
  const known = new Set(infos.map((info) => info.name))
  const merged = infos.map((info) => {
    const error = issues[info.name]
    return error ? { ...info, status: 'failed' as const, error } : info
  })
  for (const [name, error] of Object.entries(issues)) {
    if (!known.has(name)) merged.push({ name, status: 'failed', error })
  }
  return merged
}
