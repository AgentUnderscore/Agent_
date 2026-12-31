import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { claudeExecutableCandidates, resolveClaudeLaunch } from './claude-locate'

const WINDOWS_HOME = 'C:\\Users\\me'
const WINDOWS_ENV = {
  PATH: `C:\\Tools\\bin${delimiter}C:\\Tools\\bin${delimiter}"C:\\Quoted Bin"`,
  APPDATA: 'C:\\Users\\me\\AppData\\Roaming',
  LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local'
}

describe('claudeExecutableCandidates', () => {
  it('orders Windows PATH shims before install locations and dedupes case-insensitively', () => {
    const candidates = claudeExecutableCandidates({
      platform: 'win32',
      env: WINDOWS_ENV,
      home: WINDOWS_HOME
    })

    expect(candidates.slice(0, 3)).toEqual([
      join('C:\\Tools\\bin', 'claude.exe'),
      join('C:\\Tools\\bin', 'claude.cmd'),
      join('C:\\Tools\\bin', 'claude.bat')
    ])
    expect(candidates.slice(3, 6)).toEqual([
      join('C:\\Quoted Bin', 'claude.exe'),
      join('C:\\Quoted Bin', 'claude.cmd'),
      join('C:\\Quoted Bin', 'claude.bat')
    ])
    expect(candidates).toContain(join(WINDOWS_ENV.APPDATA, 'npm', 'claude.cmd'))
    expect(candidates).toContain(join(WINDOWS_ENV.LOCALAPPDATA, 'pnpm', 'claude.cmd'))
    expect(candidates).toContain(
      join(WINDOWS_ENV.LOCALAPPDATA, 'Programs', 'Claude', 'claude.cmd')
    )
    expect(candidates).toContain(join(WINDOWS_HOME, '.local', 'bin', 'claude.cmd'))
    expect(candidates).toContain(join(WINDOWS_HOME, '.claude', 'local', 'claude.cmd'))
    expect(candidates).toContain(join(WINDOWS_HOME, '.bun', 'bin', 'claude.cmd'))
    const keys = candidates.map((candidate) => candidate.toLowerCase())
    expect(new Set(keys).size).toBe(candidates.length)
  })

  it('reads env.Path on Windows when PATH is absent', () => {
    const candidates = claudeExecutableCandidates({
      platform: 'win32',
      env: { Path: 'C:\\OnlyPath', APPDATA: WINDOWS_ENV.APPDATA },
      home: WINDOWS_HOME
    })

    expect(candidates[0]).toBe(join('C:\\OnlyPath', 'claude.exe'))
  })

  it('lists PATH and Linux install directories with the bare claude name', () => {
    const candidates = claudeExecutableCandidates({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      home: '/home/me'
    })

    expect(candidates[0]).toBe(join('/usr/bin', 'claude'))
    expect(candidates).toContain(join('/home/me', '.local', 'bin', 'claude'))
    expect(candidates).toContain(join('/home/me', '.claude', 'local', 'claude'))
    expect(candidates).toContain(join('/home/me', '.npm-global', 'bin', 'claude'))
    expect(candidates).toContain(join('/usr/local/bin', 'claude'))
    expect(candidates).not.toContain(join('/usr/bin', 'claude.cmd'))
  })

  it('includes Homebrew and app bundle directories on macOS', () => {
    const candidates = claudeExecutableCandidates({
      platform: 'darwin',
      env: { PATH: '' },
      home: '/Users/me'
    })

    expect(candidates[0]).toBe(join('/Users/me', '.local', 'bin', 'claude'))
    expect(candidates).toContain(join('/opt/homebrew/bin', 'claude'))
    expect(candidates).toContain(join('/usr/local/bin', 'claude'))
    expect(candidates).toContain(
      join('/Applications/Claude Code.app/Contents/MacOS', 'claude')
    )
    expect(candidates).toContain(join('/Users/me', 'Library', 'pnpm', 'claude'))
    expect(candidates.indexOf(join('/opt/homebrew/bin', 'claude'))).toBeLessThan(
      candidates.indexOf(join('/usr/local/bin', 'claude'))
    )
  })

  it('returns only the trimmed manual path when an override is set', () => {
    const candidates = claudeExecutableCandidates({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      home: '/home/me',
      manualPath: '  /custom/claude  '
    })

    expect(candidates).toEqual(['/custom/claude'])
  })
})

