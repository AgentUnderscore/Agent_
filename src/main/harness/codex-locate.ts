import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

/** How to launch the Codex CLI on this machine. */
export interface CodexLaunchSpec {
  /** Executable or shell-quoted command passed to `spawn`. */
  command: string
  /** Leading arguments inserted before the app-server subcommand. */
  args: string[]
  shell: boolean
  /** Resolved executable path when discovery found one. */
  path?: string
}

/** Inputs used to discover the Codex CLI across Windows, macOS and Linux. */
export interface CodexLocateOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  exists?: (path: string) => boolean
  execPath?: string
}

const NPM_JS_PATH = join('node_modules', '@openai', 'codex', 'bin', 'codex.js')

function executableNames(platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? ['codex.cmd', 'codex.exe', 'codex.bat'] : ['codex']
}

function installDirs(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string): string[] {
  const dirs = [join(home, '.local', 'bin'), join(home, '.codex', 'bin')]
  if (platform === 'win32') {
    const appData = env.APPDATA
    const localAppData = env.LOCALAPPDATA
    if (appData) dirs.push(join(appData, 'npm'))
    if (localAppData) {
      dirs.push(
        join(localAppData, 'pnpm'),
        join(localAppData, 'Programs', 'Codex'),
        join(localAppData, 'Programs', 'OpenAI', 'Codex'),
        join(localAppData, 'Microsoft', 'WindowsApps')
      )
    }
    dirs.push(join(home, '.bun', 'bin'))
    return dirs
  }
  if (platform === 'darwin') {
    dirs.push(
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/Applications/Codex.app/Contents/Resources',
      '/Applications/Codex.app/Contents/MacOS',
      join(home, '.bun', 'bin'),
      join(home, 'Library', 'pnpm')
    )
    return dirs
  }
  dirs.push(
    '/usr/local/bin',
    '/usr/bin',
    '/snap/bin',
    join(home, '.npm-global', 'bin'),
    join(home, '.bun', 'bin'),
    join(home, '.local', 'share', 'pnpm')
  )
  return dirs
}

/** Build the ordered Codex executable candidates for a platform. */
export function codexExecutableCandidates(options: CodexLocateOptions = {}): string[] {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const names = executableNames(platform)
  const seen = new Set<string>()
  const candidates: string[] = []
  const addDir = (dir: string): void => {
    if (!dir) return
    for (const name of names) {
      const full = join(dir, name)
      const key = platform === 'win32' ? full.toLowerCase() : full
      if (seen.has(key)) continue
      seen.add(key)
      candidates.push(full)
    }
  }
  const pathValue = platform === 'win32' ? (env.PATH ?? env.Path ?? '') : (env.PATH ?? '')
  for (const entry of pathValue.split(delimiter)) addDir(entry.replace(/^"|"$/g, ''))
  for (const dir of installDirs(platform, env, home)) addDir(dir)
  return candidates
}

function launchForPath(
  executable: string,
  platform: NodeJS.Platform,
  exists: (path: string) => boolean,
  execPath: string
): CodexLaunchSpec {
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(executable)) {
    const js = join(dirname(executable), NPM_JS_PATH)
    if (exists(js)) {
      return { command: execPath, args: [js], shell: false, path: executable }
    }
    return { command: `"${executable}"`, args: [], shell: true, path: executable }
  }
  return { command: executable, args: [], shell: false, path: executable }
}

/**
 * When to use: launching or probing the Codex CLI. Scans PATH plus platform
 * install locations and resolves npm Windows shims to their packaged JS entry.
 */
export function resolveCodexLaunch(options: CodexLocateOptions = {}): CodexLaunchSpec {
  const platform = options.platform ?? process.platform
  const exists = options.exists ?? existsSync
  const execPath = options.execPath ?? process.execPath
  for (const candidate of codexExecutableCandidates(options)) {
    if (exists(candidate)) return launchForPath(candidate, platform, exists, execPath)
  }
  return { command: 'codex', args: [], shell: platform === 'win32' }
}
