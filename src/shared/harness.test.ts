import { describe, expect, it } from 'vitest'
import { classifyHarnessHealth, compareHarnessVersions } from './harness'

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
})
