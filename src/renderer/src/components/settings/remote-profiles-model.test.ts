import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { appConfig } from '../../../../shared/config'
import type { RemoteProfile, RemoteProfileCredentialState } from '../../../../shared/harness'
import { label } from '../../../../shared/labels'
import {
  applyRemoteDraft,
  blankRemoteDraft,
  credentialStatusText,
  DEFAULT_REMOTE_CARD_PATH,
  draftDiffersFromSaved,
  droppedCredentialIds,
  firstErrorField,
  MAX_REMOTE_PROFILES,
  remoteDraftFromProfile,
  sameRemoteProfiles,
  type RemoteDraftErrors,
  type RemoteProfileDraft
} from './remote-profiles-model'

type OpenCodeProfile = Extract<RemoteProfile, { kind: 'opencode' }>
type A2aProfile = Extract<RemoteProfile, { kind: 'a2a' }>

function opencodeProfile(patch: Partial<OpenCodeProfile> = {}): OpenCodeProfile {
  return {
    kind: 'opencode',
    id: 'box',
    name: 'Build box',
    baseUrl: 'http://127.0.0.1:4096',
    auth: 'none',
    ...patch
  }
}

function a2aProfile(patch: Partial<A2aProfile> = {}): A2aProfile {
  return {
    kind: 'a2a',
    id: 'eve',
    name: 'Eve',
    baseUrl: 'https://agent.example',
    cardPath: DEFAULT_REMOTE_CARD_PATH,
    auth: 'none',
    ...patch
  }
}

function draft(patch: Partial<RemoteProfileDraft> = {}): RemoteProfileDraft {
  return {
    name: 'Build box',
    id: 'box',
    kind: 'opencode',
    baseUrl: 'http://127.0.0.1:4096',
    cardPath: DEFAULT_REMOTE_CARD_PATH,
    auth: 'none',
    ...patch
  }
}

function errorField(
  result: ReturnType<typeof applyRemoteDraft>,
  field: keyof RemoteDraftErrors
): string | undefined {
  return result.ok ? undefined : result.errors[field]
}

function errorsOf(result: ReturnType<typeof applyRemoteDraft>): RemoteDraftErrors {
  return result.ok ? {} : result.errors
}

const CONFIGURED: RemoteProfileCredentialState = { configured: true, persisted: true }
const NOT_CONFIGURED: RemoteProfileCredentialState = { configured: false, persisted: false }

