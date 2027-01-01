import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AcpProfile } from '../shared/harness/acp'
import type { McpPreset } from '../shared/mcp'
import { requirePreset } from '../shared/mcp-presets'
import { screenSettingsPatchSchema } from '../shared/screen-settings'
import { McpRegistry } from './mcp/registry'
import { saveScreenSettings } from './screen/preferences'
import { SettingsService, setAcpProfiles, setClaudePath } from './settings'

const roots: string[] = []

async function tempFile(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'settings-'))
  roots.push(root)
  return join(root, 'settings.json')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

/** A preset whose two servers exercise both transports. */
const preset: McpPreset = {
  id: 'notes',
  nameKey: 'mcp.preset.notes',
  summaryKey: 'mcp.preset.notes.summary',
  servers: [
    { name: 'drive', title: 'Drive', transport: 'remote', url: 'https://drive.example/mcp' },
    { name: 'notes', transport: 'local', command: 'notes-mcp' }
  ]
}

/** A preset with per-product OAuth scopes, mirroring the Google shape. */
const scoped: McpPreset = {
  id: 'workspace',
  nameKey: 'mcp.preset.workspace',
  summaryKey: 'mcp.preset.workspace.summary',
  servers: [
    {
      name: 'gmail',
      title: 'Gmail',
      transport: 'remote',
      url: 'https://gmail.example/mcp',
      oauth: { mode: 'static', credentialID: 'google', scope: ['gmail.readonly'] }
    },
    {
      name: 'drive',
      title: 'Drive',
      transport: 'remote',
      url: 'https://drive.example/mcp',
      oauth: { mode: 'static', credentialID: 'google', scope: ['drive.readonly'] }
    }
  ]
}

