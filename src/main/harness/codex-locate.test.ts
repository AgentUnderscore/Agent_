import { delimiter, dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { codexExecutableCandidates, resolveCodexLaunch } from './codex-locate'

const WINDOWS_HOME = 'C:\\Users\\me'
const WINDOWS_ENV = {
  PATH: `C:\\Tools\\bin${delimiter}C:\\Tools\\bin${delimiter}"C:\\Quoted Bin"`,
  APPDATA: 'C:\\Users\\me\\AppData\\Roaming',
  LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local'
}

describe('codexExecutableCandidates', () => {
  it('orders Windows PATH shims before install locations and dedupes case-insensitively', () => {
    const candidates = codexExecutableCandidates({
      platform: 'win32',
      env: WINDOWS_ENV,
      home: WINDOWS_HOME
    })

    expect(candidates.slice(0, 3)).toEqual([
      join('C:\\Tools\\bin', 'codex.cmd'),
      join('C:\\Tools\\bin', 'codex.exe'),
      join('C:\\Tools\\bin', 'codex.bat')
    ])
    expect(candidates.slice(3, 6)).toEqual([
      join('C:\\Quoted Bin', 'codex.cmd'),
      join('C:\\Quoted Bin', 'codex.exe'),
      join('C:\\Quoted Bin', 'codex.bat')
    ])
    expect(candidates).toContain(join(WINDOWS_ENV.APPDATA, 'npm', 'codex.cmd'))
    expect(candidates).toContain(
      join(WINDOWS_ENV.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'codex.cmd')
    )
    expect(candidates).toContain(join(WINDOWS_HOME, '.local', 'bin', 'codex.cmd'))
    expect(candidates).toContain(join(WINDOWS_HOME, '.bun', 'bin', 'codex.cmd'))
    const keys = candidates.map((candidate) => candidate.toLowerCase())
    expect(new Set(keys).size).toBe(candidates.length)
  })

  it('reads env.Path on Windows when PATH is absent', () => {
    const candidates = codexExecutableCandidates({
      platform: 'win32',
      env: { Path: 'C:\\OnlyPath', APPDATA: WINDOWS_ENV.APPDATA },
      home: WINDOWS_HOME
    })

    expect(candidates[0]).toBe(join('C:\\OnlyPath', 'codex.cmd'))
  })

  it('lists PATH and Linux install directories with the bare codex name', () => {
    const candidates = codexExecutableCandidates({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      home: '/home/me'
    })

    expect(candidates[0]).toBe(join('/usr/bin', 'codex'))
    expect(candidates).toContain(join('/home/me', '.local', 'bin', 'codex'))
    expect(candidates).toContain(join('/home/me', '.npm-global', 'bin', 'codex'))
    expect(candidates).toContain(join('/home/me', '.local', 'share', 'pnpm', 'codex'))
    expect(candidates).not.toContain(join('/usr/bin', 'codex.cmd'))
  })

  it('includes Homebrew and app bundle directories on macOS', () => {
    const candidates = codexExecutableCandidates({
      platform: 'darwin',
      env: { PATH: '' },
      home: '/Users/me'
    })

    expect(candidates[0]).toBe(join('/Users/me', '.local', 'bin', 'codex'))
    expect(candidates).toContain(join('/opt/homebrew/bin', 'codex'))
    expect(candidates).toContain(join('/usr/local/bin', 'codex'))
    expect(candidates).toContain(join('/Applications/Codex.app/Contents/MacOS', 'codex'))
    expect(candidates).toContain(join('/Users/me', 'Library', 'pnpm', 'codex'))
    expect(candidates.indexOf(join('/opt/homebrew/bin', 'codex'))).toBeLessThan(
      candidates.indexOf(join('/usr/local/bin', 'codex'))
    )
  })
})

describe('resolveCodexLaunch', () => {
  it('returns the first existing POSIX executable without a shell', () => {
    const target = join('/opt/tools', 'codex')
    const spec = resolveCodexLaunch({
      platform: 'linux',
      env: { PATH: '/opt/tools' },
      home: '/home/me',
      exists: (candidate) => candidate === target,
      execPath: '/usr/bin/node'
    })

    expect(spec).toEqual({ command: target, args: [], shell: false, path: target })
  })

  it('prefers the earlier candidate when several executables exist', () => {
    const first = join('C:\\Tools\\bin', 'codex.cmd')
    const second = join('C:\\Tools\\bin', 'codex.exe')
    const spec = resolveCodexLaunch({
      platform: 'win32',
      env: WINDOWS_ENV,
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === first || candidate === second,
      execPath: 'C:\\node\\node.exe'
    })

    expect(spec).toEqual({ command: `"${first}"`, args: [], shell: true, path: first })
  })

  it('resolves a Windows npm .cmd shim to its bundled node script', () => {
    const shim = join('C:\\Users\\me\\AppData\\Roaming\\npm', 'codex.cmd')
    const js = join(dirname(shim), 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    const spec = resolveCodexLaunch({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' },
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === shim || candidate === js,
      execPath: 'C:\\node\\node.exe'
    })

    expect(spec).toEqual({
      command: 'C:\\node\\node.exe',
      args: [js],
      shell: false,
      path: shim
    })
  })

  it('quotes a Windows .cmd shim and enables shell when no JS entry is present', () => {
    const shim = join('C:\\Users\\me\\AppData\\Roaming\\npm', 'codex.cmd')
    const spec = resolveCodexLaunch({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' },
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === shim,
      execPath: 'C:\\node\\node.exe'
    })

    expect(spec).toEqual({
      command: `"${shim}"`,
      args: [],
      shell: true,
      path: shim
    })
  })

  it('launches a Windows .exe directly without a shell', () => {
    const exe = join('C:\\Tools\\bin', 'codex.exe')
    const spec = resolveCodexLaunch({
      platform: 'win32',
      env: WINDOWS_ENV,
      home: WINDOWS_HOME,
      exists: (candidate) => candidate === exe,
      execPath: 'C:\\node\\node.exe'
    })

    expect(spec).toEqual({ command: exe, args: [], shell: false, path: exe })
  })

  it('falls back to a bare codex command with shell only on Windows', () => {
    const windows = resolveCodexLaunch({
      platform: 'win32',
      env: {},
      home: WINDOWS_HOME,
      exists: () => false,
      execPath: 'C:\\node\\node.exe'
    })
    expect(windows).toEqual({ command: 'codex', args: [], shell: true })

    const linux = resolveCodexLaunch({
      platform: 'linux',
      env: {},
      home: '/home/me',
      exists: () => false,
      execPath: '/usr/bin/node'
    })
    expect(linux).toEqual({ command: 'codex', args: [], shell: false })
  })
})
