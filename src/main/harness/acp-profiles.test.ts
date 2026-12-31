import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AcpProfile } from '../../shared/harness/acp'
import {
  acpProfileAdapterId,
  discoverAcpProfiles,
  effectiveAcpProfiles,
  locateAcpCommand,
  resolveAcpLaunch
} from './acp-profiles'

const AGY_ARGS = ['acp', '--disable-telemetry']

function profile(overrides: Partial<AcpProfile> = {}): AcpProfile {
  return {
    id: 'custom',
    name: 'Custom ACP',
    command: 'custom-acp',
    args: [],
    env: {},
    ...overrides
  }
}

describe('discoverAcpProfiles', () => {
  it('detects the Windows home install under ~/.gemini/bin/agy.exe', () => {
    const home = 'C:\\Users\\me'
    const agy = join(home, '.gemini', 'bin', 'agy.exe')
    const profiles = discoverAcpProfiles({
      platform: 'win32',
      env: {},
      home,
      exists: (candidate) => candidate === agy
    })

    expect(profiles).toEqual([
      {
        id: 'agy',
        name: 'Antigravity CLI (agy)',
        command: agy,
        args: AGY_ARGS,
        env: {}
      }
    ])
  })

  it('detects an agy executable on PATH with Windows extensions', () => {
    const dir = resolve('tools-bin')
    const agyCmd = `${join(dir, 'agy')}.cmd`
    const profiles = discoverAcpProfiles({
      platform: 'win32',
      env: { PATH: dir },
      home: join('/unused-home'),
      exists: (candidate) => candidate === agyCmd
    })

    expect(profiles).toHaveLength(1)
    expect(profiles[0]).toMatchObject({ id: 'agy', command: agyCmd, args: AGY_ARGS })
  })

  it('finds a bare agy executable in POSIX PATH order', () => {
    const first = join('/opt/one', 'agy')
    const profiles = discoverAcpProfiles({
      platform: 'linux',
      env: { PATH: join('/opt/one') },
      home: join('/home/me'),
      exists: (candidate) => candidate === first
    })

    expect(profiles.map((item) => item.command)).toEqual([first])
    expect(profiles[0]?.args).toEqual(AGY_ARGS)
  })

  it('returns an empty list when no agent executable exists', () => {
    expect(
      discoverAcpProfiles({
        platform: 'win32',
        env: {},
        home: 'C:\\Users\\me',
        exists: () => false
      })
    ).toEqual([])
  })
})

describe('effectiveAcpProfiles', () => {
  it('returns a deep copy of saved profiles and still allows an empty saved list', () => {
    const stored = [profile({ args: ['--flag'], env: { TOKEN: 'a' } })]
    const chosen = effectiveAcpProfiles(stored, { exists: () => true })
    expect(chosen).toEqual(stored)
    chosen[0]!.args.push('mutated')
    chosen[0]!.env.TOKEN = 'mutated'
    expect(stored[0]?.args).toEqual(['--flag'])
    expect(stored[0]?.env.TOKEN).toBe('a')

    expect(effectiveAcpProfiles([], { exists: () => true })).toEqual([])
  })

  it('falls back to local discovery when the setting is absent', () => {
    const agy = join('/home/me', '.local', 'bin', 'agy')
    const chosen = effectiveAcpProfiles(undefined, {
      platform: 'linux',
      env: { PATH: '' },
      home: join('/home/me'),
      exists: (candidate) => candidate === agy
    })
    expect(chosen).toHaveLength(1)
    expect(chosen[0]).toMatchObject({ id: 'agy', command: agy })
  })
})

describe('locateAcpCommand', () => {
  it('resolves a PATH command using PATHEXT and ignores quoted PATH entries', () => {
    const dir = resolve('fake-tools')
    const expected = `${join(dir, 'agy')}.abc`
    const found = locateAcpCommand(
      { command: 'agy' },
      {
        platform: 'win32',
        env: { PATH: `"${dir}"`, PATHEXT: '.ABC' },
        home: join('/home'),
        exists: (candidate) => candidate === expected
      }
    )
    expect(found).toBe(expected)
  })

  it('resolves home-relative commands for ~ and ~/ forms', () => {
    const home = resolve('fake-home')
    const expected = resolve(home, 'bin', 'agy')
    expect(
      locateAcpCommand(
        { command: '~/bin/agy' },
        {
          platform: process.platform,
          env: { PATH: '' },
          home,
          exists: (candidate) => candidate === expected
        }
      )
    ).toBe(expected)
    expect(
      locateAcpCommand(
        { command: '~' },
        {
          platform: process.platform,
          env: { PATH: '' },
          home,
          exists: (candidate) => candidate === home
        }
      )
    ).toBe(home)
  })

  it('resolves path-like commands against the supplied cwd without duplicating extensions', () => {
    const cwd = resolve('work-folder')
    const expected = join(cwd, 'bin', 'agy.exe')
    const found = locateAcpCommand(
      { command: join('.', 'bin', 'agy.exe') },
      {
        platform: 'win32',
        env: {},
        home: join('/home'),
        cwd,
        exists: (candidate) => candidate === expected
      }
    )
    expect(found).toBe(expected)
  })

  it('returns null for blank commands, missing files and an empty PATH', () => {
    expect(locateAcpCommand({ command: '   ' }, { exists: () => true })).toBeNull()
    expect(
      locateAcpCommand(
        { command: join(resolve('nowhere'), 'agy') },
        { exists: () => false }
      )
    ).toBeNull()
    expect(
      locateAcpCommand(
        { command: 'agy' },
        { platform: process.platform, env: { PATH: '' }, exists: () => true }
      )
    ).toBeNull()
  })
})

describe('resolveAcpLaunch', () => {
  it('returns the located command, copied args and configured env overrides', () => {
    const dir = resolve('launch-tools')
    const found = join(dir, 'agy')
    const original = profile({ command: 'agy', args: ['acp', '--verbose'], env: { ACP_TOKEN: 'abc' } })
    const launch = resolveAcpLaunch(original, {
      platform: process.platform,
      env: { PATH: dir },
      home: join('/home'),
      exists: (candidate) => candidate === found
    })

    expect(launch).toEqual({
      command: found,
      args: ['acp', '--verbose'],
      env: { ACP_TOKEN: 'abc' },
      path: found
    })
    launch.args.push('mutated')
    launch.env.ACP_TOKEN = 'mutated'
    expect(original.args).toEqual(['acp', '--verbose'])
    expect(original.env.ACP_TOKEN).toBe('abc')
  })

  it('throws a clear config error when the command cannot be located', () => {
    const missing = join(resolve('missing-dir'), 'agy')
    expect(() =>
      resolveAcpLaunch(profile({ name: 'Work ACP', command: missing }), {
        exists: () => false
      })
    ).toThrow(`ACP profile "Work ACP" command not found: ${missing}`)
  })

  it('builds the adapter id with the shared acp: rule', () => {
    expect(acpProfileAdapterId(profile({ id: 'team-agent' }))).toBe('acp:team-agent')
  })
})
