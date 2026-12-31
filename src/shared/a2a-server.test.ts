import { describe, expect, it } from 'vitest'
import {
  a2aServerSettingsSchema,
  defaultA2aServerSettings,
  setA2aServerSchema
} from './a2a-server'

describe('A2A server settings schema', () => {
  it('defaults to disabled loopback with no exposures', () => {
    expect(defaultA2aServerSettings()).toEqual({
      enabled: false,
      mode: 'loopback',
      exposures: []
    })
    expect(a2aServerSettingsSchema.parse({})).toEqual(defaultA2aServerSettings())
  })

  it('never includes a token in stored/effective settings', () => {
    const parsed = a2aServerSettingsSchema.parse({
      enabled: true,
      mode: 'loopback',
      token: '  loop-secret  ',
      exposures: []
    })
    expect(parsed).toEqual({ enabled: true, mode: 'loopback', exposures: [] })
    expect('token' in parsed).toBe(false)
  })

  it('accepts a lowercase slug exposure and trims target ids', () => {
    const parsed = a2aServerSettingsSchema.parse({
      exposures: [{ id: 'researcher-1', kind: 'agent', targetId: '  bot-1  ' }]
    })
    expect(parsed.exposures).toEqual([
      { id: 'researcher-1', kind: 'agent', targetId: 'bot-1' }
    ])
  })

  it('rejects invalid exposure ids, duplicate ids and over-limit lists', () => {
    for (const id of ['', 'Bad', 'bad id', 'a'.repeat(33), '-bad']) {
      expect(
        a2aServerSettingsSchema.safeParse({
          exposures: [{ id, kind: 'agent', targetId: 'bot' }]
        }).success
      ).toBe(false)
    }
    expect(
      a2aServerSettingsSchema.safeParse({
        exposures: [
          { id: 'same', kind: 'agent', targetId: 'a' },
          { id: 'same', kind: 'team', targetId: 'b' }
        ]
      }).success
    ).toBe(false)
    const tooMany = Array.from({ length: 21 }, (_, index) => ({
      id: `exposure-${index}`,
      kind: 'agent',
      targetId: 'bot'
    }))
    expect(a2aServerSettingsSchema.safeParse({ exposures: tooMany }).success).toBe(false)
    expect(
      a2aServerSettingsSchema.safeParse({
        exposures: [{ id: 'ok', kind: 'agent', targetId: 'x'.repeat(129) }]
      }).success
    ).toBe(false)
  })

  it('allows stored LAN settings without a token so migrated settings stay LAN-enabled', () => {
    const parsed = a2aServerSettingsSchema.parse({ mode: 'lan', token: 'short-token' })
    expect(parsed).toEqual({ enabled: false, mode: 'lan', exposures: [] })
    expect(a2aServerSettingsSchema.safeParse({ mode: 'loopback', token: 'x'.repeat(300) }).success).toBe(
      true
    )
  })

  it('validates the IPC settings envelope with separate token and clearToken fields', () => {
    const parsed = setA2aServerSchema.parse({
      settings: { enabled: true, mode: 'lan', exposures: [] },
      token: '  replacement-token  '
    })
    expect(parsed).toEqual({
      settings: { enabled: true, mode: 'lan', exposures: [] },
      token: 'replacement-token'
    })
    expect(
      setA2aServerSchema.parse({
        settings: { enabled: true, mode: 'loopback', exposures: [] },
        token: '   ',
        clearToken: true
      })
    ).toEqual({
      settings: { enabled: true, mode: 'loopback', exposures: [] },
      clearToken: true
    })
    expect(setA2aServerSchema.safeParse({}).success).toBe(false)
    expect(
      setA2aServerSchema.safeParse({
        settings: { mode: 'loopback', exposures: [] },
        token: 'x'.repeat(257)
      }).success
    ).toBe(false)
    expect(
      setA2aServerSchema.safeParse({
        settings: { mode: 'loopback', exposures: [] },
        token: 'new-token',
        clearToken: true
      }).success
    ).toBe(false)
  })
})
