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

  it('trims tokens and drops an empty loopback token', () => {
    expect(
      a2aServerSettingsSchema.parse({
        enabled: true,
        mode: 'loopback',
        token: '  loop-secret  ',
        exposures: []
      })
    ).toMatchObject({ token: 'loop-secret' })
    const empty = a2aServerSettingsSchema.parse({ token: '   ' })
    expect(empty.token).toBeUndefined()
    expect('token' in empty).toBe(false)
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

  it('requires a token of at least 16 characters only for LAN mode', () => {
    expect(
      a2aServerSettingsSchema.safeParse({ mode: 'lan', token: undefined }).success
    ).toBe(false)
    expect(
      a2aServerSettingsSchema.safeParse({ mode: 'lan', token: 'short-token' }).success
    ).toBe(false)
    expect(
      a2aServerSettingsSchema.safeParse({ mode: 'lan', token: 'x'.repeat(15) }).success
    ).toBe(false)
    expect(
      a2aServerSettingsSchema.safeParse({ mode: 'lan', token: 'x'.repeat(16) }).success
    ).toBe(true)
    expect(a2aServerSettingsSchema.safeParse({ mode: 'loopback' }).success).toBe(true)
    expect(
      a2aServerSettingsSchema.safeParse({ mode: 'loopback', token: 'short' }).success
    ).toBe(true)
    expect(
      a2aServerSettingsSchema.safeParse({ mode: 'loopback', token: 'x'.repeat(257) }).success
    ).toBe(false)
  })

  it('validates the IPC settings input envelope', () => {
    const parsed = setA2aServerSchema.parse({
      settings: { enabled: true, mode: 'loopback', exposures: [] }
    })
    expect(parsed.settings).toEqual({ enabled: true, mode: 'loopback', exposures: [] })
    expect(setA2aServerSchema.safeParse({}).success).toBe(false)
    expect(
      setA2aServerSchema.safeParse({
        settings: { mode: 'lan', token: 'too-short', exposures: [] }
      }).success
    ).toBe(false)
  })
})
