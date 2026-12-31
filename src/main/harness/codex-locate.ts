import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { cliExecutableCandidates, type CliInstallDirsSpec } from './cli-locate'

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

const CODEX_INSTALL_DIRS: CliInstallDirsSpec = {
  homeDirs: ['.codex/bin'],
  windowsPrograms: [['Programs', 'Codex'], ['Programs', 'OpenAI', 'Codex']],
  darwinDirs: [
    '/Applications/Codex.app/Contents/Resources',
    '/Applications/Codex.app/Contents/MacOS'
  ],
  darwinTail: ['bun', 'pnpmLib'],
  unixTail: ['npmGlobal', 'bun', 'pnpmShare']
}

/** Build the ordered Codex executable candidates for a platform. */
export function codexExecutableCandidates(options: CodexLocateOptions = {}): string[] {
  return cliExecutableCandidates({
    ...options,
    names: executableNames,
    installDirs: CODEX_INSTALL_DIRS
  })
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
