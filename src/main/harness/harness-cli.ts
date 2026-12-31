import { spawn, type ChildProcess } from 'node:child_process'
import type { HarnessProbeResult } from '../../shared/harness'

const DEFAULT_TIMEOUT_MS = 5000
const OUTPUT_LIMIT = 4000
const VERSION_PATTERN = /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/

/** How to launch an external harness CLI for a short probe or upgrade command. */
export interface CliLaunchSpec {
  command: string
  args: string[]
  shell: boolean
}

/** Inputs for running one short harness CLI command with timeout and cleanup. */
export interface CliCommandOptions {
  /** CLI name used in timeout and failure messages, such as `opencode` or `codex`. */
  name: string
  launch: CliLaunchSpec
  args: string[]
  timeoutMs: number
  spawn?: typeof spawn
  terminate?: (child: ChildProcess) => void
}

/** Inputs for probing a CLI's installed version. */
export interface CliProbeOptions extends Omit<CliCommandOptions, 'args'> {
  /** Human label used in parse-error messages, such as `OpenCode` or `Codex`. */
  label: string
}

/** Inputs for running a harness CLI's explicit self-update command. */
export interface CliUpdateOptions extends Omit<CliCommandOptions, 'args'> {}

/** Inputs for reading the latest npm release of one harness package. */
export interface NpmLatestOptions {
  /** Human label used in registry error messages. */
  label: string
  registryUrl: string
  timeoutMs?: number
}

class CommandFailure extends Error {
  readonly exitCode: number | null
  readonly stderr: string

  constructor(message: string, exitCode: number | null, stderr: string) {
    super(message)
    this.exitCode = exitCode
    this.stderr = stderr
  }
}

function summary(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(-OUTPUT_LIMIT)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isMissingError(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code
  if (code === 'ENOENT' || code === 9009) return true
  if (error instanceof CommandFailure && error.exitCode === 9009) return true
  const stderr = error instanceof CommandFailure ? error.stderr : ''
  const text = `${messageOf(error)} ${stderr}`
  return /not recognized as an internal or external command|command not found|no such file or directory|not found/i.test(
    text
  )
}

/** Extract the first semantic version from CLI output. */
export function parseSemver(output: string): string | null {
  const match = VERSION_PATTERN.exec(output)
  return match?.[1] ?? null
}

/** Run a short CLI command with bounded output capture, timeout and cleanup. */
export function runCliCommand(options: CliCommandOptions): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const spawnFn = options.spawn ?? spawn
    const child = spawnFn(options.launch.command, [...options.launch.args, ...options.args], {
      windowsHide: true,
      shell: options.launch.shell,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (fn: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => {
      finish(() => {
        if (options.terminate) options.terminate(child)
        else child.kill()
        child.stdout?.destroy()
        child.stderr?.destroy()
        reject(new Error(`${options.name} ${options.args[0] ?? ''} timed out.`))
      })
    }, options.timeoutMs)
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout = (stdout + String(chunk)).slice(-OUTPUT_LIMIT)
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = (stderr + String(chunk)).slice(-OUTPUT_LIMIT)
    })
    child.once('error', (error) => finish(() => reject(error)))
    child.once('close', (code) => {
      finish(() => {
        if (code === 0) {
          resolve({ stdout, stderr })
          return
        }
        const detail = summary(stderr || stdout) || `${options.name} exited with code ${code}.`
        reject(new CommandFailure(detail, code, stderr))
      })
    })
  })
}

/** Run a harness CLI's explicit `update` command with timeout and tree cleanup. */
export function runCliUpdate(
  options: CliUpdateOptions
): Promise<{ stdout: string; stderr: string }> {
  return runCliCommand({ ...options, args: ['update'] })
}

/** Probe a CLI's version, distinguishing missing binaries from probe failures. */
export async function probeCliVersion(options: CliProbeOptions): Promise<HarnessProbeResult> {
  try {
    const { stdout, stderr } = await runCliCommand({
      ...options,
      args: ['--version'],
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    })
    const version = parseSemver(`${stdout}\n${stderr}`)
    if (version) return { status: 'found', version }
    return { status: 'error', message: `Could not read the ${options.label} version.` }
  } catch (error) {
    if (isMissingError(error)) return { status: 'missing' }
    return { status: 'error', message: messageOf(error) }
  }
}

/** Read the latest published npm version for one harness package. */
export async function fetchLatestNpmVersion(options: NpmLatestOptions): Promise<string> {
  const response = await fetch(options.registryUrl, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`${options.label} registry returned ${response.status}.`)
  const body = (await response.json()) as { version?: unknown }
  const version = typeof body.version === 'string' ? parseSemver(body.version) : null
  if (!version) throw new Error(`Could not read the latest ${options.label} version.`)
  return version
}