describe('remote profile draft model', () => {
  it('builds a blank Remote OpenCode draft with no auth and the A2A card path preset', () => {
    expect(MAX_REMOTE_PROFILES).toBe(20)
    expect(DEFAULT_REMOTE_CARD_PATH).toBe('/.well-known/agent-card.json')
    expect(blankRemoteDraft()).toEqual({
      name: '',
      id: '',
      kind: 'opencode',
      baseUrl: '',
      cardPath: DEFAULT_REMOTE_CARD_PATH,
      auth: 'none'
    })
  })

  it('round-trips saved profiles of both kinds and auth choices into drafts', () => {
    expect(remoteDraftFromProfile(opencodeProfile({ auth: 'basic' }))).toEqual({
      name: 'Build box',
      id: 'box',
      kind: 'opencode',
      baseUrl: 'http://127.0.0.1:4096',
      cardPath: DEFAULT_REMOTE_CARD_PATH,
      auth: 'basic'
    })
    expect(
      remoteDraftFromProfile(a2aProfile({ auth: 'bearer', cardPath: '/a2a/card.json' }))
    ).toEqual({
      name: 'Eve',
      id: 'eve',
      kind: 'a2a',
      baseUrl: 'https://agent.example',
      cardPath: '/a2a/card.json',
      auth: 'bearer'
    })
  })

  it('stages a trimmed OpenCode profile with stripped trailing slashes', () => {
    const existing = [a2aProfile()]
    const result = applyRemoteDraft(
      existing,
      draft({
        name: '  Build box  ',
        id: '  build-box  ',
        baseUrl: '  http://127.0.0.1:4096///  ',
        auth: 'basic'
      }),
      null
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.profile).toEqual({
      kind: 'opencode',
      id: 'build-box',
      name: 'Build box',
      baseUrl: 'http://127.0.0.1:4096',
      auth: 'basic'
    })
    expect(result.profiles).toEqual([...existing, result.profile])
  })

  it('stages an A2A profile with its card path and bearer auth', () => {
    const result = applyRemoteDraft(
      [],
      draft({
        kind: 'a2a',
        name: ' Eve ',
        id: 'eve',
        baseUrl: 'https://agent.example/',
        cardPath: '  /a2a/card.json  ',
        auth: 'bearer'
      }),
      null
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.profile).toEqual({
      kind: 'a2a',
      id: 'eve',
      name: 'Eve',
      baseUrl: 'https://agent.example',
      cardPath: '/a2a/card.json',
      auth: 'bearer'
    })
  })

  it('uses the preset agent card path for a blank draft switched to A2A', () => {
    const result = applyRemoteDraft(
      [],
      {
        ...blankRemoteDraft(),
        name: 'Eve',
        id: 'eve',
        kind: 'a2a',
        baseUrl: 'https://agent.example'
      },
      null
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.profile.kind).toBe('a2a')
    if (result.profile.kind !== 'a2a') return
    expect(result.profile.cardPath).toBe(DEFAULT_REMOTE_CARD_PATH)
  })

  it('keeps only the auth mode each profile kind supports', () => {
    const opencode = applyRemoteDraft([], draft({ auth: 'bearer' }), null)
    expect(opencode.ok).toBe(true)
    if (!opencode.ok) return
    expect(opencode.profile.auth).toBe('none')

    const a2a = applyRemoteDraft(
      [],
      draft({
        kind: 'a2a',
        id: 'eve',
        name: 'Eve',
        baseUrl: 'https://agent.example',
        auth: 'basic'
      }),
      null
    )
    expect(a2a.ok).toBe(true)
    if (!a2a.ok) return
    expect(a2a.profile.auth).toBe('none')
  })

  it('replaces an edited profile in place and keeps the list order', () => {
    const box = opencodeProfile()
    const eve = a2aProfile()
    const result = applyRemoteDraft([box, eve], draft({ name: 'Renamed box' }), 'box')

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.profiles).toEqual([opencodeProfile({ name: 'Renamed box' }), eve])
    expect(result.profile.name).toBe('Renamed box')
  })

  it('reports name errors outside the 1 to 80 character range', () => {
    const empty = applyRemoteDraft([], draft({ name: '' }), null)
    expect(errorField(empty, 'name')).toBe(label('harnesses.remote.nameError'))

    const blank = applyRemoteDraft([], draft({ name: '   ' }), null)
    expect(errorField(blank, 'name')).toBe(label('harnesses.remote.nameError'))

    const tooLong = applyRemoteDraft([], draft({ name: 'A'.repeat(81) }), null)
    expect(errorField(tooLong, 'name')).toBe(label('harnesses.remote.nameError'))

    const longest = applyRemoteDraft([], draft({ name: 'A'.repeat(80) }), null)
    expect(longest.ok).toBe(true)
  })

  it('reports id errors for anything other than a 1 to 32 character lowercase slug', () => {
    for (const id of ['', '   ', 'Bad ID', 'Bad_ID', '-dash', 'a'.repeat(33)]) {
      const result = applyRemoteDraft([], draft({ id }), null)
      expect(errorField(result, 'id'), id).toBe(label('harnesses.remote.idError'))
    }
    for (const id of ['a'.repeat(32), '0-box', 'build-box-1']) {
      expect(applyRemoteDraft([], draft({ id }), null).ok, id).toBe(true)
    }
  })

  it('reports base URL errors for non-http(s), credentialed, malformed and over-long URLs', () => {
    const longest = `http://${'a'.repeat(2041)}`
    expect(longest).toHaveLength(2048)

    for (const baseUrl of [
      '',
      'not-a-url',
      'ftp://agent.example',
      'http://user:pass@agent.example',
      'http://user@agent.example',
      `${longest}b`
    ]) {
      const result = applyRemoteDraft([], draft({ baseUrl }), null)
      expect(errorField(result, 'baseUrl'), baseUrl).toBe(label('harnesses.remote.urlError'))
    }
    expect(applyRemoteDraft([], draft({ baseUrl: longest }), null).ok).toBe(true)
    expect(applyRemoteDraft([], draft({ baseUrl: 'https://agent.example' }), null).ok).toBe(true)
  })

  it('reports URL errors for malformed A2A drafts without throwing', () => {
    for (const baseUrl of ['', 'not-a-url', 'http://']) {
      const result = applyRemoteDraft(
        [],
        draft({ kind: 'a2a', id: 'eve', name: 'Eve', baseUrl }),
        null
      )
      expect(result.ok).toBe(false)
      expect(errorField(result, 'baseUrl')).toBe(label('harnesses.remote.urlError'))
    }
    const saved = a2aProfile()
    expect(() =>
      draftDiffersFromSaved({ ...remoteDraftFromProfile(saved), baseUrl: '' }, saved)
    ).not.toThrow()
    expect(draftDiffersFromSaved({ ...remoteDraftFromProfile(saved), baseUrl: '' }, saved)).toBe(
      true
    )
  })

  it('reports card path errors for relative, blank, spaced and over-long paths', () => {
    const a2a = (cardPath: string): ReturnType<typeof applyRemoteDraft> =>
      applyRemoteDraft(
        [],
        draft({ kind: 'a2a', id: 'eve', name: 'Eve', baseUrl: 'https://agent.example', cardPath }),
        null
      )

    for (const cardPath of ['', '   ', 'relative/card.json', '/bad path', `/${'a'.repeat(512)}`]) {
      expect(errorField(a2a(cardPath), 'cardPath'), cardPath).toBe(
        label('harnesses.remote.cardPathError')
      )
    }
    for (const cardPath of ['//evil.example/card.json', '/\\evil.example/card.json']) {
      expect(errorField(a2a(cardPath), 'cardPath'), cardPath).toBe(
        label('harnesses.remote.cardPathOriginError')
      )
    }
    expect(a2a(`/${'a'.repeat(511)}`).ok).toBe(true)
    expect(a2a('/.well-known/agent-card.json').ok).toBe(true)
  })

  it('ignores the card path draft for a Remote OpenCode profile', () => {
    const result = applyRemoteDraft([], draft({ cardPath: 'not a path' }), null)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect('cardPath' in result.profile).toBe(false)
  })

  it('rejects duplicate ids within one kind and across kinds', () => {
    const opencode = opencodeProfile({ id: 'shared', name: 'Shared box' })
    const sameKind = applyRemoteDraft(
      [opencode],
      draft({ id: '  shared  ', name: 'Another box' }),
      null
    )
    expect(sameKind.ok).toBe(false)
    expect(errorField(sameKind, 'id')).toBe(label('harnesses.remote.idDuplicate'))

    const acrossKinds = applyRemoteDraft(
      [opencode],
      draft({ kind: 'a2a', id: 'shared', name: 'Shared agent', baseUrl: 'https://agent.example' }),
      null
    )
    expect(acrossKinds.ok).toBe(false)
    expect(errorField(acrossKinds, 'id')).toBe(label('harnesses.remote.idDuplicate'))
  })

  it('reports a duplicate id on the edited staged profile when it collides with a later entry', () => {
    const first = opencodeProfile({ id: 'a', name: 'Profile A' })
    const second = opencodeProfile({ id: 'b', name: 'Profile B' })
    const result = applyRemoteDraft([first, second], draft({ id: 'b', name: 'Profile A' }), 'a')

    expect(result.ok).toBe(false)
    expect(errorField(result, 'id')).toBe(label('harnesses.remote.idDuplicate'))
  })

  it('rejects a 21st profile with the limit message while still allowing an edit at 20', () => {
    const existing = Array.from({ length: MAX_REMOTE_PROFILES }, (_, index) =>
      opencodeProfile({ id: `box-${index}`, name: `Build box ${index}` })
    )
    const beyond = applyRemoteDraft(existing, draft({ id: 'one-more', name: 'One more' }), null)
    expect(beyond.ok).toBe(false)
    expect(errorField(beyond, 'limit')).toBe(label('harnesses.remote.limit'))
    expect(firstErrorField(errorsOf(beyond))).toBeNull()

    const edited = applyRemoteDraft(existing, draft({ id: 'box-0', name: 'Renamed' }), 'box-0')
    expect(edited.ok).toBe(true)
    if (!edited.ok) return
    expect(edited.profiles).toHaveLength(MAX_REMOTE_PROFILES)
  })

  it('names the first invalid draft field in editor order', () => {
    const errors = (patch: Partial<RemoteProfileDraft>): RemoteDraftErrors => {
      const result = applyRemoteDraft(
        [],
        draft({
          kind: 'a2a',
          id: 'eve',
          name: 'Eve',
          baseUrl: 'https://agent.example',
          ...patch
        }),
        null
      )
      return errorsOf(result)
    }

    expect(
      firstErrorField(errors({ name: '', id: 'Bad ID', baseUrl: 'ftp://x', cardPath: 'relative' }))
    ).toBe('name')
    expect(
      firstErrorField(errors({ id: 'Bad ID', baseUrl: 'ftp://x', cardPath: 'relative' }))
    ).toBe('id')
    expect(firstErrorField(errors({ baseUrl: 'ftp://x', cardPath: 'relative' }))).toBe('baseUrl')
    expect(firstErrorField(errors({ cardPath: 'relative' }))).toBe('cardPath')
    expect(firstErrorField({})).toBeNull()
    expect(firstErrorField({ limit: label('harnesses.remote.limit') })).toBeNull()
  })
})