describe('McpRegistry', () => {
  it('adds a server enabled and refuses a duplicate name', async () => {
    const service = new SettingsService(await tempFile())
    const mcp = new McpRegistry(service, { set: async () => undefined })
    const added = await mcp.add({
      name: 'search',
      transport: 'remote',
      url: 'https://search.example/mcp'
    })
    expect(added.mcpServers).toEqual([
      { name: 'search', transport: 'remote', url: 'https://search.example/mcp', enabled: true }
    ])

    await expect(
      mcp.add({ name: 'search', transport: 'local', command: 'search-mcp' })
    ).rejects.toThrow(/already exists/)
    expect((await service.read()).mcpServers).toHaveLength(1)
  })

  it('applies a preset without duplicating, dropping or overwriting servers', async () => {
    const service = new SettingsService(await tempFile())
    const mcp = new McpRegistry(service, { set: async () => undefined })
    await mcp.add({
      name: 'drive',
      title: 'Old title',
      transport: 'remote',
      url: 'https://old.example/mcp'
    })
    await mcp.setEnabled('drive', false)
    await mcp.add({ name: 'personal', transport: 'local', command: 'my-mcp' })

    const applied = await mcp.applyPreset(preset)

    // `drive` keeps the user's own definition and is only re-enabled; the
    // preset's missing `notes` is appended; `personal` is untouched.
    expect(applied.mcpServers).toEqual([
      {
        name: 'drive',
        title: 'Old title',
        transport: 'remote',
        url: 'https://old.example/mcp',
        enabled: true
      },
      { name: 'personal', transport: 'local', command: 'my-mcp', enabled: true },
      { name: 'notes', transport: 'local', command: 'notes-mcp', enabled: true }
    ])
    expect((await service.read()).mcpServers).toEqual(applied.mcpServers)
  })

  it('applies only the selected products of a preset', async () => {
    const service = new SettingsService(await tempFile())
    const mcp = new McpRegistry(service, { set: async () => undefined })

    const applied = await mcp.applyPreset(scoped, [{ name: 'gmail' }])

    expect(applied.mcpServers).toHaveLength(1)
    expect(applied.mcpServers[0]).toMatchObject({
      name: 'gmail',
      title: 'Gmail',
      enabled: true,
      oauth: { mode: 'static', credentialID: 'google', scope: ['gmail.readonly'] }
    })
  })

  it('replaces the scope with the chosen one and keeps unrelated servers', async () => {
    const service = new SettingsService(await tempFile())
    const mcp = new McpRegistry(service, { set: async () => undefined })
    await mcp.add({
      name: 'gmail',
      title: 'My Gmail',
      transport: 'remote',
      url: 'https://my.example/gmail'
    })
    await mcp.add({ name: 'personal', transport: 'local', command: 'my-mcp' })
    await mcp.setEnabled('personal', false)

    const applied = await mcp.applyPreset(scoped, [
      { name: 'gmail', scope: ['gmail.modify', 'gmail.compose'] },
      { name: 'unknown' }
    ])

    expect(applied.mcpServers).toHaveLength(2)
    expect(applied.mcpServers.find((server) => server.name === 'gmail')).toMatchObject({
      title: 'My Gmail',
      url: 'https://my.example/gmail',
      enabled: true,
      oauth: { mode: 'static', credentialID: 'google', scope: ['gmail.modify', 'gmail.compose'] }
    })
    expect(applied.mcpServers.find((server) => server.name === 'personal')).toMatchObject({
      enabled: false
    })
  })

  it('switches only present preset members on and never adds one', async () => {
    const service = new SettingsService(await tempFile())
    const mcp = new McpRegistry(service, { set: async () => undefined })
    await mcp.add({ name: 'gmail', transport: 'remote', url: 'https://my.example/gmail' })
    await mcp.setEnabled('gmail', false)

    const switched = await mcp.setPresetEnabled(scoped, true)

    expect(switched.mcpServers).toEqual([
      {
        name: 'gmail',
        transport: 'remote',
        url: 'https://my.example/gmail',
        enabled: true
      }
    ])
  })

  it('switches present members off without removing or changing them', async () => {
    const service = new SettingsService(await tempFile())
    const mcp = new McpRegistry(service, { set: async () => undefined })
    await mcp.add({
      name: 'gmail',
      title: 'My Gmail',
      transport: 'remote',
      url: 'https://my.example/gmail'
    })
    await mcp.add({ name: 'personal', transport: 'local', command: 'my-mcp' })

    const switched = await mcp.setPresetEnabled(scoped, false)

    expect(switched.mcpServers).toEqual([
      {
        name: 'gmail',
        title: 'My Gmail',
        transport: 'remote',
        url: 'https://my.example/gmail',
        enabled: false
      },
      { name: 'personal', transport: 'local', command: 'my-mcp', enabled: true }
    ])
  })

  it('falls back only the MCP block when persisted MCP servers are invalid', async () => {
    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: { browser: false },
        terminalPalette: 'vivid',
        mcpServers: [
          {
            name: 'files',
            transport: 'local',
            command: 'x',
            environment: { TOKEN: 'legacy' },
            enabled: true
          }
        ]
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.terminalPalette).toBe('vivid')
    expect(read.modules.browser).toBe(false)
    expect(read.mcpServers).toEqual([])
  })

  it('keeps a valid MCP block when only A2A settings are invalid', async () => {
    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        a2aServer: { enabled: 'yes', mode: 'bogus', exposures: [] },
        mcpServers: [
          {
            name: 'files',
            transport: 'local',
            command: 'files-mcp',
            environment: ['FILES_TOKEN'],
            enabled: true
          }
        ]
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.a2aServer).toEqual({ enabled: false, mode: 'loopback', exposures: [] })
    expect(read.mcpServers).toEqual([
      {
        name: 'files',
        transport: 'local',
        command: 'files-mcp',
        environment: ['FILES_TOKEN'],
        enabled: true
      }
    ])
  })

  it('keeps a valid A2A block when only MCP settings are invalid', async () => {
    const file = await tempFile()
    const a2aServer = {
      enabled: true,
      mode: 'lan',
      exposures: [{ id: 'researcher', kind: 'agent', targetId: 'a1' }]
    }
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        a2aServer,
        mcpServers: [
          {
            name: 'files',
            transport: 'local',
            command: 'files-mcp',
            environment: { TOKEN: 'legacy' },
            enabled: true
          }
        ]
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.a2aServer).toEqual(a2aServer)
    expect(read.mcpServers).toEqual([])
  })

  it('keeps valid A2A and MCP blocks when only remote profiles are invalid', async () => {
    const file = await tempFile()
    const a2aServer = { enabled: true, mode: 'lan', exposures: [] }
    const mcpServers = [
      { name: 'files', transport: 'local', command: 'files-mcp', environment: [], enabled: true }
    ]
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        a2aServer,
        mcpServers,
        remoteProfiles: [
          { kind: 'a2a', id: 'eve', name: 'Eve', baseUrl: 'http://user:pass@host', auth: 'bearer' }
        ]
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.a2aServer).toEqual(a2aServer)
    expect(read.mcpServers).toEqual(mcpServers)
    expect(read.remoteProfiles).toEqual([])
  })

  it('refuses an unknown preset id', () => {
    expect(() => requirePreset('nope')).toThrow('Unknown MCP preset "nope"')
  })

  it('records and clears a discovered disable, notifying on each real change', async () => {
    const service = new SettingsService(await tempFile())
    const changed = vi.fn()
    const mcp = new McpRegistry(service, { set: async () => undefined }, changed)

    const disabled = await mcp.setDiscoveredEnabled('legacy', false)
    expect(disabled.mcpDisabled).toEqual(['legacy'])
    expect(changed).toHaveBeenCalledTimes(1)

    const again = await mcp.setDiscoveredEnabled('legacy', false)
    expect(again.mcpDisabled).toEqual(['legacy'])
    expect(changed).toHaveBeenCalledTimes(1)

    const enabled = await mcp.setDiscoveredEnabled('legacy', true)
    expect(enabled.mcpDisabled).toEqual([])
    expect(changed).toHaveBeenCalledTimes(2)
    expect((await service.read()).mcpDisabled).toEqual([])
  })
})

