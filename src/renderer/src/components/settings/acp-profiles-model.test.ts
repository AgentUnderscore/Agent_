import { describe, expect, it } from 'vitest'
import { label } from '../../../../shared/labels'
import type { AcpProfile } from '../../../../shared/harness'
import {
  acpDraftFromProfile,
  applyAcpDraft,
  blankAcpDraft,
  MAX_ACP_PROFILES,
  sameAcpProfiles,
  type AcpProfileDraft
} from './acp-profiles-model'

function profile(patch: Partial<AcpProfile> = {}): AcpProfile {
  return {
    id: 'agy',
    name: 'Antigravity',
    command: 'agy',
    args: ['acp'],
    env: { TOKEN: 'secret' },
    ...patch
  }
}

function draft(patch: Partial<AcpProfileDraft> = {}): AcpProfileDraft {
  return {
    name: 'Antigravity',
    id: 'agy',
    command: 'agy',
    args: '["acp"]',
    env: '{}',
    ...patch
  }
}

function errorField(result: ReturnType<typeof applyAcpDraft>, field: string): string | undefined {
  return result.ok ? undefined : result.errors[field as keyof typeof result.errors]
}

describe('ACP profile draft model', () => {
  it('creates a blank draft and round-trips an existing profile', () => {
    expect(blankAcpDraft()).toEqual({
      name: '',
      id: '',
      command: '',
      args: '[]',
      env: '{}'
    })
    const existing = profile({ args: ['acp', '--stdio'], env: { TOKEN: 'secret', MODE: 'fast' } })
    const draftValue = acpDraftFromProfile(existing)
    expect(JSON.parse(draftValue.args)).toEqual(['acp', '--stdio'])
    expect(JSON.parse(draftValue.env)).toEqual({ TOKEN: 'secret', MODE: 'fast' })
  })

  it('applies a trimmed new profile and appends it to the editable list', () => {
    const original = [profile()]
    const result = applyAcpDraft(
      original,
      draft({
        name: '  New agent  ',
        id: '  new-agent  ',
        command: '  agent --acp  ',
        args: '["acp", "--stdio"]',
        env: '{"API_KEY":"value"}'
      }),
      null
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.profile).toEqual({
      id: 'new-agent',
      name: 'New agent',
      command: 'agent --acp',
      args: ['acp', '--stdio'],
      env: { API_KEY: 'value' }
    })
    expect(result.profiles).toEqual([...original, result.profile])
  })

  it('replaces the edited profile in place and rejects a trimmed duplicate id', () => {
    const first = profile()
    const second = profile({ id: 'other', name: 'Other', command: 'other' })
    const duplicate = applyAcpDraft(
      [first, second],
      draft({ name: 'Renamed', id: '  other  ' }),
      'agy'
    )
    expect(duplicate.ok).toBe(false)
    expect(errorField(duplicate, 'id')).toBe(label('harnesses.acp.idDuplicate'))

    const edited = applyAcpDraft(
      [first, second],
      draft({ name: '  Renamed  ', id: ' agy ' }),
      'agy'
    )
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.profiles).toHaveLength(2)
    expect(edited.profiles[0]?.name).toBe('Renamed')
    expect(edited.profiles[0]?.id).toBe('agy')
  })

  it('reports name, id and command errors with the shared error labels', () => {
    const badName = applyAcpDraft([], draft({ name: '   ' }), null)
    expect(errorField(badName, 'name')).toBe(label('harnesses.acp.nameError'))

    const badId = applyAcpDraft([], draft({ id: 'Bad_ID' }), null)
    expect(errorField(badId, 'id')).toBe(label('harnesses.acp.idError'))

    const badCommand = applyAcpDraft([], draft({ command: '   ' }), null)
    expect(errorField(badCommand, 'command')).toBe(label('harnesses.acp.commandError'))
  })

  it('validates JSON arguments and environment values', () => {
    const invalidJsonArgs = applyAcpDraft([], draft({ args: '[' }), null)
    expect(errorField(invalidJsonArgs, 'args')).toBe(label('harnesses.acp.argsError'))

    const notArray = applyAcpDraft([], draft({ args: '{}' }), null)
    expect(errorField(notArray, 'args')).toBe(label('harnesses.acp.argsError'))

    const tooManyArgs = applyAcpDraft(
      [],
      draft({ args: JSON.stringify(Array.from({ length: 33 }, () => 'a')) }),
      null
    )
    expect(errorField(tooManyArgs, 'args')).toBe(label('harnesses.acp.argsError'))

    const longArg = applyAcpDraft([], draft({ args: JSON.stringify(['a'.repeat(501)]) }), null)
    expect(errorField(longArg, 'args')).toBe(label('harnesses.acp.argsError'))

    const invalidJsonEnv = applyAcpDraft([], draft({ env: '{' }), null)
    expect(errorField(invalidJsonEnv, 'env')).toBe(label('harnesses.acp.envError'))

    const notObject = applyAcpDraft([], draft({ env: '[]' }), null)
    expect(errorField(notObject, 'env')).toBe(label('harnesses.acp.envError'))

    const badEnvName = applyAcpDraft([], draft({ env: '{"1BAD":"x"}' }), null)
    expect(errorField(badEnvName, 'env')).toBe(label('harnesses.acp.envError'))

    const nonStringEnv = applyAcpDraft([], draft({ env: '{"TOKEN":1}' }), null)
    expect(errorField(nonStringEnv, 'env')).toBe(label('harnesses.acp.envError'))

    const longEnv = applyAcpDraft([], draft({ env: `{"TOKEN":"${'a'.repeat(4097)}"}` }), null)
    expect(errorField(longEnv, 'env')).toBe(label('harnesses.acp.envError'))
  })

  it('rejects a profile beyond the 20 profile limit', () => {
    const existing = Array.from({ length: MAX_ACP_PROFILES }, (_, index) =>
      profile({ id: `agent-${index}`, name: `Agent ${index}` })
    )
    const result = applyAcpDraft(existing, draft({ id: 'one-more' }), null)
    expect(result.ok).toBe(false)
    expect(errorField(result, 'limit')).toBe(label('harnesses.acp.limit'))
  })
})

describe('sameAcpProfiles', () => {
  it('compares profiles structurally and ignores environment key order', () => {
    const left = [profile({ args: ['a', 'b'], env: { A: '1', B: '2' } })]
    const right = [profile({ args: ['a', 'b'], env: { B: '2', A: '1' } })]
    expect(sameAcpProfiles(left, right)).toBe(true)
    expect(sameAcpProfiles(left, [profile({ name: 'Changed' })])).toBe(false)
    expect(sameAcpProfiles(left, [profile({ args: ['a'] })])).toBe(false)
    expect(sameAcpProfiles(left, [])).toBe(false)
  })
})
