import { spawn, type ChildProcess } from 'node:child_process'

/** Options for spawning a resolved CLI process with stdio pipes. */
export interface CliSpawnOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  spawnFn?: typeof spawn
}

/** One resolved CLI launch shape passed to `spawn`. */
export interface CliLaunch {
  command: string
  args: string[]
  /** Set for Windows shell-script shims launched through `cmd.exe /s /c`. */
  windowsVerbatimArguments?: boolean
}

/** Windows command-script extensions that need `cmd.exe` to launch. */
const WINDOWS_SHELL_SCRIPT_RE = /\.(?:cmd|bat)$/i

function quoteWindowsArg(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`
}

/**
 * When to use: launching a CLI command whose path or args may contain spaces
 * on Windows. `.cmd`/`.bat` shims go through `cmd.exe /d /s /c` with every
 * argument quoted and verbatim argv; everything else stays a direct spawn.
 */
export function resolveCliLaunch(
  command: string,
  args: string[],
  options: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {}
): CliLaunch {
  const platform = options.platform ?? process.platform
  if (platform !== 'win32' || !WINDOWS_SHELL_SCRIPT_RE.test(command)) {
    return { command, args }
  }
  const env = options.env ?? process.env
  const comspec = env.ComSpec || env.COMSPEC || 'cmd.exe'
  const line = [command, ...args].map(quoteWindowsArg).join(' ')
  return {
    command: comspec,
    args: ['/d', '/s', '/c', `"${line}"`],
    windowsVerbatimArguments: true
  }
}

/**
 * When to use: a harness session needs to spawn a CLI process on Windows,
 * macOS or Linux. Resolves the command (including Windows `.cmd`/`.bat` shims),
 * spawns it with stdio pipes in its own process group on POSIX, and tolerates
 * stream errors so a dying child cannot crash the app.
 */
export function spawnCliProcess(
  command: string,
  args: string[],
  options: CliSpawnOptions = {}
): ChildProcess {
  const platform = options.platform ?? process.platform
  const spawnFn = options.spawnFn ?? spawn
  const launch = resolveCliLaunch(command, args, { platform })
  const child = spawnFn(launch.command, launch.args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    shell: false,
    ...(launch.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    detached: platform !== 'win32'
  })
  child.on('error', () => undefined)
  child.stdin?.on('error', () => undefined)
  child.stdout?.on('error', () => undefined)
  child.stderr?.on('error', () => undefined)
  return child
}
