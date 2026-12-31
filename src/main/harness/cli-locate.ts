import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

/** A known trailing user install location used by harness CLIs. */
export type CliTailDir = 'npmGlobal' | 'pnpmLib' | 'pnpmShare' | 'bun'

/** Harness-specific install directory configuration for each platform. */
export interface CliInstallDirsSpec {
  /** Harness-specific home-relative folders placed after ~/.local/bin. */
  homeDirs: string[]
  /** Harness-specific program folders under LOCALAPPDATA on Windows. */
  windowsPrograms?: string[][]
  /** Harness-specific app bundle folders on macOS after Homebrew/local bins. */
  darwinDirs?: string[]
  /** macOS trailing dirs for npm/pnpm/bun installs. */
  darwinTail?: CliTailDir[]
  /** POSIX trailing dirs for npm/pnpm/bun installs. */
  unixTail?: CliTailDir[]
}

/** Inputs for building ordered CLI executable candidates from PATH and install dirs. */
export interface CliCandidateOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  names: (platform: NodeJS.Platform) => string[]
  installDirs: CliInstallDirsSpec
}

function tailDir(home: string, key: CliTailDir): string {
  switch (key) {
    case 'npmGlobal':
      return join(home, '.npm-global', 'bin')
    case 'pnpmLib':
      return join(home, 'Library', 'pnpm')
    case 'pnpmShare':
      return join(home, '.local', 'share', 'pnpm')
    case 'bun':
      return join(home, '.bun', 'bin')
  }
}

/** Build the ordered platform install directories for one harness CLI. */
export function cliInstallDirs(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
  spec: CliInstallDirsSpec
): string[] {
  const dirs = [
    join(home, '.local', 'bin'),
    ...spec.homeDirs.map((dir) => join(home, ...dir.split('/')))
  ]
  if (platform === 'win32') {
    const appData = env.APPDATA
    const localAppData = env.LOCALAPPDATA
    if (appData) dirs.push(join(appData, 'npm'))
    if (localAppData) {
      dirs.push(join(localAppData, 'pnpm'))
      for (const segments of spec.windowsPrograms ?? []) {
        dirs.push(join(localAppData, ...segments))
      }
      dirs.push(join(localAppData, 'Microsoft', 'WindowsApps'))
    }
    dirs.push(tailDir(home, 'bun'))
    return dirs
  }
  if (platform === 'darwin') {
    dirs.push('/opt/homebrew/bin', '/usr/local/bin')
    for (const dir of spec.darwinDirs ?? []) dirs.push(dir)
    for (const key of spec.darwinTail ?? []) dirs.push(tailDir(home, key))
    return dirs
  }
  dirs.push('/usr/local/bin', '/usr/bin', '/snap/bin')
  for (const key of spec.unixTail ?? []) dirs.push(tailDir(home, key))
  return dirs
}

/** Build ordered executable candidates from PATH plus platform install directories. */
export function cliExecutableCandidates(options: CliCandidateOptions): string[] {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const names = options.names(platform)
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
  for (const dir of cliInstallDirs(platform, env, home, options.installDirs)) addDir(dir)
  return candidates
}
