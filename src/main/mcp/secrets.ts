import type { McpServerConfig } from '../../shared/mcp'
import type { SecretStore } from '../storage/secrets'
import type { ResolvedMcpServer } from './materialize'

/** Secret key for one MCP server environment variable; components are encoded. */
export function mcpEnvSecretKey(serverName: string, variable: string): string {
  return `mcp:${encodeURIComponent(serverName)}:env:${encodeURIComponent(variable)}`
}

/** Secret key for one MCP server request header; components are encoded. */
export function mcpHeaderSecretKey(serverName: string, header: string): string {
  return `mcp:${encodeURIComponent(serverName)}:header:${encodeURIComponent(header)}`
}

/**
 * When to use: the add-server path received plaintext environment/header
 * values; encrypt them in SecretStore and return the names stored in settings.
 */
export async function storeMcpServerSecrets(
  serverName: string,
  values: {
    environment?: Record<string, string>
    headers?: Record<string, string>
  },
  secrets: Pick<SecretStore, 'set'>
): Promise<{ environment?: string[]; headers?: string[] }> {
  const environment = Object.keys(values.environment ?? {}).filter((name) => name.length > 0)
  for (const name of environment) {
    await secrets.set(mcpEnvSecretKey(serverName, name), values.environment![name]!)
  }
  const headers = Object.keys(values.headers ?? {}).filter((name) => name.length > 0)
  for (const name of headers) {
    await secrets.set(mcpHeaderSecretKey(serverName, name), values.headers![name]!)
  }
  return {
    ...(environment.length > 0 ? { environment } : {}),
    ...(headers.length > 0 ? { headers } : {})
  }
}

/** Resolved servers plus the names and visible reasons for any skipped server. */
export interface ResolvedMcpServers {
  servers: ResolvedMcpServer[]
  skippedNames: string[]
  issues: Record<string, string>
}

/**
 * When to use: materializing workspace MCP config; resolve stored secret names
 * to values, skipping any server whose referenced secret is missing rather than
 * writing an incomplete config.
 */
export async function resolveMcpServers(
  servers: McpServerConfig[],
  secrets: Pick<SecretStore, 'get'>
): Promise<ResolvedMcpServers> {
  const resolved: ResolvedMcpServer[] = []
  const skippedNames: string[] = []
  const issues: Record<string, string> = {}
  for (const server of servers) {
    const { environment: envNames, headers: headerNames, ...rest } = server
    if (!server.enabled) {
      resolved.push(rest)
      continue
    }
    const missing: string[] = []
    const environment: Record<string, string> = {}
    for (const name of envNames ?? []) {
      const value = await secrets.get(mcpEnvSecretKey(server.name, name))
      if (value === null) missing.push(`environment ${name}`)
      else environment[name] = value
    }
    const headers: Record<string, string> = {}
    for (const name of headerNames ?? []) {
      const value = await secrets.get(mcpHeaderSecretKey(server.name, name))
      if (value === null) missing.push(`header ${name}`)
      else headers[name] = value
    }
    if (missing.length > 0) {
      skippedNames.push(server.name)
      issues[server.name] = `Missing stored secret${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}`
      continue
    }
    resolved.push({
      ...rest,
      ...(Object.keys(environment).length > 0 ? { environment } : {}),
      ...(Object.keys(headers).length > 0 ? { headers } : {})
    })
  }
  return { servers: resolved, skippedNames, issues }
}
