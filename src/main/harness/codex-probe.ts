import type { HarnessProbeResult } from '../../shared/harness'
import { resolveCodexLaunch, type CodexLaunchSpec } from './codex-locate'
import {
  fetchLatestNpmVersion,
  parseSemver,
  probeCliVersion,
  runCliCommand,
  type CliLaunchSpec
} from './harness-cli'
import { terminateProcessTree } from './process-tree'

const PROBE_TIMEOUT_MS = 5000
const UPGRADE_TIMEOUT_MS = 5 * 60 * 1000
const REGISTRY_URL = 'https://registry.npmjs.org/@openai%2Fcodex/latest'

/** Injectable hooks for probing the Codex CLI in tests. */
export interface CodexProbeOptions {
  locate?: () => CodexLaunchSpec
  spawn?: typeof import('node:child_process').spawn
  timeoutMs?: number
}

function launchOf(options: CodexProbeOptions): CliLaunchSpec {
  const spec = (options.locate ?? resolveCodexLaunch)()
  return { command: spec.command, args: spec.args, shell: spec.shell }
}

/** Extract the first semantic version from Codex CLI version output. */
export function parseCodexVersion(output: string): string | null {
  return parseSemver(output)
}

/** Probe the installed Codex CLI, distinguishing missing from probe failures. */
export async function probeCodexVersion(
  options: CodexProbeOptions = {}
): Promise<HarnessProbeResult> {
  return probeCliVersion({
    name: 'codex',
    label: 'Codex',
    launch: launchOf(options),
    timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS,
    ...(options.spawn ? { spawn: options.spawn } : {}),
    terminate: (child) => terminateProcessTree(child)
  })
}

/** Read the latest published Codex CLI version from the npm registry. */
export async function fetchLatestCodexVersion(): Promise<string> {
  return fetchLatestNpmVersion({
    label: 'Codex',
    registryUrl: REGISTRY_URL
  })
}

/** Run the explicit `codex update` action on the user's machine. */
export async function upgradeCodex(options: CodexProbeOptions = {}): Promise<void> {
  await runCliCommand({
    name: 'codex',
    launch: launchOf(options),
    args: ['update'],
    timeoutMs: options.timeoutMs ?? UPGRADE_TIMEOUT_MS,
    ...(options.spawn ? { spawn: options.spawn } : {}),
    terminate: (child) => terminateProcessTree(child)
  })
}
