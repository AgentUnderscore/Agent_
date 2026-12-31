import { describe, expect, it } from 'vitest'
import {
  CLAUDE_INSTALL_COMMAND,
  CLAUDE_INSTALL_COMMAND_UNIX,
  CLAUDE_INSTALL_URL,
  CLAUDE_LOGIN_COMMAND,
  CLAUDE_MIN_VERSION,
  HARNESS_IDS,
  classifyHarnessHealth,
  compareHarnessVersions,
  harnessActionInputSchema,
  isHarnessId,
  setClaudePathInputSchema
} from './harness'

describe('compareHarnessVersions', () => {
  it('treats equal versions and different leading v prefixes as equal', () => {
    expect(compareHarnessVersions('2.4.0', '2.4.0')).toBe(0)
    expect(compareHarnessVersions('v2.4.0', '2.4.0')).toBe(0)
  })

  it('orders patch, minor and major versions', () => {
    expect(compareHarnessVersions('2.4.1', '2.4.0')).toBeGreaterThan(0)
    expect(compareHarnessVersions('2.4.0', '2.4.1')).toBeLessThan(0)
    expect(compareHarnessVersions('2.5.0', '2.4.9')).toBeGreaterThan(0)
    expect(compareHarnessVersions('3.0.0', '2.9.9')).toBeGreaterThan(0)
  })

  it('orders a release above its prerelease', () => {
    expect(compareHarnessVersions('2.4.0-beta.1', '2.4.0')).toBeLessThan(0)
    expect(compareHarnessVersions('2.4.0', '2.4.0-beta.1')).toBeGreaterThan(0)
  })

  it('orders numeric prerelease identifiers numerically', () => {
    expect(compareHarnessVersions('2.4.0-beta.2', '2.4.0-beta.10')).toBeLessThan(0)
    expect(compareHarnessVersions('2.4.0-beta.10', '2.4.0-beta.2')).toBeGreaterThan(0)
  })

  it('orders prerelease labels by ASCII code unit instead of locale collation', () => {
    expect(compareHarnessVersions('2.4.0-RC.1', '2.4.0-beta.1')).toBeLessThan(0)
    expect(compareHarnessVersions('2.4.0-beta.1', '2.4.0-RC.1')).toBeGreaterThan(0)
  })

  it.each([
    ['malformed left', 'not-a-version', '2.4.0'],
    ['malformed right', '2.4.0', 'not-a-version'],
    ['too few parts', '2.4', '2.4.0'],
    ['non-numeric part', '2.4.x', '3.0.0']
  ])('compares malformed input as equal (%s)', (_name, left, right) => {
    expect(compareHarnessVersions(left, right)).toBe(0)
  })
})

describe('classifyHarnessHealth', () => {
  const minimumVersion = '2.3.0'

  it('reports missing when the harness is not installed or has no version', () => {
    expect(
      classifyHarnessHealth({
        installed: false,
        version: '2.6.0',
        minimumVersion,
        latestVersion: '2.7.0'
      })
    ).toBe('missing')
    expect(classifyHarnessHealth({ installed: true, minimumVersion, latestVersion: '2.7.0' })).toBe(
      'missing'
    )
  })

  it('requires an update below the minimum even when a latest version exists', () => {
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.2.9',
        minimumVersion,
        latestVersion: '2.3.0'
      })
    ).toBe('update-required')
  })

  it('offers an update at or above the minimum but below the latest', () => {
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.3.0',
        minimumVersion,
        latestVersion: '2.6.0'
      })
    ).toBe('update-available')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.5.0',
        minimumVersion,
        latestVersion: '2.6.0'
      })
    ).toBe('update-available')
  })

  it('reports ok at or above the latest, or without a latest version', () => {
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.6.0',
        minimumVersion,
        latestVersion: '2.6.0'
      })
    ).toBe('ok')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.7.0',
        minimumVersion,
        latestVersion: '2.6.0'
      })
    ).toBe('ok')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.3.0',
        minimumVersion
      })
    ).toBe('ok')
  })

  it('reports error only when a probe failed without an installed version', () => {
    expect(
      classifyHarnessHealth({
        installed: false,
        minimumVersion,
        latestVersion: '2.6.0',
        error: 'probe failed'
      })
    ).toBe('error')
    expect(
      classifyHarnessHealth({
        installed: true,
        minimumVersion,
        latestVersion: '2.6.0',
        error: 'probe failed'
      })
    ).toBe('error')
    expect(
      classifyHarnessHealth({
        installed: false,
        version: '2.4.0',
        minimumVersion,
        latestVersion: '2.6.0',
        error: 'probe failed'
      })
    ).toBe('error')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.4.0',
        minimumVersion,
        latestVersion: '2.6.0',
        error: 'probe failed'
      })
    ).toBe('update-available')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.4.0',
        minimumVersion,
        error: 'probe failed'
      })
    ).toBe('ok')
  })

  it('classifies Claude Code against the 2.1.327 minimum version', () => {
    expect(CLAUDE_MIN_VERSION).toBe('2.1.327')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.1.326',
        minimumVersion: CLAUDE_MIN_VERSION
      })
    ).toBe('update-required')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.1.327',
        minimumVersion: CLAUDE_MIN_VERSION
      })
    ).toBe('ok')
    expect(
      classifyHarnessHealth({
        installed: true,
        version: '2.1.327',
        minimumVersion: CLAUDE_MIN_VERSION,
        latestVersion: '2.1.340'
      })
    ).toBe('update-available')
  })
})

