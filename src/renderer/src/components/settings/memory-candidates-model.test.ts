import { describe, expect, it } from 'vitest'
import { label, type LabelKey } from '../../../../shared/labels'
import type {
  MemoryKind,
  MemoryPrincipalKind,
  MemoryRecord,
  MemoryScope,
  MemorySource
} from '../../../../shared/memory'
import {
  candidateConfidence,
  candidateContext,
  candidateFeedback,
  candidateLimitReached,
  candidateRow,
  candidateSource,
  candidateUpdated
} from './memory-candidates-model'

const UPDATED_AT = 1_735_689_600_000

function record(patch: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    seq: 1,
    id: 'mem-1',
    scope: 'session',
    scopeId: 'session-1',
    kind: 'fact',
    text: 'Remember the deploy order.',
    author: { kind: 'user', id: 'user-1' },
    status: 'proposed',
    contentHash: 'hash',
    createdAt: UPDATED_AT,
    updatedAt: UPDATED_AT,
    ...patch
  }
}

describe('candidate context', () => {
  it('normalizes whitespace and includes the candidate id', () => {
    const context = candidateContext({ id: 'mem-1', text: '  Deploy \n  order\tfirst  ' })
    expect(context).toBe('Deploy order first (mem-1)')
  })

  it('shortens long excerpts with an ellipsis so identical excerpts stay distinct', () => {
    const text = `${'word '.repeat(40)}tail`
    const first = candidateContext({ id: 'mem-1', text })
    const second = candidateContext({ id: 'mem-2', text })
    expect(first).toContain('mem-1')
    expect(first.endsWith('…'))
    expect(first.length).toBeLessThan(90)
    expect(first).not.toBe(second)
  })

  it('falls back to the id alone for empty text', () => {
    expect(candidateContext({ id: 'mem-1', text: '   \n ' })).toBe('mem-1')
  })
})

describe('candidate formatting', () => {
  it('formats finite confidence inside 0..1 as a locale-aware percentage', () => {
    expect(candidateConfidence(0)).toBe((0).toLocaleString([], { style: 'percent' }))
    expect(candidateConfidence(0.5)).toBe((0.5).toLocaleString([], { style: 'percent' }))
    expect(candidateConfidence(1)).toBe((1).toLocaleString([], { style: 'percent' }))
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -0.1, 1.1, '0.5', null, undefined])(
    'shows unavailable for malformed confidence %s',
    (value) => {
      expect(candidateConfidence(value)).toBe(label('settings.memory.candidateUnavailable'))
    }
  )

  it('formats a valid updated timestamp locale-aware with an ISO value', () => {
    const updated = candidateUpdated(UPDATED_AT)
    expect(updated.text).toBe(
      new Date(UPDATED_AT).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    )
    expect(updated.dateTime).toBe(new Date(UPDATED_AT).toISOString())
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 'yesterday', null])(
    'shows unavailable for malformed updated time %s',
    (value) => {
      expect(candidateUpdated(value)).toEqual({
        text: label('settings.memory.candidateUnavailable'),
        dateTime: null
      })
    }
  )
})

describe('candidate feedback validation', () => {
  it('omits feedback when the metadata or feedback key is absent', () => {
    expect(candidateFeedback(undefined)).toBeUndefined()
    expect(candidateFeedback({ topic: 'deploy' })).toBeUndefined()
    expect(candidateFeedback({ feedback: undefined })).toBeUndefined()
    expect(candidateFeedback('not-an-object')).toBeUndefined()
  })

  it('renders valid non-negative integer feedback counts', () => {
    expect(candidateFeedback({ feedback: { helpful: 3, unhelpful: 0 } })).toEqual({
      helpful: '3',
      unhelpful: '0'
    })
  })

  it('shows unavailable per malformed count while keeping a valid sibling count', () => {
    const unavailable = label('settings.memory.candidateUnavailable')
    expect(candidateFeedback({ feedback: { unhelpful: 2 } })).toEqual({
      helpful: unavailable,
      unhelpful: '2'
    })
  })

  it.each([
    { feedback: null },
    { feedback: 'lots' },
    { feedback: { helpful: '3', unhelpful: -1 } },
    { feedback: { helpful: 1.5, unhelpful: Number.NaN } }
  ])('shows unavailable for malformed feedback %j', (metadata) => {
    const unavailable = label('settings.memory.candidateUnavailable')
    expect(candidateFeedback(metadata)).toEqual({ helpful: unavailable, unhelpful: unavailable })
  })
})

