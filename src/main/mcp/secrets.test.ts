import { describe, expect, it } from 'vitest'
import { mcpEnvSecretKey, mcpHeaderSecretKey } from './secrets'

describe('MCP secret keys', () => {
  it('keeps ordinary names readable in the documented namespace', () => {
    expect(mcpEnvSecretKey('files', 'FILES_TOKEN')).toBe('mcp:files:env:FILES_TOKEN')
    expect(mcpHeaderSecretKey('api', 'X-API-Key')).toBe('mcp:api:header:X-API-Key')
  })

  it('encodes components so colons in names cannot collide', () => {
    expect(mcpEnvSecretKey('S', 'X:env:Y')).not.toBe(mcpEnvSecretKey('S:env:X', 'Y'))
    expect(mcpEnvSecretKey('s:1', 'a b')).not.toBe(mcpEnvSecretKey('s', '1:a b'))
    expect(mcpHeaderSecretKey('a:header:b', 'c')).not.toBe(
      mcpHeaderSecretKey('a', 'b:header:c')
    )
  })
})
