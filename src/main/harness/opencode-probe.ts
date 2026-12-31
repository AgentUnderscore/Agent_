import { spawn, type ChildProcess } from 'node:child_process'
import type { OpenCodeProbeResult } from '../../shared/harness'
import {
  fetchLatestNpmVersion,
  parseSemver,
  probeCliVersion,
  runCliCommand,
  type CliLaunchSpec
} from './harness-cli'

const PROBE_TIMEOUT_MS = 5000
const UPGRADE_TIMEOUT_MS = 5 * 60 * 1000
const REGISTRY_URL = 'https://registry.npmjs.org/@opencode%2Fcli/latest'

function opencodeLaunch(): CliLaunchSpec {
  return { command: 'opencode', args: [], shell: process.platform === 'win32' }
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

/** Extract the first semantic version from OpenCode CLI version output. */
export function parseOpenCodeVersion(output: string): string | null {
  return parseSemver(output)
}

/** Probe the installed OpenCode CLI, distinguishing missing from probe failures. */
export async function probeOpenCodeVersion(): Promise<OpenCodeProbeResult> {
  return probeCliVersion({
    name: 'opencode',
    label: 'OpenCode',
    launch: opencodeLaunch(),
    timeoutMs: PROBE_TIMEOUT_MS,
    terminate: terminateTree
  })
}

/** Read the latest published OpenCode version from the npm registry. */
export async function fetchLatestOpenCodeVersion(): Promise<string> {
  return fetchLatestNpmVersion({
    label: 'OpenCode',
    registryUrl: REGISTRY_URL
  })
}

/** Run the explicit `opencode upgrade` action on the user's machine. */
export async function upgradeOpenCode(): Promise<void> {
  await runCliCommand({
    name: 'opencode',
    launch: opencodeLaunch(),
    args: ['upgrade'],
    timeoutMs: UPGRADE_TIMEOUT_MS,
    terminate: terminateTree
  })
}
