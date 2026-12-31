import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeLaunchSpec } from './claude-locate'
import {
  fetchLatestClaudeVersion,
  parseClaudeAuthStatus,
  parseClaudeVersion,
  probeClaude,
  upgradeClaude,
  type ClaudeProbeOptions
} from './claude-probe'

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', {
    value: platform,
    configurable: true,
    enumerable: originalPlatform?.enumerable ?? true
  })
}

class FakeChild extends EventEmitter {
  readonly stdout = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  readonly stderr = Object.assign(new EventEmitter(), { destroy: vi.fn() })
  pid = 4242
  kill = vi.fn()
}

interface SpawnOutcome {
  stdout?: string
  stderr?: string
  code?: number | null
  error?: Error
  hang?: boolean
}

interface SpawnCall {
  command: string
  args: string[]
  options: unknown
}

function scriptedSpawn(outcomes: SpawnOutcome[]): {
  spawn: NonNullable<ClaudeProbeOptions['spawn']>
  calls: SpawnCall[]
} {
  const calls: SpawnCall[] = []
  let index = 0
  const fake = (command: string, args: string[], options: unknown): ChildProcess => {
    calls.push({ command, args, options })
    const outcome = outcomes[index++] ?? { code: 0 }
    const child = new FakeChild()
    if (outcome.hang) return child as unknown as ChildProcess
    Promise.resolve().then(() => {
      if (outcome.stdout) child.stdout.emit('data', outcome.stdout)
      if (outcome.stderr) child.stderr.emit('data', outcome.stderr)
      if (outcome.error) child.emit('error', outcome.error)
      else child.emit('close', outcome.code ?? 0)
    })
    return child as unknown as ChildProcess
  }
  return {
    spawn: fake as unknown as NonNullable<ClaudeProbeOptions['spawn']>,
    calls
  }
}

const SPEC: ClaudeLaunchSpec = {
  path: '/usr/bin/claude',
  source: 'discovered',
  args: [],
  shell: false
}

const AUTH_JSON = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  subscriptionType: 'pro',
  email: 'dev@example.com'
})

beforeEach(() => {
  vi.restoreAllMocks()
})