describe('resolveClaudeLaunch', () => {
  it('returns the first existing POSIX executable without a shell', () => {
    const target = join('/opt/tools', 'claude')
    const spec = resolveClaudeLaunch({
      platform: 'linux',
      env: { PATH: '/opt/tools' },
      home: '/home/me',
      exists: (candidate) => candidate === target
    })

    expect(spec).toEqual({ path: target, source: 'discovered', args: [], shell: false })
  })

  it('prefers the manual path override over PATH candidates and marks it manual', () => {
    const manual = '/custom/bin/claude'
    const onPath = join('/usr/bin', 'claude')
    const spec = resolveClaudeLaunch({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      home: '/home/me',
      manualPath: manual,
      exists: (candidate) => candidate === manual || candidate === onPath
    })

    expect(spec).toEqual({ path: manual, source: 'manual', args: [], shell: false })
  })

  it('does not fall back to PATH when the manual override is missing', () => {
    const spec = resolveClaudeLaunch({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      home: '/home/me',
      manualPath: '/missing/claude',
      exists: (candidate) => candidate === join('/usr/bin', 'claude')
    })

    expect(spec).toBeNull()
  })

  it('prefers the earlier candidate when several executables exist', () => {
    const first = join('C:\\Tools\\bin', 'claude.exe')
    const second = join('C:\\Tools\\bin', 'claude.cmd')
    const spec = resolveClaudeLaunch({
      platform: 'win32',
      env: WINDOWS_ENV,
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === first || candidate === second
    })

    expect(spec).toEqual({ path: first, source: 'discovered', args: [], shell: false })
  })

  it('resolves a Windows npm .cmd shim to the sibling cli.js when present', () => {
    const shim = join('C:\\Users\\me\\AppData\\Roaming\\npm', 'claude.cmd')
    const js = join(
      dirname(shim),
      'node_modules',
      '@anthropic-ai',
      'claude-code',
      'cli.js'
    )
    const spec = resolveClaudeLaunch({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' },
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === shim || candidate === js
    })

    expect(spec).toEqual({ path: js, source: 'discovered', args: [], shell: false })
  })

  it('resolves a manual Windows .bat shim to cli.js while keeping the manual source', () => {
    const shim = join('C:\\Tools', 'claude.bat')
    const js = join(
      dirname(shim),
      'node_modules',
      '@anthropic-ai',
      'claude-code',
      'cli.js'
    )
    const spec = resolveClaudeLaunch({
      platform: 'win32',
      env: {},
      home: WINDOWS_HOME,
      manualPath: shim,
      exists: (candidate) => candidate === shim || candidate === js
    })

    expect(spec).toEqual({ path: js, source: 'manual', args: [], shell: false })
  })

  it('keeps a Windows .cmd shim with a shell when no sibling cli.js exists', () => {
    const shim = join('C:\\Users\\me\\AppData\\Roaming\\npm', 'claude.cmd')
    const spec = resolveClaudeLaunch({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' },
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === shim
    })

    expect(spec).toEqual({ path: shim, source: 'discovered', args: [], shell: true })
  })

  it('launches a Windows .exe directly without a shell', () => {
    const exe = join('C:\\Tools\\bin', 'claude.exe')
    const spec = resolveClaudeLaunch({
      platform: 'win32',
      env: WINDOWS_ENV,
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === exe
    })

    expect(spec).toEqual({ path: exe, source: 'discovered', args: [], shell: false })
  })

  it('returns null when nothing is found or the platform is unsupported', () => {
    expect(
      resolveClaudeLaunch({
        platform: 'linux',
        env: {},
        home: '/home/me',
        exists: () => false
      })
    ).toBeNull()
    expect(
      resolveClaudeLaunch({
        platform: 'aix',
        env: {},
        home: '/home/me',
        exists: () => true
      })
    ).toBeNull()
  })
})
