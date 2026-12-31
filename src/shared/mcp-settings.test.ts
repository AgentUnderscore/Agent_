import { describe, expect, it } from 'vitest'
import { addMcpServerSchema, mcpServerConfigSchema } from './mcp-settings'

describe('MCP settings schemas', () => {
  it('stores secret names only in persisted server config', () => {
    const parsed = mcpServerConfigSchema.safeParse({
      name: 'files',
      transport: 'local',
      command: 'files-mcp',
      environment: ['FILES_TOKEN'],
      headers: ['X-API-Key'],
      enabled: true
    })
    expect(parsed.success).toBe(true)
  })

  it('rejects plaintext secret maps in persisted server config', () => {
    const parsed = mcpServerConfigSchema.safeParse({
      name: 'files',
      transport: 'local',
      command: 'files-mcp',
      environment: { FILES_TOKEN: 'secret-value' },
      enabled: true
    })
    expect(parsed.success).toBe(false)
    const headers = mcpServerConfigSchema.safeParse({
      name: 'api',
      transport: 'remote',
      url: 'https://api.example/mcp',
      headers: { 'X-API-Key': 'secret-value' },
      enabled: true
    })
    expect(headers.success).toBe(false)
  })

  it('accepts secret value maps from the add-server input', () => {
    const parsed = addMcpServerSchema.parse({
      name: 'api',
      transport: 'remote',
      url: 'https://api.example/mcp',
      headers: { 'X-API-Key': 'secret-value' }
    })
    expect(parsed).toMatchObject({
      headers: { 'X-API-Key': 'secret-value' }
    })
  })
})
