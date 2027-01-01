import { z } from 'zod'

/** Minimum OpenCode version this build of Agent_ supports. */
export const OPENCODE_MIN_VERSION = '2.3.0'
/** Install command shown when OpenCode is missing. */
export const OPENCODE_INSTALL_COMMAND = 'npm i -g @opencode/cli@latest'
/** Documentation page linked when OpenCode is missing. */
export const OPENCODE_INSTALL_URL = 'https://github.com/anomalyco/opencode#installation'

/** Minimum Codex CLI version this build of Agent_ supports. */
export const CODEX_MIN_VERSION = '0.149.1'
/** Install command shown when the Codex CLI is missing. */
export const CODEX_INSTALL_COMMAND = 'npm i -g @openai/codex@latest'
/** Documentation page linked when the Codex CLI is missing. */
export const CODEX_INSTALL_URL = 'https://www.npmjs.com/package/@openai/codex'

/**
 * When to use: Settings and the Claude adapter need Claude Code's minimum
 * version, install and login commands, and the manual executable path schema.
 */
export {
  CLAUDE_INSTALL_COMMAND,
  CLAUDE_INSTALL_COMMAND_UNIX,
  CLAUDE_INSTALL_URL,
  CLAUDE_LOGIN_COMMAND,
  CLAUDE_MIN_VERSION,
  setClaudePathInputSchema
} from './harness/claude'

/**
 * When to use: settings and room creation need the ACP profile schema and
 * adapter-id helpers for user-configured external ACP agents.
 */
export {
  ACP_ADAPTER_PREFIX,
  ACP_ENV_NAME_RE,
  ACP_PROFILE_ID_RE,
  acpAdapterId,
  acpProfileIdFromAdapterId,
  acpProfileSchema,
  acpProfilesSchema,
  isAcpAdapterId,
  setAcpProfilesInputSchema,
  type AcpProfile,
  type SetAcpProfilesInput
} from './harness/acp'

/**
 * When to use: settings and room creation need remote OpenCode/A2A profiles,
 * adapter-id helpers and the credential key rule for remote participants.
 */
export {
  REMOTE_A2A_ADAPTER_PREFIX,
  REMOTE_OPENCODE_ADAPTER_PREFIX,
  REMOTE_PROFILE_ID_RE,
  isRemoteAdapterId,
  remoteA2aProfileSchema,
  remoteAdapterId,
  remoteOpenCodeProfileSchema,
  remoteProfileIdFromAdapterId,
  remoteProfileSchema,
  remoteProfileSecretKey,
  remoteProfilesSchema,
  setRemoteProfileCredentialInputSchema,
  setRemoteProfilesInputSchema,
  type RemoteProfile,
  type RemoteProfileCredentialState,
  type RemoteProfilesState,
  type SetRemoteProfileCredentialInput,
  type SetRemoteProfilesInput
} from './harness/remote'

/** Harness identifiers known to settings. */
export type HarnessId = 'opencode' | 'codex' | 'claude'

/** Every harness id in display order. */
export const HARNESS_IDS: readonly HarnessId[] = ['opencode', 'codex', 'claude']

/** Whether a value is one of the known harness ids. */
export function isHarnessId(value: unknown): value is HarnessId {
  return value === 'opencode' || value === 'codex' || value === 'claude'
}

/** Validate an optional harness id payload from IPC refresh/upgrade actions. */
export const harnessActionInputSchema: z.ZodType<HarnessId | undefined> = z
  .union([
    z.enum(['opencode', 'codex', 'claude']),
    z.object({ harness: z.enum(['opencode', 'codex', 'claude']).optional() }),
    z.null(),
    z.undefined()
  ])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined) return undefined
    if (typeof value === 'string') return value
    return value.harness
  })

