import { spawn, type ChildProcess } from 'node:child_process'
import type { OpenCodeProbeResult } from '../../shared/harness'

const PROBE_TIMEOUT_MS = 5000
const UPGRADE_TIMEOUT_MS = 5 * 60 * 1000
const OUTPUT_LIMIT = 4000
const REGISTRY_URL = 'https://registry.npmjs.org/@opencode%2Fcli/latest'
const VERSION_PATTERN = /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/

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

function terminateTree(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore'
    })
    return
  }
  child.kill()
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

function runOpenCode(
  args: string[],
  timeoutMs: number
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('opencode', args, {
      windowsHide: true,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      terminateTree(child)
      child.stdout?.destroy()
      child.stderr?.destroy()
      reject(new Error(`opencode ${args[0] ?? ''} timed out.`))
    }, timeoutMs)
    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdout = (stdout + String(chunk)).slice(-OUTPUT_LIMIT)
    })
    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderr = (stderr + String(chunk)).slice(-OUTPUT_LIMIT)
    })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code === 0) {
        resolve({ stdout, stderr })
        return
      }
      const detail = summary(stderr || stdout) || `opencode exited with code ${code}.`
      reject(new CommandFailure(detail, code, stderr))
    })
  })
}

/** Extract the first semantic version from OpenCode CLI version output. */
export function parseOpenCodeVersion(output: string): string | null {
  const match = VERSION_PATTERN.exec(output)
  return match?.[1] ?? null
}

/** Probe the installed OpenCode CLI, distinguishing missing from probe failures. */
export async function probeOpenCodeVersion(): Promise<OpenCodeProbeResult> {
  try {
    const { stdout, stderr } = await runOpenCode(['--version'], PROBE_TIMEOUT_MS)
    const version = parseOpenCodeVersion(`${stdout}\n${stderr}`)
    if (version) return { status: 'found', version }
    return { status: 'error', message: 'Could not read the OpenCode version.' }
  } catch (error) {
    if (isMissingError(error)) return { status: 'missing' }
    return { status: 'error', message: messageOf(error) }
  }
}

/** Read the latest published OpenCode version from the npm registry. */
export async function fetchLatestOpenCodeVersion(): Promise<string> {
  const response = await fetch(REGISTRY_URL, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`OpenCode registry returned ${response.status}.`)
  const body = (await response.json()) as { version?: unknown }
  const version = typeof body.version === 'string' ? parseOpenCodeVersion(body.version) : null
  if (!version) throw new Error('Could not read the latest OpenCode version.')
  return version
}

/** Run the explicit `opencode upgrade` action on the user's machine. */
export async function upgradeOpenCode(): Promise<void> {
  await runOpenCode(['upgrade'], UPGRADE_TIMEOUT_MS)
}