describe('sameRemoteProfiles', () => {
  it('compares staged and saved profiles structurally', () => {
    const box = opencodeProfile()
    const eve = a2aProfile()

    expect(sameRemoteProfiles([box, eve], [opencodeProfile(), a2aProfile()])).toBe(true)
    expect(sameRemoteProfiles([box], [box, eve])).toBe(false)
    expect(sameRemoteProfiles([box, eve], [eve, box])).toBe(false)
    expect(sameRemoteProfiles([box], [opencodeProfile({ id: 'other' })])).toBe(false)
    expect(sameRemoteProfiles([box], [opencodeProfile({ name: 'Other' })])).toBe(false)
    expect(sameRemoteProfiles([box], [opencodeProfile({ baseUrl: 'http://127.0.0.1:4097' })])).toBe(
      false
    )
    expect(sameRemoteProfiles([box], [opencodeProfile({ auth: 'basic' })])).toBe(false)
    expect(sameRemoteProfiles([box], [a2aProfile({ id: 'box', baseUrl: box.baseUrl })])).toBe(false)
    expect(sameRemoteProfiles([eve], [a2aProfile({ cardPath: '/card.json' })])).toBe(false)
    expect(sameRemoteProfiles([eve], [a2aProfile({ auth: 'bearer' })])).toBe(false)
  })
})

