import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createRemoteRuntimeAdapter } from './remote-adapters'

const liveUrl = process.env.AGENT_OPENCODE_REMOTE_URL
const livePassword = process.env.AGENT_OPENCODE_REMOTE_PASSWORD

function liveAdapter(
  url: string,
  password: string | null,
  id = 'live'
): ReturnType<typeof createRemoteRuntimeAdapter> {
  return createRemoteRuntimeAdapter(
    {
      kind: 'opencode',
      id,
      name: 'Live OpenCode',
      baseUrl: url,
      auth: 'basic'
    },
    { readSecret: async () => password }
  )
}

describe.runIf(Boolean(liveUrl && livePassword))('Remote OpenCode server integration', () => {
  it('probes and opens a session against a loopback opencode serve', async () => {
    const adapter = liveAdapter(liveUrl!, livePassword!)
    const probe = await adapter.probe()
    expect(probe.available).toBe(true)
    expect(probe.version).toMatch(/^\d+\.\d+\.\d+/)

    const workspace = mkdtempSync(join(tmpdir(), 'remote-opencode-live-'))
    let session: Awaited<ReturnType<typeof adapter.openSession>> | undefined
    try {
      session = await adapter.openSession({
        sessionId: 'remote-live-1',
        workspace: { path: workspace },
        metadata: { title: 'Remote integration', agent: 'build' }
      })
      expect(session.id).toBe('remote-live-1')
      expect(session.nativeRef).toBeTruthy()
      expect(session.nativeRef).not.toBe(session.id)
    } finally {
      await session?.close()
      rmSync(workspace, { recursive: true, force: true })
    }
  })

  it('reports wrong or missing credentials as unavailable without starting a local service', async () => {
    const wrong = liveAdapter(liveUrl!, 'wrong-password', 'wrong')
    expect(await wrong.probe()).toMatchObject({ available: false })
    const missing = liveAdapter(liveUrl!, null, 'missing')
    expect(await missing.probe()).toEqual({
      available: false,
      reason: 'Remote OpenCode password is not configured for profile "Live OpenCode"'
    })
  })
})