/** Authentication state reported by a harness's own status command. */
export interface HarnessAuthStatus {
  authenticated: boolean
  /** How the CLI is authenticated, such as `claude.ai` or `api_key`. */
  method?: string
  /** Active API backend, such as `firstParty`, `bedrock` or `vertex`. */
  provider?: string
  subscriptionType?: string
  email?: string
  expiresAt?: string
  /** Extra non-secret detail, such as an API key environment variable name. */
  detail?: string
  /** Why authentication could not be read, when the status probe failed. */
  error?: string
}

/** Health of an installed harness relative to Agent_'s bounds. */
export type HarnessHealth =
  'checking' | 'ok' | 'update-available' | 'update-required' | 'missing' | 'error'

/** Result of probing an installed harness CLI. */
export type HarnessProbeResult =
  | {
      status: 'found'
      version: string
      /** Resolved executable path, when the probe launcher knows one. */
      path?: string
      /** Authentication state, when the harness reports it. */
      auth?: HarnessAuthStatus
    }
  | { status: 'missing'; path?: string }
  | { status: 'error'; message: string; path?: string; auth?: HarnessAuthStatus }

/** Result of probing the installed OpenCode CLI. */
export type OpenCodeProbeResult = HarnessProbeResult

/** Version and update status for one agent harness. */
export interface HarnessStatus {
  id: HarnessId
  health: HarnessHealth
  installed: boolean
  version?: string
  minimumVersion: string
  latestVersion?: string
  latestError?: string
  probeError?: string
  /** Resolved executable path when the probe launcher found one. */
  path?: string
  /** Authentication state when the harness reports it. */
  auth?: HarnessAuthStatus
  updating: boolean
  upgradeError?: string
  checkedAt?: number
}

/** All harness statuses shown under Settings > Harnesses. */
export interface HarnessSnapshot {
  opencode: HarnessStatus
  codex: HarnessStatus
  claude: HarnessStatus
}

interface ParsedVersion {
  core: number[]
  pre: string[]
}

function parseVersion(value: string): ParsedVersion | null {
  const cleaned = value.trim().replace(/^v/i, '').split('+')[0] ?? ''
  const dash = cleaned.indexOf('-')
  const corePart = dash >= 0 ? cleaned.slice(0, dash) : cleaned
  const prePart = dash >= 0 ? cleaned.slice(dash + 1) : ''
  const parts = corePart.split('.')
  if (parts.length < 3 || parts.some((part) => !/^\d+$/.test(part))) return null
  return {
    core: parts.slice(0, 3).map(Number),
    pre: prePart ? prePart.split('.').filter(Boolean) : []
  }
}

function comparePrerelease(left: string[], right: string[]): number {
  if (left.length === 0 && right.length === 0) return 0
  if (left.length === 0) return 1
  if (right.length === 0) return -1
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const a = left[index]
    const b = right[index]
    if (a === undefined) return -1
    if (b === undefined) return 1
    if (a === b) continue
    const aNumber = /^\d+$/.test(a)
    const bNumber = /^\d+$/.test(b)
    if (aNumber && bNumber) return Number(a) - Number(b)
    if (aNumber !== bNumber) return aNumber ? -1 : 1
    return a < b ? -1 : 1
  }
  return 0
}

/** Compare two semantic version strings; malformed values compare equal. */
export function compareHarnessVersions(left: string, right: string): number {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return 0
  for (let index = 0; index < 3; index += 1) {
    const diff = a.core[index]! - b.core[index]!
    if (diff !== 0) return diff
  }
  return comparePrerelease(a.pre, b.pre)
}

/** Classify a probed harness version against the minimum and latest versions. */
export function classifyHarnessHealth(input: {
  installed: boolean
  version?: string
  minimumVersion: string
  latestVersion?: string
  error?: string
}): HarnessHealth {
  if (input.error && (!input.installed || !input.version)) return 'error'
  if (!input.installed || !input.version) return 'missing'
  if (compareHarnessVersions(input.version, input.minimumVersion) < 0) return 'update-required'
  if (input.latestVersion && compareHarnessVersions(input.version, input.latestVersion) < 0) {
    return 'update-available'
  }
  return 'ok'
}