describe('candidate source and row model', () => {
  it('omits an absent source and includes each present source field', () => {
    expect(candidateSource(undefined)).toBeUndefined()
    expect(
      candidateSource({
        kind: 'file',
        id: 'source-1',
        path: '/tmp/notes.md',
        url: 'https://example.test/notes'
      })
    ).toEqual({
      kind: label('settings.memory.candidateSourceFile'),
      id: 'source-1',
      path: '/tmp/notes.md',
      url: 'https://example.test/notes'
    })
    expect(candidateSource({ kind: 'web' })).toEqual({
      kind: label('settings.memory.candidateSourceWeb')
    })
  })

  it('renders malformed source values safely instead of throwing', () => {
    expect(candidateSource('bad')).toEqual({
      kind: label('settings.memory.candidateUnavailable')
    })
    expect(candidateSource({ kind: 'unknown', id: 42 })).toEqual({
      kind: label('settings.memory.candidateUnavailable')
    })
  })

  it('maps every kind, scope, author and source label', () => {
    const kinds: Array<[MemoryKind, LabelKey]> = [
      ['fact', 'settings.memory.candidateKindFact'],
      ['decision', 'settings.memory.candidateKindDecision'],
      ['preference', 'settings.memory.candidateKindPreference'],
      ['summary', 'settings.memory.candidateKindSummary'],
      ['procedure', 'settings.memory.candidateKindProcedure'],
      ['lesson', 'settings.memory.candidateKindLesson'],
      ['artifact', 'settings.memory.candidateKindArtifact'],
      ['note', 'settings.memory.candidateKindNote']
    ]
    for (const [kind, key] of kinds) {
      expect(candidateRow(record({ kind })).kind).toBe(label(key))
    }
    const scopes: Array<[MemoryScope, LabelKey]> = [
      ['session', 'settings.memory.candidateScopeSession'],
      ['room', 'settings.memory.candidateScopeRoom'],
      ['agent', 'settings.memory.candidateScopeAgent'],
      ['project', 'settings.memory.candidateScopeProject'],
      ['global', 'settings.memory.candidateScopeGlobal']
    ]
    for (const [scope, key] of scopes) {
      expect(candidateRow(record({ scope })).scope).toBe(label(key))
    }
    const authors: Array<[MemoryPrincipalKind, LabelKey]> = [
      ['user', 'settings.memory.candidateAuthorUser'],
      ['agent', 'settings.memory.candidateAuthorAgent'],
      ['system', 'settings.memory.candidateAuthorSystem']
    ]
    for (const [author, key] of authors) {
      expect(candidateRow(record({ author: { kind: author } })).author).toBe(label(key))
    }
    const sources: Array<[MemorySource['kind'], LabelKey]> = [
      ['session', 'settings.memory.candidateSourceSession'],
      ['room', 'settings.memory.candidateSourceRoom'],
      ['task', 'settings.memory.candidateSourceTask'],
      ['file', 'settings.memory.candidateSourceFile'],
      ['web', 'settings.memory.candidateSourceWeb'],
      ['user', 'settings.memory.candidateSourceUser']
    ]
    for (const [kind, key] of sources) {
      expect(candidateRow(record({ source: { kind } })).source?.kind).toBe(label(key))
    }
  })

  it('builds a complete row and omits absent optional fields', () => {
    const row = candidateRow(
      record({
        confidence: 0.25,
        source: { kind: 'web', url: 'https://example.test' },
        metadata: { feedback: { helpful: 2, unhelpful: 1 } }
      })
    )
    expect(row).toMatchObject({
      id: 'mem-1',
      text: 'Remember the deploy order.',
      kind: label('settings.memory.candidateKindFact'),
      scope: label('settings.memory.candidateScopeSession'),
      scopeId: 'session-1',
      author: label('settings.memory.candidateAuthorUser'),
      authorId: 'user-1',
      confidence: (0.25).toLocaleString([], { style: 'percent' }),
      source: {
        kind: label('settings.memory.candidateSourceWeb'),
        url: 'https://example.test'
      },
      feedback: { helpful: '2', unhelpful: '1' }
    })
    expect(row.updated.text).toBe(
      new Date(UPDATED_AT).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    )
    const minimal = candidateRow(record({ author: { kind: 'system' } }))
    expect(minimal).not.toHaveProperty('authorId')
    expect(minimal).not.toHaveProperty('confidence')
    expect(minimal).not.toHaveProperty('source')
    expect(minimal).not.toHaveProperty('feedback')
  })

  it('flags exactly the max candidate limit', () => {
    expect(candidateLimitReached([])).toBe(false)
    expect(candidateLimitReached(Array.from({ length: 199 }, () => record()))).toBe(false)
    expect(candidateLimitReached(Array.from({ length: 200 }, () => record()))).toBe(true)
  })
})