describe('SettingsService reply appearance', () => {
  it('defaults detail sizes to small and the highlight to grey', async () => {
    const service = new SettingsService(await tempFile())

    expect(await service.read()).toMatchObject({
      thinkingTextSize: 'small',
      toolTextSize: 'small',
      replyHighlight: 'grey'
    })

    const next = await service.setPreference({ thinkingTextSize: 'large' })
    expect(next.thinkingTextSize).toBe('large')
    expect(next.toolTextSize).toBe('small')
    expect((await service.read()).thinkingTextSize).toBe('large')
  })

  it('persists the reply highlight preset', async () => {
    const service = new SettingsService(await tempFile())

    const next = await service.setPreference({ replyHighlight: 'orange' })
    expect(next.replyHighlight).toBe('orange')
    expect((await service.read()).replyHighlight).toBe('orange')
  })
})

describe('SettingsService A2UI chooser', () => {
  it('defaults to enabled with a balanced confidence threshold', async () => {
    const service = new SettingsService(await tempFile())

    expect(await service.read()).toMatchObject({
      a2uiChooser: true,
      a2uiChooserThreshold: 0.55
    })

    const disabled = await service.setPreference({ a2uiChooser: false })
    expect(disabled.a2uiChooser).toBe(false)
    expect((await service.read()).a2uiChooser).toBe(false)

    const strict = await service.setPreference({ a2uiChooserThreshold: 0.85 })
    expect(strict.a2uiChooserThreshold).toBe(0.85)
    expect((await service.read()).a2uiChooserThreshold).toBe(0.85)
  })
})