describe('Claude harness constants', () => {
  it('exposes install, unix install, documentation and login hints', () => {
    expect(CLAUDE_INSTALL_COMMAND).toBe('irm https://claude.ai/install.ps1 | iex')
    expect(CLAUDE_INSTALL_COMMAND_UNIX).toBe('curl -fsSL https://claude.ai/install.sh | bash')
    expect(CLAUDE_INSTALL_URL).toBe('https://docs.claude.com/en/docs/claude-code/setup')
    expect(CLAUDE_LOGIN_COMMAND).toBe('claude auth login')
  })
})

describe('harness ids and action input', () => {
  it('includes claude in HARNESS_IDS and accepts only known harness ids', () => {
    expect(HARNESS_IDS).toEqual(['opencode', 'codex', 'claude'])
    expect(isHarnessId('claude')).toBe(true)
    expect(isHarnessId('opencode')).toBe(true)
    expect(isHarnessId('codex')).toBe(true)
    expect(isHarnessId('cursor')).toBe(false)
    expect(isHarnessId(undefined)).toBe(false)
  })

  it('normalizes harness action inputs and rejects unknown ids', () => {
    expect(harnessActionInputSchema.parse('claude')).toBe('claude')
    expect(harnessActionInputSchema.parse({ harness: 'claude' })).toBe('claude')
    expect(harnessActionInputSchema.parse({})).toBeUndefined()
    expect(harnessActionInputSchema.parse({ harness: undefined })).toBeUndefined()
    expect(harnessActionInputSchema.parse(null)).toBeUndefined()
    expect(harnessActionInputSchema.parse(undefined)).toBeUndefined()
    expect(() => harnessActionInputSchema.parse('cursor')).toThrow()
    expect(() => harnessActionInputSchema.parse({ harness: 'cursor' })).toThrow()
  })
})

describe('setClaudePathInputSchema', () => {
  it('trims a provided path and treats null or empty input as clearing', () => {
    expect(setClaudePathInputSchema.parse({ path: '  /usr/local/bin/claude  ' })).toEqual({
      path: '/usr/local/bin/claude'
    })
    expect(setClaudePathInputSchema.parse({ path: null })).toEqual({ path: null })
    expect(setClaudePathInputSchema.parse({ path: '' })).toEqual({ path: null })
    expect(setClaudePathInputSchema.parse({ path: '   ' })).toEqual({ path: null })
  })

  it('rejects a missing, non-string or overlong path', () => {
    expect(() => setClaudePathInputSchema.parse({})).toThrow()
    expect(() => setClaudePathInputSchema.parse({ path: 42 })).toThrow()
    expect(() =>
      setClaudePathInputSchema.parse({ path: 'x'.repeat(1025) })
    ).toThrow()
  })
})
