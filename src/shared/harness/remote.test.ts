import { describe, expect, it } from 'vitest'
import {
  REMOTE_A2A_ADAPTER_PREFIX,
  REMOTE_OPENCODE_ADAPTER_PREFIX,
  isRemoteAdapterId,
  remoteA2aProfileSchema,
  remoteAdapterId,
  remoteOpenCodeProfileSchema,
  remoteProfileIdFromAdapterId,
  remoteProfileSecretKey,
  remoteProfilesSchema,
  setRemoteProfileCredentialInputSchema,
  setRemoteProfilesInputSchema
} from './remote'

describe('remote profile schemas', () => {
  it('normalizes OpenCode and A2A profiles with defaults and trimmed URLs', () => {
    expect(
      remoteOpenCodeProfileSchema.parse({
        kind: 'opencode',
        id: ' build-box ',
        name: ' Build box ',
        baseUrl: ' http://127.0.0.1:4096/ '
      })
    ).toEqual({
      kind: 'opencode',
      id: 'build-box',
      name: 'Build box',
      baseUrl: 'http://127.0.0.1:4096',
      auth: 'none'
    })
    expect(
      remoteA2aProfileSchema.parse({
        kind: 'a2a',
        id: 'eve',
        name: 'Eve',
        baseUrl: 'https://agent.example/',
        auth: 'bearer'
      })
    ).toEqual({
      kind: 'a2a',
      id: 'eve',
      name: 'Eve',
      baseUrl: 'https://agent.example',
      cardPath: '/.well-known/agent-card.json',
      auth: 'bearer'
    })
    expect(
      remoteA2aProfileSchema.parse({
        kind: 'a2a',
        id: 'exposure',
        name: 'Exposure',
        baseUrl: 'http://127.0.0.1:19880',
        cardPath: '/a2a/researcher/.well-known/agent-card.json'
      }).cardPath
    ).toBe('/a2a/researcher/.well-known/agent-card.json')
  })

  it('rejects bad ids, non-http URLs, embedded credentials and bad card paths', () => {
    const base = { kind: 'opencode', name: 'Box', baseUrl: 'http://127.0.0.1:4096' }
    for (const id of ['', 'Bad ID', '-dash', 'a'.repeat(33)]) {
      expect(remoteOpenCodeProfileSchema.safeParse({ ...base, id }).success).toBe(false)
    }
    for (const baseUrl of [
      'not-a-url',
      'ftp://host/path',
      'http://user:pass@host:4096',
      'http://user@host:4096'
    ]) {
      expect(remoteOpenCodeProfileSchema.safeParse({ ...base, id: 'box', baseUrl }).success).toBe(
        false
      )
    }
    expect(
      remoteA2aProfileSchema.safeParse({
        kind: 'a2a',
        id: 'eve',
        name: 'Eve',
        baseUrl: 'https://example.com',
        cardPath: 'relative/path'
      }).success
    ).toBe(false)
    expect(
      remoteA2aProfileSchema.safeParse({
        kind: 'a2a',
        id: 'eve',
        name: 'Eve',
        baseUrl: 'https://example.com',
        cardPath: '/bad path'
      }).success
    ).toBe(false)
    for (const cardPath of ['//evil.example/card.json', '/\\evil.example/card.json']) {
      expect(
        remoteA2aProfileSchema.safeParse({
          kind: 'a2a',
          id: 'eve',
          name: 'Eve',
          baseUrl: 'https://example.com',
          cardPath
        }).success
      ).toBe(false)
    }
    for (const baseUrl of ['', 'not-a-url', 'http://']) {
      expect(() =>
        remoteA2aProfileSchema.safeParse({
          kind: 'a2a',
          id: 'eve',
          name: 'Eve',
          baseUrl
        })
      ).not.toThrow()
      expect(
        remoteA2aProfileSchema.safeParse({
          kind: 'a2a',
          id: 'eve',
          name: 'Eve',
          baseUrl
        }).success
      ).toBe(false)
    }
    expect(
      remoteA2aProfileSchema.safeParse({
        kind: 'a2a',
        id: 'eve',
        name: 'Eve',
        baseUrl: 'https://example.com/api',
        cardPath: '/agent-card.json'
      }).success
    ).toBe(true)
  })

  it('rejects duplicate ids across kinds and more than 20 profiles', () => {
    const duplicate = remoteProfilesSchema.safeParse([
      { kind: 'opencode', id: 'box', name: 'Box', baseUrl: 'http://127.0.0.1:4096' },
      { kind: 'a2a', id: 'box', name: 'Box A2A', baseUrl: 'https://example.com' }
    ])
    expect(duplicate.success).toBe(false)
    const many = Array.from({ length: 21 }, (_, index) => ({
      kind: 'opencode' as const,
      id: `box-${index}`,
      name: `Box ${index}`,
      baseUrl: 'http://127.0.0.1:4096'
    }))
    expect(remoteProfilesSchema.safeParse(many).success).toBe(false)
  })

  it('validates profile replacement and credential inputs', () => {
    expect(setRemoteProfilesInputSchema.parse({ profiles: [] })).toEqual({ profiles: [] })
    expect(setRemoteProfilesInputSchema.safeParse({}).success).toBe(false)
    expect(
      setRemoteProfileCredentialInputSchema.parse({ profileId: 'eve', value: 'secret' })
    ).toEqual({ profileId: 'eve', value: 'secret' })
    expect(setRemoteProfileCredentialInputSchema.parse({ profileId: 'eve', value: null })).toEqual({
      profileId: 'eve',
      value: null
    })
    expect(
      setRemoteProfileCredentialInputSchema.safeParse({ profileId: 'eve', value: '' }).success
    ).toBe(false)
    expect(
      setRemoteProfileCredentialInputSchema.safeParse({ profileId: 'Bad', value: 'x' }).success
    ).toBe(false)
  })
})

describe('remote adapter id and secret key helpers', () => {
  it('round-trips adapter ids for both profile kinds', () => {
    expect(remoteAdapterId({ kind: 'opencode', id: 'box' })).toBe(
      `${REMOTE_OPENCODE_ADAPTER_PREFIX}box`
    )
    expect(remoteAdapterId({ kind: 'a2a', id: 'eve' })).toBe(`${REMOTE_A2A_ADAPTER_PREFIX}eve`)
    expect(isRemoteAdapterId('remote-opencode:box')).toBe(true)
    expect(isRemoteAdapterId('remote-a2a:eve')).toBe(true)
    expect(isRemoteAdapterId('acp:agy')).toBe(false)
    expect(remoteProfileIdFromAdapterId('remote-opencode:box')).toBe('box')
    expect(remoteProfileIdFromAdapterId('remote-a2a:eve')).toBe('eve')
    expect(remoteProfileIdFromAdapterId('remote-a2a:')).toBe('')
    expect(remoteProfileIdFromAdapterId('opencode')).toBeNull()
  })

  it('derives one deterministic secret key per kind without embedding a value', () => {
    expect(remoteProfileSecretKey({ kind: 'opencode', id: 'box' })).toBe(
      'remote.opencode.box.password'
    )
    expect(remoteProfileSecretKey({ kind: 'a2a', id: 'eve' })).toBe('remote.a2a.eve.token')
  })
})