describe('SettingsService screen', () => {
  it('defaults to full screening with production thresholds', async () => {
    const service = new SettingsService(await tempFile())

    expect((await service.read()).screen).toEqual({
      enabled: true,
      deterministic: true,
      jev: true,
      disabledChecks: [],
      thresholds: {
        deterministicFinding: 0.8,
        jevCombined: 0.8,
        jevInjection: 0.7,
        jevSteering: 0.8,
        jevExfil: 3
      }
    })
  })

  it('patches switches, disabled checks and thresholds and persists them', async () => {
    const service = new SettingsService(await tempFile())

    const disabled = await saveScreenSettings(service, { enabled: false })
    expect(disabled.screen?.enabled).toBe(false)
    expect((await service.read()).screen?.enabled).toBe(false)

    const partial = await saveScreenSettings(service, {
      enabled: true,
      deterministic: false,
      disabledChecks: ['P1', 'P1', 'P2.zero-width'],
      thresholds: { jevInjection: 0.9, jevExfil: 4 }
    })
    expect(partial.screen).toMatchObject({
      enabled: true,
      deterministic: false,
      jev: true,
      disabledChecks: ['P1', 'P2.zero-width'],
      thresholds: { deterministicFinding: 0.8, jevInjection: 0.9, jevExfil: 4 }
    })
    expect((await service.read()).screen).toEqual(partial.screen)
  })

  it('falls back only the screen block when persisted screen settings are invalid', async () => {
    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: { browser: false },
        terminalPalette: 'vivid',
        screen: {
          enabled: true,
          deterministic: true,
          jev: true,
          disabledChecks: [],
          thresholds: {
            deterministicFinding: 0.8,
            jevCombined: 0.8,
            jevInjection: 0.4,
            jevSteering: 0.8,
            jevExfil: 3
          }
        }
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.terminalPalette).toBe('vivid')
    expect(read.modules.browser).toBe(false)
    expect(read.screen).toEqual({
      enabled: true,
      deterministic: true,
      jev: true,
      disabledChecks: [],
      thresholds: {
        deterministicFinding: 0.8,
        jevCombined: 0.8,
        jevInjection: 0.7,
        jevSteering: 0.8,
        jevExfil: 3
      }
    })
  })

  it('rejects invalid screen settings patches', () => {
    expect(screenSettingsPatchSchema.safeParse({ thresholds: { jevInjection: 0.4 } }).success).toBe(
      false
    )
    expect(screenSettingsPatchSchema.safeParse({ thresholds: { jevExfil: 5 } }).success).toBe(false)
    expect(
      screenSettingsPatchSchema.safeParse({
        disabledChecks: ['P1'],
        thresholds: { jevInjection: 0.9 }
      }).success
    ).toBe(true)
  })
})

describe('SettingsService updates', () => {
  it('defaults automatic stable checks to every 30 minutes', async () => {
    const service = new SettingsService(await tempFile())
    expect((await service.read()).updates).toEqual({
      autoCheck: true,
      intervalMinutes: 30,
      channel: 'stable'
    })
  })

  it('persists update settings and notifies the updater reschedule hook', async () => {
    const service = new SettingsService(await tempFile())
    const changed = vi.fn()
    service.onUpdatesChanged = changed
    const next = { autoCheck: false, intervalMinutes: 60, channel: 'prerelease' as const }

    const saved = await service.setPreference({ updates: next })

    expect(saved.updates).toEqual(next)
    expect((await service.read()).updates).toEqual(next)
    expect(changed).toHaveBeenCalledWith(next)
  })

  it('falls back only the updates block when stored update settings are invalid', async () => {
    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        terminalPalette: 'vivid',
        updates: { autoCheck: false, intervalMinutes: 1, channel: 'nightly' }
      }),
      'utf8'
    )
    const read = await new SettingsService(file).read()
    expect(read.terminalPalette).toBe('vivid')
    expect(read.updates).toEqual({ autoCheck: true, intervalMinutes: 30, channel: 'stable' })
  })

  it('uses a beta default channel for new services and invalid stored updates', async () => {
    const fresh = new SettingsService(await tempFile(), 'prerelease')
    expect((await fresh.read()).updates).toEqual({
      autoCheck: true,
      intervalMinutes: 30,
      channel: 'prerelease'
    })

    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        terminalPalette: 'vivid',
        updates: { autoCheck: false, intervalMinutes: 1, channel: 'nightly' }
      }),
      'utf8'
    )
    const read = await new SettingsService(file, 'prerelease').read()
    expect(read.terminalPalette).toBe('vivid')
    expect(read.updates).toEqual({
      autoCheck: true,
      intervalMinutes: 30,
      channel: 'prerelease'
    })
  })

  it('keeps an explicit saved channel over the default channel', async () => {
    const file = await tempFile()
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        modules: {},
        updates: { autoCheck: false, intervalMinutes: 60, channel: 'stable' }
      }),
      'utf8'
    )
    const read = await new SettingsService(file, 'prerelease').read()
    expect(read.updates).toEqual({ autoCheck: false, intervalMinutes: 60, channel: 'stable' })

    const service = new SettingsService(await tempFile(), 'prerelease')
    const saved = await service.setPreference({
      updates: { autoCheck: true, intervalMinutes: 30, channel: 'stable' }
    })
    expect(saved.updates).toMatchObject({ channel: 'stable' })
    expect((await service.read()).updates).toMatchObject({ channel: 'stable' })
  })
})

