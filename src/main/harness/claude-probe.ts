import type { HarnessAuthStatus, HarnessProbeResult } from '../../shared/harness'
import {
  resolveClaudeLaunch,
  type ClaudeLaunchSpec
} from './claude-locate'
import {
  fetchLatestNpmVersion,
  parseSemver,
  probeCliVersion,
  runCliCommand,
  runCliUpdate,
  type CliLaunchSpec
} from './harness-cli'
import { terminateProcessTree } from './process-tree'
import { messageOf } from './records'

const PROBE_TIMEOUT_MS = 5000
const UPGRADE_TIMEOUT_MS = 5 * 60 * 1000
const REGISTRY_URL = 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest'

/** Injectable hooks for probing the Claude Code CLI in tests. */
export interface ClaudeProbeOptions {
  locate?: () => ClaudeLaunchSpec | null
  manualPath?: string | null
  spawn?: typeof import('node:child_process').spawn
  timeoutMs?: number
}

function launchOf(options: ClaudeProbeOptions): ClaudeLaunchSpec | null {
  return (options.locate ?? (() => resolveClaudeLaunch({ manualPath: options.manualPath })))()
}

const JS_SCRIPT_RE = /\.(?:js|mjs|cjs)$/i

function cliLaunchOf(spec: ClaudeLaunchSpec): CliLaunchSpec {
  if (JS_SCRIPT_RE.test(spec.path)) {
    return { command: 'node', args: [...spec.args, spec.path], shell: false }
  }
  return {
    command: spec.shell ? `"${spec.path}"` : spec.path,
    args: spec.args,
    shell: spec.shell
  }
}

function stringField(raw: Record<string, unknown>, key: string): string | undefined {
  const value = raw[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** Read a `claude auth status` JSON payload (or any JSON-printed CLI output). */
export function parseClaudeAuthStatus(output: string): HarnessAuthStatus | null {
  const trimmed = output.trim()
  const candidate =
    trimmed.startsWith('{') && trimmed.endsWith('}')
      ? trimmed
      : trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1)
  if (!candidate || !candidate.startsWith('{')) return null
  let raw: unknown
  try {
    raw = JSON.parse(candidate)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  const loggedIn = record.loggedIn === true
  const authMethod = stringField(record, 'authMethod')
  const provider = stringField(record, 'apiProvider')
  const externalProvider = provider !== undefined && provider !== 'firstParty'
  const method = authMethod && authMethod !== 'none' ? authMethod : externalProvider ? provider : undefined
  const subscriptionType =
    stringField(record, 'subscriptionType') ?? stringField(record, 'planTier')
  const detail = stringField(record, 'apiKeySource')
  return {
    authenticated: loggedIn || externalProvider,
    ...(method ? { method } : {}),
    ...(provider ? { provider } : {}),
    ...(subscriptionType ? { subscriptionType } : {}),
    ...(stringField(record, 'email') ? { email: stringField(record, 'email') } : {}),
    ...(stringField(record, 'loginExpiresAt')
      ? { expiresAt: stringField(record, 'loginExpiresAt') }
      : {}),
    ...(detail ? { detail } : {})
  }
}

async function probeClaudeAuth(
  launch: CliLaunchSpec,
  options: ClaudeProbeOptions
): Promise<HarnessAuthStatus> {
  try {
    const { stdout, stderr } = await runCliCommand({
      name: 'claude',
      launch,
      args: ['auth', 'status'],
      timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS,
      ...(options.spawn ? { spawn: options.spawn } : {}),
      terminate: (child) => terminateProcessTree(child)
    })
    const parsed = parseClaudeAuthStatus(stdout || stderr)
    if (parsed) return parsed
    return { authenticated: false, error: 'Could not read Claude authentication status.' }
  } catch (error) {
    return { authenticated: false, error: messageOf(error) }
  }
}

/**
 * When to use: Settings and the `claude` runtime adapter need to know whether
 * Claude Code is installed, which version it is, where it lives and whether the
 * user's own CLI is authenticated. Never starts a login or stores credentials.
 */
export async function probeClaude(options: ClaudeProbeOptions = {}): Promise<HarnessProbeResult> {
  const spec = launchOf(options)
  if (!spec) return { status: 'missing' }
  const launch = cliLaunchOf(spec)
  const probe = await probeCliVersion({
    name: 'claude',
    label: 'Claude Code',
    launch,
    timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS,
    ...(options.spawn ? { spawn: options.spawn } : {}),
    terminate: (child) => terminateProcessTree(child)
  })
  if (probe.status === 'missing') return { status: 'missing' }
  if (probe.status === 'error') return { status: 'error', message: probe.message, path: spec.path }
  const auth = await probeClaudeAuth(launch, options)
  return { status: 'found', version: probe.version, path: spec.path, auth }
}

/** Extract the first semantic version from Claude Code version output. */
export function parseClaudeVersion(output: string): string | null {
  return parseSemver(output)
}

/** Read the latest published Claude Code version from the npm registry. */
export async function fetchLatestClaudeVersion(): Promise<string> {
  return fetchLatestNpmVersion({
    label: 'Claude Code',
    registryUrl: REGISTRY_URL
  })
}

/** Run the explicit `claude update` action on the user's machine. */
export async function upgradeClaude(options: ClaudeProbeOptions = {}): Promise<void> {
  const spec = launchOf(options)
  if (!spec) throw new Error('Claude Code CLI is not installed')
  await runCliUpdate({
    name: 'claude',
    launch: cliLaunchOf(spec),
    timeoutMs: options.timeoutMs ?? UPGRADE_TIMEOUT_MS,
    ...(options.spawn ? { spawn: options.spawn } : {}),
    terminate: (child) => terminateProcessTree(child)
  })
}
