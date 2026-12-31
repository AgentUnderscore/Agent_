import { describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import type { A2aServerSettings } from '../../../../shared/a2a-server'
import {
  MAX_A2A_EXPOSURES,
  applyIdEdit,
  applyKindChange,
  applyTargetSelection,
  blankExposureDraft,
  draftFromSettings,
  draftToSettings,
  firstInvalidField,
  generateA2aToken,
  isA2aDraftDirty,
  safeA2aErrorDetail,
  safeA2aStatusDetail,
  slugFromName,
  targetOptions,
  validateA2aDraft,
  type A2aExposureDraft,
  type A2aSettingsDraft,
  type A2aTargetOption
} from './a2a-server-model'

const AGENTS: A2aTargetOption[] = [
  { id: 'a1', name: 'Research Bot' },
  { id: 'a2', name: 'Same Name' },
  { id: 'a3', name: 'Same Name' },
  { id: 'a4', name: '!!!' }
]
const TEAMS: A2aTargetOption[] = [{ id: 't1', name: 'Delivery Team' }]

function settings(patch: Partial<A2aServerSettings> = {}): A2aServerSettings {
  return { enabled: false, mode: 'loopback', exposures: [], ...patch }
}

function draft(patch: Partial<A2aSettingsDraft> = {}): A2aSettingsDraft {
  return {
    enabled: false,
    mode: 'loopback',
    token: '',
    clearToken: false,
    exposures: [{ key: 'r1', id: 'research', kind: 'agent', targetId: 'a1', idEdited: true }],
    ...patch
  }
}

function row(patch: Partial<A2aExposureDraft> = {}): A2aExposureDraft {
  return { key: 'r1', id: '', kind: 'agent', targetId: '', idEdited: false, ...patch }
}

describe('A2A draft conversion', () => {
  it('converts saved settings to a draft and back with an empty write-only token', () => {
    const saved = settings({
      enabled: true,
      mode: 'lan',
      exposures: [{ id: 'research', kind: 'agent', targetId: 'a1' }]
    })
    const converted = draftFromSettings(saved, 5)
    expect(converted.token).toBe('')
    expect(converted.clearToken).toBe(false)
    expect(converted.exposures).toEqual([
      { key: 'r5', id: 'research', kind: 'agent', targetId: 'a1', idEdited: true }
    ])
    expect(draftToSettings(converted)).toEqual(saved)

    const noToken = draftToSettings(draft({ token: 'replacement-token-123', clearToken: true }))
    expect(Object.hasOwn(noToken, 'token')).toBe(false)
    expect(Object.hasOwn(noToken, 'clearToken')).toBe(false)
  })

  it('trims submitted exposure values and never persists the draft token', () => {
    const submitted = draftToSettings(
      draft({
        token: '  token-1234567890  ',
        exposures: [{ key: 'r1', id: ' research ', kind: 'team', targetId: ' t1 ', idEdited: true }]
      })
    )
    expect(Object.hasOwn(submitted, 'token')).toBe(false)
    expect(submitted.exposures[0]).toEqual({ id: 'research', kind: 'team', targetId: 't1' })
  })

  it('detects dirty drafts from settings or token edits only', () => {
    const baseline = settings({
      exposures: [{ id: 'research', kind: 'agent', targetId: 'a1' }]
    })
    expect(isA2aDraftDirty(draft(), baseline)).toBe(false)
    expect(
      isA2aDraftDirty(
        draft({
          token: '   ',
          exposures: [
            { key: 'other', id: ' research ', kind: 'agent', targetId: ' a1 ', idEdited: false }
          ]
        }),
        baseline
      )
    ).toBe(false)
    expect(isA2aDraftDirty(draft({ enabled: true }), baseline)).toBe(true)
    expect(isA2aDraftDirty(draft({ mode: 'lan' }), baseline)).toBe(true)
    expect(isA2aDraftDirty(draft({ token: 'replacement-token-123' }), baseline)).toBe(true)
    expect(isA2aDraftDirty(draft({ clearToken: true }), baseline)).toBe(true)
  })
})

describe('A2A helpers', () => {
  it('suggests a lowercase slug from a target name and truncates to 32 characters', () => {
    expect(slugFromName('Research Bot')).toBe('research-bot')
    expect(slugFromName('  Hello, World!! ')).toBe('hello-world')
    expect(slugFromName('!!!')).toBe('')
    expect(slugFromName('A'.repeat(40))).toBe('a'.repeat(32))
    expect(slugFromName(`${'a'.repeat(31)} tail`)).toBe('a'.repeat(31))
  })

  it('generates a long token with crypto, not Math.random', () => {
    const random = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random must not be used')
    })
    try {
      const first = generateA2aToken()
      const second = generateA2aToken()
      expect(first).toMatch(/^[A-Za-z0-9_-]{16,256}$/)
      expect(second).toMatch(/^[A-Za-z0-9_-]{16,256}$/)
      expect(first).not.toBe(second)
    } finally {
      random.mockRestore()
    }
  })

  it('fills an untouched ID from the target and preserves edited IDs and collisions', () => {
    const blank = row()
    expect(applyTargetSelection(blank, 'a1', 'Research Bot')).toEqual({
      ...blank,
      targetId: 'a1',
      id: 'research-bot'
    })
    expect(applyTargetSelection(blank, 'a4', '!!!')).toEqual({ ...blank, targetId: 'a4' })
    const suggested = applyTargetSelection(blank, 'a1', 'Research Bot')
    expect(applyTargetSelection(suggested, 'a4', '!!!')).toEqual({
      ...suggested,
      targetId: 'a4',
      id: ''
    })
    expect(
      applyTargetSelection({ ...blank, targetId: 'a1', id: 'research-bot' }, 'a4', '!!!')
    ).toEqual({
      ...blank,
      targetId: 'a4',
      id: ''
    })
    const edited = row({ id: 'custom', idEdited: true })
    expect(applyTargetSelection(edited, 'a1', 'Research Bot')).toEqual({
      ...edited,
      targetId: 'a1'
    })
    const first = applyTargetSelection(row(), 'a2', 'Same Name')
    const second = applyTargetSelection(row({ key: 'r2' }), 'a3', 'Same Name')
    expect(first.id).toBe('same-name')
    expect(second.id).toBe('same-name')
    expect(applyTargetSelection(first, 'a2', 'Same Name')).toBe(first)
  })

  it('clears the target and an unedited suggestion when kind changes', () => {
    const untouched = row({ targetId: 'a1', id: 'research-bot' })
    expect(applyKindChange(untouched, 'team')).toEqual({
      ...untouched,
      kind: 'team',
      targetId: '',
      id: ''
    })
    const edited = row({ targetId: 'a1', id: 'custom', idEdited: true })
    expect(applyKindChange(edited, 'team')).toEqual({
      ...edited,
      kind: 'team',
      targetId: '',
      id: 'custom'
    })
    expect(applyKindChange(edited, 'agent')).toBe(edited)
  })

  it('marks a manual ID edit as edited', () => {
    const edited = applyIdEdit(row(), 'manual')
    expect(edited).toEqual({ ...row(), id: 'manual', idEdited: true })
    expect(applyIdEdit(edited, 'manual')).toBe(edited)
  })

  it('keeps a saved exposure ID when retargeting so its public URL stays stable', () => {
    const saved = draftFromSettings(
      settings({ exposures: [{ id: 'research', kind: 'agent', targetId: 'a1' }] })
    )
    const savedRow = saved.exposures[0]
    expect(savedRow?.idEdited).toBe(true)
    const retargeted = applyTargetSelection(savedRow!, 'a2', 'Same Name')
    expect(retargeted.id).toBe('research')
    expect(retargeted.idEdited).toBe(true)
    expect(retargeted.targetId).toBe('a2')
  })

  it('allowlists only safe backend error details', () => {
    const disabled = 'The experimental harness orchestrator is disabled'
    const lanToken = 'LAN mode requires a bearer token of at least 16 characters'
    expect(safeA2aErrorDetail(new Error(disabled))).toBe(disabled)
    expect(safeA2aErrorDetail(new Error(lanToken))).toBe(lanToken)
    expect(safeA2aErrorDetail(new Error('failed for token secret-123456'))).toBe('')
    expect(safeA2aErrorDetail('unexpected failure')).toBe('')
    expect(safeA2aStatusDetail(disabled)).toBe(disabled)
    expect(safeA2aStatusDetail(lanToken)).toBe(lanToken)
    expect(safeA2aStatusDetail('failed for token secret-123456')).toBeNull()
    expect(safeA2aStatusDetail(undefined)).toBeNull()
  })

  it('lists target options for the kind and keeps a missing saved target visible', () => {
    expect(targetOptions('agent', '', AGENTS, TEAMS).map((option) => option.value)).toEqual([
      'a1',
      'a2',
      'a3',
      'a4'
    ])
    expect(targetOptions('team', '', AGENTS, TEAMS).map((option) => option.value)).toEqual(['t1'])
    const missing = targetOptions('agent', 'gone', AGENTS, TEAMS)
    expect(missing[0]).toEqual({
      value: 'gone',
      label: label('settings.a2a.missingTarget', { id: 'gone' })
    })
    expect(targetOptions('agent', 'a1', AGENTS, TEAMS)[0]?.value).toBe('a1')
  })
})