describe('SettingsService images folder', () => {
  it('sets a trimmed folder and clears it again', async () => {
    const service = new SettingsService(await tempFile())
    const folder = join(tmpdir(), 'Pictures', 'Agent images')

    expect((await service.setImagesRoot(`  ${folder}  `)).imagesRoot).toBe(folder)
    expect((await service.read()).imagesRoot).toBe(folder)

    expect((await service.setImagesRoot(null)).imagesRoot).toBeUndefined()
    expect((await service.read()).imagesRoot).toBeUndefined()
  })

  it('rejects a relative images folder', async () => {
    const service = new SettingsService(await tempFile())

    await expect(service.setImagesRoot('relative/images')).rejects.toThrow('absolute path')
    expect((await service.read()).imagesRoot).toBeUndefined()
  })
})

describe('SettingsService ACP profiles', () => {
  it('leaves an unset profile list absent so discovery can run', async () => {
    const service = new SettingsService(await tempFile())

    const read = await service.read()
    expect(read.acpProfiles).toBeUndefined()
    expect('acpProfiles' in read).toBe(false)
  })

  it('persists an explicit empty list instead of treating it as unset', async () => {
    const service = new SettingsService(await tempFile())

    expect((await setAcpProfiles(service, [])).acpProfiles).toEqual([])
    const read = await service.read()
    expect(read.acpProfiles).toEqual([])
    expect('acpProfiles' in read).toBe(true)
  })

  it('persists configured profiles across other preference changes', async () => {
    const service = new SettingsService(await tempFile())
    const profiles: AcpProfile[] = [
      {
        id: 'custom',
        name: 'Custom ACP',
        command: 'custom-acp',
        args: ['acp'],
        env: { TOKEN: 'abc' }
      }
    ]

    expect((await setAcpProfiles(service, profiles)).acpProfiles).toEqual(profiles)
    const next = await service.setPreference({ showOpenCodeAgents: false })
    expect(next.acpProfiles).toEqual(profiles)
    expect((await service.read()).acpProfiles).toEqual(profiles)
  })

  it('serializes concurrent preference writes so neither patch is lost', async () => {
    const service = new SettingsService(await tempFile())
    const [first, second] = await Promise.all([
      service.setPreference({ showOpenCodeAgents: false }),
      service.setPreference({ keepRunningInTray: true })
    ])
    expect(first.showOpenCodeAgents).toBe(false)
    expect(second.keepRunningInTray).toBe(true)
    const read = await service.read()
    expect(read.showOpenCodeAgents).toBe(false)
    expect(read.keepRunningInTray).toBe(true)
  })
})

describe('SettingsService claude path', () => {
  it('defaults to unset and sets a trimmed absolute executable path', async () => {
    const service = new SettingsService(await tempFile())
    const executable = join(tmpdir(), 'claude-bin', 'claude')

    expect((await service.read()).claudePath).toBeUndefined()
    expect((await setClaudePath(service, `  ${executable}  `)).claudePath).toBe(executable)
    expect((await service.read()).claudePath).toBe(executable)
  })

  it('overwrites and clears the claude path with null, empty or whitespace input', async () => {
    const service = new SettingsService(await tempFile())
    const first = join(tmpdir(), 'claude-bin', 'claude')
    const second = join(tmpdir(), 'other-bin', 'claude')

    await setClaudePath(service, first)
    expect((await setClaudePath(service, second)).claudePath).toBe(second)

    expect((await setClaudePath(service, null)).claudePath).toBeUndefined()
    expect((await service.read()).claudePath).toBeUndefined()

    await setClaudePath(service, first)
    expect((await setClaudePath(service, '')).claudePath).toBeUndefined()
    await setClaudePath(service, first)
    expect((await setClaudePath(service, '   ')).claudePath).toBeUndefined()
    expect((await service.read()).claudePath).toBeUndefined()
  })

  it('rejects a relative claude executable path without changing stored settings', async () => {
    const service = new SettingsService(await tempFile())
    const executable = join(tmpdir(), 'claude-bin', 'claude')

    await expect(setClaudePath(service, 'tools/claude')).rejects.toThrow(
      'Claude executable path must be absolute'
    )
    expect((await service.read()).claudePath).toBeUndefined()

    await setClaudePath(service, executable)
    await expect(setClaudePath(service, 'bin/claude')).rejects.toThrow(
      'Claude executable path must be absolute'
    )
    expect((await service.read()).claudePath).toBe(executable)
  })
})