describe('draftDiffersFromSaved', () => {
  it('compares the schema-normalized draft against the saved profile', () => {
    const saved = opencodeProfile()
    expect(draftDiffersFromSaved(remoteDraftFromProfile(saved), saved)).toBe(false)
    expect(
      draftDiffersFromSaved(
        { ...remoteDraftFromProfile(saved), baseUrl: 'http://127.0.0.1:4096/' },
        saved
      )
    ).toBe(false)
    expect(
      draftDiffersFromSaved({ ...remoteDraftFromProfile(saved), name: ' Build box ' }, saved)
    ).toBe(false)
    expect(
      draftDiffersFromSaved({ ...remoteDraftFromProfile(saved), name: 'Renamed' }, saved)
    ).toBe(true)
    expect(draftDiffersFromSaved({ ...remoteDraftFromProfile(saved), auth: 'basic' }, saved)).toBe(
      true
    )
    expect(draftDiffersFromSaved({ ...remoteDraftFromProfile(saved), kind: 'a2a' }, saved)).toBe(
      true
    )
    expect(draftDiffersFromSaved({ ...remoteDraftFromProfile(saved), name: '' }, saved)).toBe(true)
    expect(draftDiffersFromSaved(blankRemoteDraft(), undefined)).toBe(true)
  })

  it('treats a changed A2A card path as a change', () => {
    const saved = a2aProfile({ cardPath: '/a2a/card.json' })
    expect(draftDiffersFromSaved(remoteDraftFromProfile(saved), saved)).toBe(false)
    expect(
      draftDiffersFromSaved(
        { ...remoteDraftFromProfile(saved), cardPath: DEFAULT_REMOTE_CARD_PATH },
        saved
      )
    ).toBe(true)
  })
})