describe('A2A validation', () => {
  it('accepts a valid draft with any loopback token length and returns no invalid field', () => {
    const errors = validateA2aDraft(draft({ token: 'short' }), AGENTS, TEAMS)
    expect(errors.rows).toEqual({})
    expect(errors.token).toBeUndefined()
    expect(errors.limit).toBeUndefined()
    expect(firstInvalidField(errors, draft())).toBeNull()
  })

  it('rejects short LAN tokens and reports over-long tokens in both modes', () => {
    const shortLan = draft({ mode: 'lan', token: 'fifteen-chars!!' })
    const shortErrors = validateA2aDraft(shortLan, AGENTS, TEAMS)
    expect(shortErrors.token).toBe(label('settings.a2a.tokenInvalid'))
    expect(firstInvalidField(shortErrors, shortLan)).toEqual({ kind: 'token' })

    const tooLongLoopback = draft({ token: 't'.repeat(257) })
    expect(validateA2aDraft(tooLongLoopback, AGENTS, TEAMS).token).toBe(
      label('settings.a2a.tokenTooLong')
    )
    const tooLongLan = draft({ mode: 'lan', token: 't'.repeat(257) })
    expect(validateA2aDraft(tooLongLan, AGENTS, TEAMS).token).toBe(
      label('settings.a2a.tokenTooLong')
    )
    expect(validateA2aDraft(draft({ token: 't'.repeat(256) }), AGENTS, TEAMS).token).toBeUndefined()
    expect(
      validateA2aDraft(draft({ mode: 'lan', token: 't'.repeat(256) }), AGENTS, TEAMS).token
    ).toBeUndefined()
    expect(validateA2aDraft(draft({ token: ' '.repeat(300) }), AGENTS, TEAMS).token).toBeUndefined()
    expect(
      validateA2aDraft(draft({ mode: 'lan', token: ' '.repeat(300) }), AGENTS, TEAMS).token
    ).toBe(label('settings.a2a.tokenInvalid'))
  })

  it('lets LAN preserve a stored token but rejects a missing, cleared or short one', () => {
    const blankLan = draft({ mode: 'lan', token: '' })
    expect(validateA2aDraft(blankLan, AGENTS, TEAMS, false, false).token).toBe(
      label('settings.a2a.tokenInvalid')
    )
    expect(validateA2aDraft(blankLan, AGENTS, TEAMS, false, true).token).toBeUndefined()

    const clearedLan = draft({ mode: 'lan', token: '', clearToken: true })
    expect(validateA2aDraft(clearedLan, AGENTS, TEAMS, false, true).token).toBe(
      label('settings.a2a.tokenInvalid')
    )

    const shortReplacement = draft({ mode: 'lan', token: 'fifteen-chars!!' })
    expect(validateA2aDraft(shortReplacement, AGENTS, TEAMS, false, true).token).toBe(
      label('settings.a2a.tokenInvalid')
    )

    const replacement = draft({ mode: 'lan', token: 'sixteen-chars!!!' })
    expect(validateA2aDraft(replacement, AGENTS, TEAMS, false, false).token).toBeUndefined()

    const clearedLoopback = draft({ mode: 'loopback', token: '', clearToken: true })
    expect(validateA2aDraft(clearedLoopback, AGENTS, TEAMS, false, true).token).toBeUndefined()
  })

  it('rejects missing or mismatched targets, invalid slugs and duplicate IDs', () => {
    const missing = draft({
      exposures: [{ key: 'r1', id: 'research', kind: 'team', targetId: 'a1', idEdited: true }]
    })
    expect(validateA2aDraft(missing, AGENTS, TEAMS).rows.r1?.target).toBe(
      label('settings.a2a.targetRequired')
    )
    expect(firstInvalidField(validateA2aDraft(missing, AGENTS, TEAMS), missing)).toEqual({
      kind: 'row',
      key: 'r1',
      field: 'target'
    })

    const invalidId = draft({
      exposures: [{ key: 'r1', id: 'Bad ID', kind: 'agent', targetId: 'a1', idEdited: true }]
    })
    expect(validateA2aDraft(invalidId, AGENTS, TEAMS).rows.r1?.id).toBe(
      label('settings.a2a.idInvalid')
    )

    const duplicate = draft({
      exposures: [
        { key: 'r1', id: 'same', kind: 'agent', targetId: 'a1', idEdited: true },
        { key: 'r2', id: ' same ', kind: 'agent', targetId: 'a2', idEdited: true }
      ]
    })
    const duplicateErrors = validateA2aDraft(duplicate, AGENTS, TEAMS)
    expect(duplicateErrors.rows.r1?.id).toBe(label('settings.a2a.idDuplicate'))
    expect(duplicateErrors.rows.r2?.id).toBe(label('settings.a2a.idDuplicate'))
    expect(firstInvalidField(duplicateErrors, duplicate)).toEqual({
      kind: 'row',
      key: 'r1',
      field: 'id'
    })
  })

  it('blocks cached team targets while targets are stale but leaves agent rows and no-team drafts alone', () => {
    const teamDraft = draft({
      exposures: [{ key: 'r1', id: 'delivery', kind: 'team', targetId: 't1', idEdited: true }]
    })
    const staleErrors = validateA2aDraft(teamDraft, AGENTS, TEAMS, true)
    expect(staleErrors.rows.r1?.target).toBe(label('settings.a2a.refreshTargetsBlocked'))
    expect(firstInvalidField(staleErrors, teamDraft)).toEqual({
      kind: 'row',
      key: 'r1',
      field: 'target'
    })
    expect(validateA2aDraft(teamDraft, AGENTS, TEAMS, false).rows).toEqual({})

    const missingTeam = draft({
      exposures: [{ key: 'r1', id: 'delivery', kind: 'team', targetId: 'gone', idEdited: true }]
    })
    expect(validateA2aDraft(missingTeam, AGENTS, TEAMS, true).rows.r1?.target).toBe(
      label('settings.a2a.targetRequired')
    )

    const agentDraft = draft()
    expect(validateA2aDraft(agentDraft, AGENTS, TEAMS, true).rows).toEqual({})
    const emptyDraft = draft({ exposures: [] })
    expect(validateA2aDraft(emptyDraft, AGENTS, TEAMS, true).rows).toEqual({})
  })

  it('rejects more than the maximum exposure count', () => {
    const exposures: A2aExposureDraft[] = Array.from(
      { length: MAX_A2A_EXPOSURES + 1 },
      (_, index) => ({
        key: `r${index + 1}`,
        id: `exposure-${index + 1}`,
        kind: 'agent',
        targetId: 'a1',
        idEdited: true
      })
    )
    const tooMany = draft({ exposures })
    const errors = validateA2aDraft(tooMany, AGENTS, TEAMS)
    expect(errors.limit).toBe(label('settings.a2a.limit'))
    expect(firstInvalidField(errors, tooMany)).toEqual({ kind: 'limit' })
  })

  it('reports the first invalid field in visual order', () => {
    const broken = draft({
      mode: 'lan',
      token: '',
      exposures: [{ key: 'r1', id: 'Bad ID', kind: 'agent', targetId: '', idEdited: true }]
    })
    const errors = validateA2aDraft(broken, AGENTS, TEAMS)
    expect(firstInvalidField(errors, broken)).toEqual({ kind: 'token' })
    expect(blankExposureDraft('r2')).toEqual({
      key: 'r2',
      id: '',
      kind: 'agent',
      targetId: '',
      idEdited: false
    })
  })
})
