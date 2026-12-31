import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { acpAdapterId, type AcpProfile } from '../../shared/harness/acp'
import { cliExecutableCandidates, type CliInstallDirsSpec } from './cli-locate'

const AGY_PROFILE_ID = 'agy'
const AGY_PROFILE_NAME = 'Antigravity CLI (agy)'
const AGY_ARGS = ['acp', '--disable-telemetry']

const AGY_INSTALL_DIRS: CliInstallDirsSpec = {
  homeDirs: ['.gemini/bin'],
  windowsPrograms: [['Programs', 'Antigravity']],
  darwinDirs: [],
  unixTail: ['npmGlobal', 'bun', 'pnpmShare']
}

/** Inputs for localized ACP profile discovery. */
export interface AcpDiscoveryOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  home?: string
  exists?: (path: string) => boolean
}

/** Inputs for resolving a profile command against PATH and the filesystem. */
export interface AcpLocateOptions extends AcpDiscoveryOptions {
  cwd?: string
}

/** A resolved launch plan for one ACP profile. */
export interface AcpLaunchSpec {
  command: string
  args: string[]
  env: Record<string, string>
  /** Resolved executable path when one was found. */
  path?: string
}

function agyExecutableNames(platform: NodeJS.Platform): string[] {
  return platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy.bat'] : ['agy']
}

/**
 * When to use: first run or a fresh install with no saved ACP profiles should
 * find a locally installed ACP agent. Detects the Antigravity `agy` CLI on
 * PATH and in its home install directory, including the Windows `.gemini/bin`
 * layout; returns an empty list when nothing is installed.
 */
export function discoverAcpProfiles(options: AcpDiscoveryOptions = {}): AcpProfile[] {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const exists = options.exists ?? existsSync
  const candidates = cliExecutableCandidates({
    platform,
    env,
    home,
    names: agyExecutableNames,
    installDirs: AGY_INSTALL_DIRS
  })
  const found = candidates.find((candidate) => exists(candidate))
  if (!found) return []
  return [
    {
      id: AGY_PROFILE_ID,
      name: AGY_PROFILE_NAME,
      command: found,
      args: [...AGY_ARGS],
      env: {}
    }
  ]
}

/**
 * When to use: resolving which ACP launch profiles are active. Saved profiles
 * win, including an intentionally empty saved list; an absent setting falls
 * back to local discovery so detected agents appear without configuration.
 */
export function effectiveAcpProfiles(
  stored: AcpProfile[] | undefined,
  options: AcpDiscoveryOptions = {}
): AcpProfile[] {
  return stored !== undefined ? structuredClone(stored) : discoverAcpProfiles(options)
}

function expandHome(value: string, home: string): string {
  if (value === '~') return home
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(home, value.slice(2))
  return value
}

function pathLike(command: string): boolean {
  return /[\\/]/.test(command) || /^[A-Za-z]:/.test(command)
}

function windowsExtensions(env: NodeJS.ProcessEnv): string[] {
  const raw = env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD'
  const values = raw
    .split(';')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
  return [...new Set(['', '.exe', '.cmd', '.bat', '.com', ...values])]
}

function commandCandidates(
  command: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  baseDir?: string
): string[] {
  const suffixes = platform === 'win32' ? windowsExtensions(env) : ['']
  const base = baseDir ? resolve(baseDir, command) : command
  return suffixes.map((suffix) =>
    suffix && base.toLowerCase().endsWith(suffix) ? base : `${base}${suffix}`
  )
}

function searchDirs(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  const raw = platform === 'win32' ? (env.PATH ?? env.Path ?? '') : (env.PATH ?? '')
  return raw
    .split(delimiter)
    .map((entry) => entry.replace(/^"|"$/g, '').trim())
    .filter(Boolean)
}

/** Locate a profile's executable, accepting PATH names and home-relative paths. */
export function locateAcpCommand(
  profile: Pick<AcpProfile, 'command'>,
  options: AcpLocateOptions = {}
): string | null {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const exists = options.exists ?? existsSync
  const expanded = expandHome(profile.command.trim(), home)
  if (!expanded) return null
  if (pathLike(expanded)) {
    const base = resolve(options.cwd ?? process.cwd(), expanded)
    for (const candidate of commandCandidates(base, platform, env)) {
      if (exists(candidate)) return candidate
    }
    return null
  }
  for (const dir of searchDirs(platform, env)) {
    for (const candidate of commandCandidates(expanded, platform, env, dir)) {
      if (exists(candidate)) return candidate
    }
  }
  return null
}

/**
 * When to use: opening or probing an ACP profile. Resolves its command to an
 * executable path (or throws a clear config error), keeps configured args, and
 * merges configured environment variables over the inherited environment.
 */
export function resolveAcpLaunch(
  profile: AcpProfile,
  options: AcpLocateOptions = {}
): AcpLaunchSpec {
  const found = locateAcpCommand(profile, options)
  if (!found) {
    throw new Error(`ACP profile "${profile.name}" command not found: ${profile.command}`)
  }
  return {
    command: found,
    args: [...profile.args],
    env: { ...profile.env },
    path: found
  }
}

/** Return the adapter id for a profile; kept here so callers share one rule. */
export function acpProfileAdapterId(profile: AcpProfile): string {
  return acpAdapterId(profile.id)
}
