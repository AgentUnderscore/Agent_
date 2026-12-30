import { describe, expect, it } from 'vitest'
import {
  DEFAULT_UPDATE_SETTINGS,
  MAX_UPDATE_INTERVAL_MINUTES,
  MIN_UPDATE_INTERVAL_MINUTES,
  applyUpdateSettingsPatch,
  clampUpdatePercent,
  resolveUpdateSettings,
  updateSettingsPatchSchema,
  updateSettingsSchema
} from './update'

describe('update settings', () => {
  it('defaults to automatic stable checks every 30 minutes', () => {
    expect(DEFAULT_UPDATE_SETTINGS).toEqual({
      autoCheck: true,
      intervalMinutes: 30,
      channel: 'stable'
    })
    expect(resolveUpdateSettings(undefined)).toEqual(DEFAULT_UPDATE_SETTINGS)
  })

  it('accepts the interval bounds and channels and rejects invalid values', () => {
    expect(
      updateSettingsSchema.parse({
        autoCheck: true,
        intervalMinutes: MIN_UPDATE_INTERVAL_MINUTES,
        channel: 'prerelease'
      }).intervalMinutes
    ).toBe(5)
    expect(
      updateSettingsSchema.parse({
        autoCheck: false,
        intervalMinutes: MAX_UPDATE_INTERVAL_MINUTES,
        channel: 'stable'
      }).intervalMinutes
    ).toBe(1440)
    expect(
      updateSettingsSchema.safeParse({ autoCheck: true, intervalMinutes: 4, channel: 'stable' })
        .success
    ).toBe(false)
    expect(
      updateSettingsSchema.safeParse({
        autoCheck: true,
        intervalMinutes: 30,
        channel: 'nightly'
      }).success
    ).toBe(false)
    expect(
      updateSettingsSchema.safeParse({
        autoCheck: true,
        intervalMinutes: 30.5,
        channel: 'stable'
      }).success
    ).toBe(false)
  })

  it('falls back field by field when stored values are invalid', () => {
    expect(resolveUpdateSettings({ autoCheck: false })).toEqual({
      autoCheck: false,
      intervalMinutes: 30,
      channel: 'stable'
    })
    expect(resolveUpdateSettings({ intervalMinutes: 60, channel: 'prerelease' })).toEqual({
      autoCheck: true,
      intervalMinutes: 60,
      channel: 'prerelease'
    })
    expect(resolveUpdateSettings({ autoCheck: 'yes', intervalMinutes: 60 })).toEqual(
      DEFAULT_UPDATE_SETTINGS
    )
  })

  it('uses the supplied default channel for missing or invalid values', () => {
    expect(resolveUpdateSettings(undefined, 'prerelease')).toEqual({
      autoCheck: true,
      intervalMinutes: 30,
      channel: 'prerelease'
    })
    expect(resolveUpdateSettings({ autoCheck: false }, 'prerelease')).toEqual({
      autoCheck: false,
      intervalMinutes: 30,
      channel: 'prerelease'
    })
    expect(resolveUpdateSettings({ autoCheck: 'yes', intervalMinutes: 60 }, 'prerelease')).toEqual({
      autoCheck: true,
      intervalMinutes: 30,
      channel: 'prerelease'
    })
    expect(
      resolveUpdateSettings(
        { autoCheck: false, intervalMinutes: 45, channel: 'nightly' },
        'prerelease'
      )
    ).toEqual({
      autoCheck: true,
      intervalMinutes: 30,
      channel: 'prerelease'
    })
  })

  it('prefers an explicit valid stored channel over the supplied default', () => {
    expect(resolveUpdateSettings({ channel: 'stable' }, 'prerelease')).toMatchObject({
      channel: 'stable'
    })
    expect(
      resolveUpdateSettings(
        { autoCheck: false, intervalMinutes: 60, channel: 'stable' },
        'prerelease'
      )
    ).toEqual({
      autoCheck: false,
      intervalMinutes: 60,
      channel: 'stable'
    })
    expect(resolveUpdateSettings({ channel: 'prerelease' }, 'stable')).toMatchObject({
      channel: 'prerelease'
    })
  })

  it('patches current settings and rejects an invalid merged interval', () => {
    const current = { autoCheck: true, intervalMinutes: 30, channel: 'stable' as const }
    expect(applyUpdateSettingsPatch(current, { autoCheck: false })).toEqual({
      autoCheck: false,
      intervalMinutes: 30,
      channel: 'stable'
    })
    expect(
      applyUpdateSettingsPatch(current, { intervalMinutes: 60, channel: 'prerelease' })
    ).toEqual({
      autoCheck: true,
      intervalMinutes: 60,
      channel: 'prerelease'
    })
    expect(() => applyUpdateSettingsPatch(current, { intervalMinutes: 2 })).toThrow()
  })

  it('validates partial patches without requiring all fields', () => {
    expect(updateSettingsPatchSchema.parse({ autoCheck: false })).toEqual({ autoCheck: false })
    expect(updateSettingsPatchSchema.parse({ channel: 'prerelease' })).toEqual({
      channel: 'prerelease'
    })
  })
})

describe('update percent', () => {
  it.each([
    [46.4, 46],
    [46.5, 47],
    [0, 0],
    [100, 100]
  ])('rounds %s to %s', (value, expected) => {
    expect(clampUpdatePercent(value)).toBe(expected)
  })

  it.each([
    [-0.4, 0],
    [-50, 0],
    [100.4, 100],
    [250, 100]
  ])('clamps %s to %s', (value, expected) => {
    expect(clampUpdatePercent(value)).toBe(expected)
  })

  it.each([undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'returns null for unavailable input %s',
    (value) => {
      expect(clampUpdatePercent(value)).toBeNull()
    }
  )
})
