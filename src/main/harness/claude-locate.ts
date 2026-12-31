import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { cliExecutableCandidates, type CliInstallDirsSpec } from './cli-locate'

/** How to launch the Claude Code CLI on this machine. */
export interface ClaudeLaunchSpec {
  /** Absolute path to the user's Claude Code executable. */
  path: string
  /** Whether the path came from an explicit Settings override or discovery. */
  source: 'manual' | 'discovered'
  /** Lead args for Windows `.cmd`/`.bat` shims launched through the system shell. */
  args: string[]
  /** Whether spawning needs a shell (Windows npm `.cmd` shims). */
  shell: boolean
}

/** Inputs used to discover the Claude Code CLI across Windows, macOS and Linux. */
export interface ClaudeLocateOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  exists?: (path: string) => boolean
  /** Manual executable path from Settings; when set it wins over discovery. */
  manualPath?: string | null
}

function executableNames(platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? ['claude.exe', 'claude.cmd', 'claude.bat'] : ['claude']
}

const NPM_CLI_PATH = join('node_modules', '@anthropic-ai', 'claude-code', 'cli.js')

const CLAUDE_INSTALL_DIRS: CliInstallDirsSpec = {
  homeDirs: ['.claude/local'],
  windowsPrograms: [['Programs', 'Claude'], ['Programs', 'claude'], ['AnthropicClaude']],
  darwinDirs: [
    '/Applications/Claude Code.app/Contents/MacOS',
    '/Applications/Claude Code.app/Contents/Resources',
    '/Applications/Claude.app/Contents/MacOS'
  ],
  darwinTail: ['npmGlobal', 'pnpmLib', 'bun'],
  unixTail: ['npmGlobal', 'pnpmShare', 'bun']
}

/** Build the ordered Claude Code executable candidates for a platform. */
export function claudeExecutableCandidates(options: ClaudeLocateOptions = {}): string[] {
  const manual = options.manualPath?.trim()
  if (manual) return [manual]
  return cliExecutableCandidates({
    ...options,
    names: executableNames,
    installDirs: CLAUDE_INSTALL_DIRS
  })
}

/**
 * When to use: launching, probing or configuring Claude Code. Resolves a manual
 * Settings override first, then PATH plus each platform's native/npm/pnpm
 * install locations. Returns null when no executable exists or the OS is unsupported.
 */
export function resolveClaudeLaunch(options: ClaudeLocateOptions = {}): ClaudeLaunchSpec | null {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32' && platform !== 'darwin' && platform !== 'linux') return null
  const exists = options.exists ?? existsSync
  const manual = options.manualPath?.trim()
  for (const candidate of claudeExecutableCandidates(options)) {
    if (!exists(candidate)) continue
    const source = manual ? 'manual' : 'discovered'
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(candidate)) {
      const js = join(dirname(candidate), NPM_CLI_PATH)
      if (exists(js)) return { path: js, source, args: [], shell: false }
      return { path: candidate, source, args: [], shell: true }
    }
    return { path: candidate, source, args: [], shell: false }
  }
  return null
}