describe('credentialStatusText', () => {
  const STATUS_CASES: Array<[string, RemoteProfileCredentialState | undefined, string]> = [
    ['missing', undefined, label('harnesses.remote.credentialUnknown')],
    [
      'not configured',
      { configured: false, persisted: false },
      label('harnesses.remote.credentialMissing')
    ],
    [
      'unconfigured but flagged persisted',
      { configured: false, persisted: true },
      label('harnesses.remote.credentialMissing')
    ],
    [
      'persisted',
      { configured: true, persisted: true },
      label('harnesses.remote.credentialPersisted')
    ],
    [
      'session only',
      { configured: true, persisted: false },
      label('harnesses.remote.credentialSession')
    ]
  ]

  it.each(STATUS_CASES)('maps the %s credential status', (_name, state, expected) => {
    expect(credentialStatusText(state)).toBe(expected)
  })
})

describe('droppedCredentialIds', () => {
  const box = opencodeProfile()
  const eve = a2aProfile()

  it('reports removed profiles whose credential is configured', () => {
    expect(droppedCredentialIds([box, eve], [eve], { box: CONFIGURED, eve: CONFIGURED })).toEqual([
      'box'
    ])
    expect(droppedCredentialIds([box, eve], [], { box: CONFIGURED, eve: CONFIGURED })).toEqual([
      'box',
      'eve'
    ])
  })

  it('treats an unknown credential status as a stored credential', () => {
    expect(droppedCredentialIds([box], [], {})).toEqual(['box'])
    expect(
      droppedCredentialIds([box], [opencodeProfile({ baseUrl: 'http://127.0.0.1:4097' })], {})
    ).toEqual(['box'])
  })

  it('skips profiles with no configured credential', () => {
    expect(droppedCredentialIds([box], [], { box: NOT_CONFIGURED })).toEqual([])
    expect(
      droppedCredentialIds([box], [opencodeProfile({ baseUrl: 'http://127.0.0.1:4097' })], {
        box: NOT_CONFIGURED
      })
    ).toEqual([])
  })

  it('reports endpoint and kind changes and ignores auth or name changes', () => {
    expect(
      droppedCredentialIds([box], [opencodeProfile({ baseUrl: 'http://127.0.0.1:4097' })], {
        box: CONFIGURED
      })
    ).toEqual(['box'])
    expect(droppedCredentialIds([box], [opencodeProfile()], { box: CONFIGURED })).toEqual([])
    expect(
      droppedCredentialIds([box], [a2aProfile({ id: 'box', baseUrl: box.baseUrl })], {
        box: CONFIGURED
      })
    ).toEqual(['box'])
    expect(
      droppedCredentialIds([box], [opencodeProfile({ auth: 'basic' })], { box: CONFIGURED })
    ).toEqual([])
    expect(
      droppedCredentialIds([box], [opencodeProfile({ name: 'Renamed' })], { box: CONFIGURED })
    ).toEqual([])
    expect(
      droppedCredentialIds([eve], [a2aProfile({ cardPath: '/other/card.json' })], {
        eve: CONFIGURED
      })
    ).toEqual(['eve'])
    expect(droppedCredentialIds([eve], [a2aProfile()], { eve: CONFIGURED })).toEqual([])
    expect(
      droppedCredentialIds([eve], [a2aProfile({ auth: 'bearer' })], { eve: CONFIGURED })
    ).toEqual([])
  })
})

describe('remote participant labels', () => {
  it('defines every harnesses.remote.* label the settings UI references', () => {
    const directory = new URL('.', import.meta.url)
    const sources = [
      'remote-profiles-model.ts',
      'remote-profiles-settings.tsx',
      'remote-profile-editor.tsx',
      'remote-profile-credential.tsx',
      'use-remote-profiles.ts',
      'use-remote-editor.ts'
    ]
    const referenced = new Set<string>()
    for (const source of sources) {
      const text = readFileSync(fileURLToPath(new URL(source, directory)), 'utf8')
      for (const match of text.matchAll(/harnesses\.remote\.[A-Za-z0-9]+/g))
        referenced.add(match[0])
    }

    expect(referenced.size).toBeGreaterThanOrEqual(50)
    expect(referenced.has('harnesses.remote.title')).toBe(true)
    const labels = appConfig.labels as Record<string, string>
    expect([...referenced].filter((key) => labels[key] === undefined)).toEqual([])
    expect([...referenced].filter((key) => labels[key]?.trim() === '')).toEqual([])
  })
})