afterEach(() => {
  if (originalPlatform) Object.defineProperty(process, 'platform', originalPlatform)
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('parseClaudeAuthStatus', () => {
  it('parses a first-party logged-in status payload', () => {
    expect(parseClaudeAuthStatus(AUTH_JSON)).toEqual({
      authenticated: true,
      method: 'claude.ai',
      provider: 'firstParty',
      subscriptionType: 'pro',
      email: 'dev@example.com'
    })
  })

  it('maps planTier, loginExpiresAt and apiKeySource fields', () => {
    expect(
      parseClaudeAuthStatus(
        JSON.stringify({
          loggedIn: true,
          authMethod: 'api_key',
          planTier: 'max',
          loginExpiresAt: '2027-01-01T00:00:00Z',
          apiKeySource: 'ANTHROPIC_API_KEY'
        })
      )
    ).toEqual({
      authenticated: true,
      method: 'api_key',
      subscriptionType: 'max',
      expiresAt: '2027-01-01T00:00:00Z',
      detail: 'ANTHROPIC_API_KEY'
    })
  })

  it('treats external providers as authenticated and uses the provider as method when authMethod is none', () => {
    expect(
      parseClaudeAuthStatus(
        JSON.stringify({ loggedIn: false, authMethod: 'none', apiProvider: 'bedrock' })
      )
    ).toEqual({ authenticated: true, method: 'bedrock', provider: 'bedrock' })
    expect(
      parseClaudeAuthStatus(JSON.stringify({ loggedIn: false, apiProvider: 'vertex' }))
    ).toEqual({ authenticated: true, method: 'vertex', provider: 'vertex' })
  })

  it('prefers a concrete authMethod over the provider and reports logged-out first-party state', () => {
    expect(
      parseClaudeAuthStatus(
        JSON.stringify({
          loggedIn: false,
          authMethod: 'none',
          apiProvider: 'firstParty'
        })
      )
    ).toEqual({ authenticated: false, provider: 'firstParty' })
    expect(
      parseClaudeAuthStatus(
        JSON.stringify({
          loggedIn: true,
          authMethod: 'oauth_token',
          apiProvider: 'bedrock'
        })
      )
    ).toEqual({ authenticated: true, method: 'oauth_token', provider: 'bedrock' })
  })

  it('extracts a JSON object from noisy CLI output', () => {
    expect(parseClaudeAuthStatus(`warning: something\n${AUTH_JSON}\n`)).toMatchObject({
      authenticated: true,
      email: 'dev@example.com'
    })
  })

  it('returns null for missing, malformed or non-object payloads', () => {
    expect(parseClaudeAuthStatus('')).toBeNull()
    expect(parseClaudeAuthStatus('not json')).toBeNull()
    expect(parseClaudeAuthStatus('{bad json}')).toBeNull()
    expect(parseClaudeAuthStatus('[1,2]')).toBeNull()
    expect(parseClaudeAuthStatus('null')).toBeNull()
  })
})

describe('parseClaudeVersion', () => {
  it('extracts plain, prefixed and prerelease versions', () => {
    expect(parseClaudeVersion('2.1.327')).toBe('2.1.327')
    expect(parseClaudeVersion('claude v2.1.330 (Claude Code)')).toBe('2.1.330')
    expect(parseClaudeVersion('2.1.327-beta.2')).toBe('2.1.327-beta.2')
  })

  it('returns null when no semantic version is present', () => {
    expect(parseClaudeVersion('claude version unknown')).toBeNull()
    expect(parseClaudeVersion('')).toBeNull()
  })
})

describe('probeClaude', () => {
  it('returns missing without spawning when the CLI is not located', async () => {
    const { spawn, calls } = scriptedSpawn([])
    const result = await probeClaude({ locate: () => null, spawn })

    expect(result).toEqual({ status: 'missing' })
    expect(calls).toHaveLength(0)
  })

  it('probes the version and auth status and returns found with parsed auth', async () => {
    const { spawn, calls } = scriptedSpawn([
      { stdout: '2.1.327 (Claude Code)\n', code: 0 },
      { stdout: AUTH_JSON, code: 0 }
    ])
    const result = await probeClaude({ locate: () => SPEC, spawn })

    expect(result).toEqual({
      status: 'found',
      version: '2.1.327',
      path: '/usr/bin/claude',
      auth: {
        authenticated: true,
        method: 'claude.ai',
        provider: 'firstParty',
        subscriptionType: 'pro',
        email: 'dev@example.com'
      }
    })
    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual({
      command: '/usr/bin/claude',
      args: ['--version'],
      options: { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }
    })
    expect(calls[1]).toEqual({
      command: '/usr/bin/claude',
      args: ['auth', 'status'],
      options: { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }
    })
  })

  it('runs a sibling cli.js launch through node', async () => {
    const jsSpec: ClaudeLaunchSpec = {
      path: '/opt/node_modules/@anthropic-ai/claude-code/cli.js',
      source: 'discovered',
      args: ['--flag'],
      shell: false
    }
    const { spawn, calls } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stdout: AUTH_JSON, code: 0 }
    ])

    const result = await probeClaude({ locate: () => jsSpec, spawn })

    expect(result).toMatchObject({ status: 'found', version: '2.1.327' })
    expect(calls[0]?.command).toBe('node')
    expect(calls[0]?.args).toEqual(['--flag', jsSpec.path, '--version'])
    expect(calls[1]?.args).toEqual(['--flag', jsSpec.path, 'auth', 'status'])
    expect(calls[0]?.options).toMatchObject({ shell: false })
  })

  it('quotes a Windows shell launch and enables the shell option', async () => {
    const shimSpec: ClaudeLaunchSpec = {
      path: 'C:\\Users\\me\\AppData\\Roaming\\npm\\claude.cmd',
      source: 'discovered',
      args: [],
      shell: true
    }
    const { spawn, calls } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stdout: AUTH_JSON, code: 0 }
    ])

    await probeClaude({ locate: () => shimSpec, spawn })

    expect(calls[0]?.command).toBe(`"${shimSpec.path}"`)
    expect(calls[0]?.options).toMatchObject({ shell: true })
  })

  it('classifies an ENOENT version probe as missing', async () => {
    const { spawn } = scriptedSpawn([
      { error: Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }) }
    ])
    await expect(probeClaude({ locate: () => SPEC, spawn })).resolves.toEqual({
      status: 'missing'
    })
  })

  it('reports a version probe error with the resolved path', async () => {
    const { spawn, calls } = scriptedSpawn([{ stderr: 'permission denied\n', code: 1 }])
    await expect(probeClaude({ locate: () => SPEC, spawn })).resolves.toEqual({
      status: 'error',
      message: 'permission denied',
      path: '/usr/bin/claude'
    })
    expect(calls).toHaveLength(1)
  })

  it('reports an unreadable auth payload as unauthenticated with an error', async () => {
    const { spawn } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stdout: 'not json', code: 0 }
    ])
    await expect(probeClaude({ locate: () => SPEC, spawn })).resolves.toEqual({
      status: 'found',
      version: '2.1.327',
      path: '/usr/bin/claude',
      auth: { authenticated: false, error: 'Could not read Claude authentication status.' }
    })
  })

  it('reports a failing auth command as unauthenticated with the failure message', async () => {
    const { spawn } = scriptedSpawn([
      { stdout: '2.1.327\n', code: 0 },
      { stderr: 'login required\n', code: 1 }
    ])
    await expect(probeClaude({ locate: () => SPEC, spawn })).resolves.toEqual({
      status: 'found',
      version: '2.1.327',
      path: '/usr/bin/claude',
      auth: { authenticated: false, error: 'login required' }
    })
  })

  it('times out a hanging probe and terminates the process', async () => {
    vi.useFakeTimers()
    setPlatform('linux')
    vi.spyOn(process, 'kill').mockImplementation(() => true)
    const { spawn, calls } = scriptedSpawn([{ hang: true }])
    const pending = probeClaude({ locate: () => SPEC, spawn, timeoutMs: 50 })

    await vi.advanceTimersByTimeAsync(50)

    await expect(pending).resolves.toEqual({
      status: 'error',
      message: 'claude --version timed out.',
      path: '/usr/bin/claude'
    })
    expect(calls).toHaveLength(1)
    expect(process.kill).toHaveBeenCalledWith(-4242, 'SIGTERM')
  })
})

