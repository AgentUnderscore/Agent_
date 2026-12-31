import { describe, expect, it } from 'vitest'
import {
  ACP_ADAPTER_PREFIX,
  ACP_ENV_NAME_RE,
  ACP_PROFILE_ID_RE,
  acpAdapterId,
  acpProfileIdFromAdapterId,
  acpProfileSchema,
  acpProfilesSchema,
  isAcpAdapterId,
  setAcpProfilesInputSchema,
  type AcpProfile
} from './acp'

function profile(overrides: Record<string, unknown> = {}): AcpProfile {
  return acpProfileSchema.parse({
    id: 'agy',
    name: 'Antigravity CLI',
    command: 'agy',
    ...overrides
  })
}

describe('acpProfileSchema', () => {
  it('trims required fields and defaults args and env', () => {
    expect(
      acpProfileSchema.parse({
        id: ' agy ',
        name: ' Antigravity CLI ',
        command: ' C:\\Tools\\agy.exe '
      })
    ).toEqual({
      id: 'agy',
      name: 'Antigravity CLI',
      command: 'C:\\Tools\\agy.exe',
      args: [],
      env: {}
    })
  })

  it('preserves own __proto__ environment entries from JSON input', () => {
    const parsed = acpProfileSchema.parse({
      id: 'agy',
      name: 'Agy',
      command: 'agy',
      env: JSON.parse('{"__proto__":"value","OK":"yes"}')
    })
    expect(Object.hasOwn(parsed.env, '__proto__')).toBe(true)
    expect(parsed.env['__proto__']).toBe('value')
    expect(parsed.env.OK).toBe('yes')
    expect(Object.getPrototypeOf(parsed.env)).toBe(Object.prototype)
  })

  it('keeps configured args and environment entries', () => {
    expect(
      profile({
        args: ['acp', '--disable-telemetry'],
        env: { ACP_TOKEN: 'secret', PATH_EXTRA: '/opt/bin' }
      })
    ).toMatchObject({ args: ['acp', '--disable-telemetry'], env: { ACP_TOKEN: 'secret' } })
  })

  it.each(['Agy', '-agy', 'agy_cli', 'a b', '', 'a'.repeat(33)])(
    'rejects invalid profile id %j',
    (id) => {
      expect(acpProfileSchema.safeParse({ id, name: 'A', command: 'agy' }).success).toBe(false)
    }
  )

  it.each([
    { field: 'name', value: '' },
    { field: 'name', value: '   ' },
    { field: 'name', value: 'n'.repeat(81) },
    { field: 'command', value: '' },
    { field: 'command', value: 'c'.repeat(1025) }
  ])('rejects bad $field', ({ field, value }) => {
    expect(
      acpProfileSchema.safeParse({ id: 'agy', name: 'A', command: 'agy', [field]: value }).success
    ).toBe(false)
  })

  it('rejects oversized args, too many args and non-string args', () => {
    expect(profile({ args: ['a'.repeat(500)] }).args).toHaveLength(1)
    expect(profile({ args: Array.from({ length: 32 }, () => 'a') }).args).toHaveLength(32)
    expect(
      acpProfileSchema.safeParse({
        id: 'agy',
        name: 'A',
        command: 'agy',
        args: ['a'.repeat(501)]
      }).success
    ).toBe(false)
    expect(
      acpProfileSchema.safeParse({
        id: 'agy',
        name: 'A',
        command: 'agy',
        args: Array.from({ length: 33 }, () => 'a')
      }).success
    ).toBe(false)
    expect(
      acpProfileSchema.safeParse({ id: 'agy', name: 'A', command: 'agy', args: [1] }).success
    ).toBe(false)
  })

  it.each(['1BAD', 'A-B', 'A B', '', 'a'.repeat(129)])(
    'rejects invalid env name %j',
    (name) => {
      expect(
        acpProfileSchema.safeParse({ id: 'agy', name: 'A', command: 'agy', env: { [name]: 'x' } })
          .success
      ).toBe(false)
    }
  )

  it('accepts shell env names and rejects oversized env values', () => {
    expect(profile({ env: { _A1: 'x' } }).env).toEqual({ _A1: 'x' })
    expect(
      acpProfileSchema.safeParse({
        id: 'agy',
        name: 'A',
        command: 'agy',
        env: { A: 'x'.repeat(4097) }
      }).success
    ).toBe(false)
    expect(
      acpProfileSchema.safeParse({
        id: 'agy',
        name: 'A',
        command: 'agy',
        env: { A: 1 }
      }).success
    ).toBe(false)
  })
})

describe('acpProfilesSchema', () => {
  it('accepts an empty list and up to 20 profiles', () => {
    expect(acpProfilesSchema.parse([])).toEqual([])
    const profiles = Array.from({ length: 20 }, (_, index) => ({ id: `p${index}`, name: 'A', command: 'a' }))
    expect(acpProfilesSchema.parse(profiles)).toHaveLength(20)
    expect(
      acpProfilesSchema.safeParse([...profiles, { id: 'p20', name: 'A', command: 'a' }]).success
    ).toBe(false)
  })

  it('rejects duplicate ids at the second occurrence', () => {
    const result = acpProfilesSchema.safeParse([
      { id: 'agy', name: 'A', command: 'a' },
      { id: 'other', name: 'B', command: 'b' },
      { id: 'agy', name: 'C', command: 'c' }
    ])
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({
        message: 'Duplicate ACP profile id: agy',
        path: [2, 'id']
      })
    }
  })

  it('validates the set-input wrapper', () => {
    expect(setAcpProfilesInputSchema.parse({ profiles: [] })).toEqual({ profiles: [] })
    expect(setAcpProfilesInputSchema.safeParse({}).success).toBe(false)
    expect(setAcpProfilesInputSchema.safeParse({ profiles: 'bad' }).success).toBe(false)
  })
})

describe('ACP adapter id helpers', () => {
  it('round-trips profile ids through the acp: prefix', () => {
    expect(ACP_ADAPTER_PREFIX).toBe('acp:')
    expect(acpAdapterId('agy')).toBe('acp:agy')
    expect(isAcpAdapterId('acp:agy')).toBe(true)
    expect(isAcpAdapterId('opencode')).toBe(false)
    expect(isAcpAdapterId('acp')).toBe(false)
    expect(acpProfileIdFromAdapterId('acp:agy')).toBe('agy')
    expect(acpProfileIdFromAdapterId('acp:')).toBe('')
    expect(acpProfileIdFromAdapterId('codex')).toBeNull()
  })

  it('pins the exported validation patterns', () => {
    expect(ACP_PROFILE_ID_RE.test('azure-2')).toBe(true)
    expect(ACP_PROFILE_ID_RE.test('Azure')).toBe(false)
    expect(ACP_ENV_NAME_RE.test('_TOKEN_2')).toBe(true)
    expect(ACP_ENV_NAME_RE.test('2TOKEN')).toBe(false)
  })
})
