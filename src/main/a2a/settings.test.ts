import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { A2aServerSettings } from '../../shared/a2a-server'
import { setA2aServer, SettingsService } from '../settings'

const roots: string[] = []

async function tempFile(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'a2a-settings-'))
  roots.push(root)
  return join(root, 'settings.json')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('A2A server settings persistence', () => {
  it('defaults to disabled loopback when absent', async () => {
    const service = new SettingsService(await tempFile())
    const settings = await service.read()
    expect(settings.a2aServer).toEqual({
      enabled: false,
      mode: 'loopback',
      exposures: []
    })
  })

  it('persists settings through setA2aServer and keeps them across other preferences', async () => {
    const service = new SettingsService(await tempFile())
    const config: A2aServerSettings = {
      enabled: true,
      mode: 'loopback',
      token: '  local-token  ',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    }
    const saved = await setA2aServer(service, config)
    expect(saved.a2aServer).toEqual({
      enabled: true,
      mode: 'loopback',
      token: 'local-token',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'bot-1' }]
    })
    await service.setPreference({ showOpenCodeAgents: false })
    expect((await service.read()).a2aServer).toEqual(saved.a2aServer)
  })

  it('rejects a LAN config with a short token without changing stored settings', async () => {
    const service = new SettingsService(await tempFile())
    await expect(
      setA2aServer(service, {
        enabled: true,
        mode: 'lan',
        token: 'short',
        exposures: []
      })
    ).rejects.toThrow(/LAN mode requires a bearer token/)
    expect((await service.read()).a2aServer?.enabled).toBe(false)
  })

  it('falls back only the a2aServer block when stored A2A settings are invalid', async () => {
    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        terminalPalette: 'vivid',
        a2aServer: { enabled: true, mode: 'lan', exposures: [] }
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.terminalPalette).toBe('vivid')
    expect(read.a2aServer).toEqual({ enabled: false, mode: 'loopback', exposures: [] })
  })

  it('normalizes stored a2aServer defaults and trims token on read', async () => {
    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        a2aServer: {
          enabled: true,
          mode: 'loopback',
          token: '  stored-token  ',
          exposures: [{ id: 'launch', kind: 'team', targetId: 'team-1' }]
        }
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.a2aServer).toEqual({
      enabled: true,
      mode: 'loopback',
      token: 'stored-token',
      exposures: [{ id: 'launch', kind: 'team', targetId: 'team-1' }]
    })
  })
})