describe('upgradeClaude', () => {
  it('rejects when the CLI is not installed', async () => {
    const { spawn, calls } = scriptedSpawn([])
    await expect(upgradeClaude({ locate: () => null, spawn })).rejects.toThrow(
      'Claude Code CLI is not installed'
    )
    expect(calls).toHaveLength(0)
  })

  it('runs claude update and resolves on a clean exit', async () => {
    const { spawn, calls } = scriptedSpawn([{ stdout: 'updated\n', code: 0 }])
    await expect(upgradeClaude({ locate: () => SPEC, spawn })).resolves.toBeUndefined()

    expect(calls).toEqual([
      {
        command: '/usr/bin/claude',
        args: ['update'],
        options: { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }
      }
    ])
  })

  it('rejects with a collapsed stderr summary on non-zero exit', async () => {
    const { spawn } = scriptedSpawn([{ stderr: 'npm ERR!    network   down\n', code: 1 }])
    await expect(upgradeClaude({ locate: () => SPEC, spawn })).rejects.toThrow(
      'npm ERR! network down'
    )
  })

  it('rejects when the process cannot spawn', async () => {
    const { spawn } = scriptedSpawn([{ error: new Error('spawn claude ENOENT') }])
    await expect(upgradeClaude({ locate: () => SPEC, spawn })).rejects.toThrow(/ENOENT/)
  })

  it('times out a hanging upgrade and terminates the process', async () => {
    vi.useFakeTimers()
    setPlatform('linux')
    vi.spyOn(process, 'kill').mockImplementation(() => true)
    const { spawn } = scriptedSpawn([{ hang: true }])
    const pending = upgradeClaude({ locate: () => SPEC, spawn, timeoutMs: 50 })
    const rejection = expect(pending).rejects.toThrow('claude update timed out.')

    await vi.advanceTimersByTimeAsync(50)
    await rejection
    expect(process.kill).toHaveBeenCalledWith(-4242, 'SIGTERM')
  })
})

describe('fetchLatestClaudeVersion', () => {
  it('reads the published version from the npm registry', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ version: '2.1.340' })
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchLatestClaudeVersion()).resolves.toBe('2.1.340')
    expect(fetchMock).toHaveBeenCalledWith(
      'https://registry.npmjs.org/@anthropic-ai/claude-code/latest',
      expect.objectContaining({
        headers: { accept: 'application/json' },
        signal: expect.anything()
      })
    )
  })

  it('rejects a non-ok registry response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, json: vi.fn() }))
    )
    await expect(fetchLatestClaudeVersion()).rejects.toThrow(/registry returned 503/i)
  })

  it('rejects a response without a readable version', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ version: 'not-a-version' })
      }))
    )
    await expect(fetchLatestClaudeVersion()).rejects.toThrow(
      /Could not read the latest Claude Code version/
    )
  })
})
