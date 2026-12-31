import { describe, expect, it } from 'vitest'
import { label } from '../../../../shared/labels'
import type { MemorySettings } from '../../../../shared/memory-settings'
import {
  buildMemorySaveInput,
  draftFromMemorySettings,
  formatMemoryUpdatedAt,
  isMemoryDraftDirty,
  memoryDraftErrors,
  normalizeMemoryDraft,
  normalizedMemorySettings,
  shortFingerprint,
  toggleMemoryClearKey,
  updateMemoryDraftField,
  visibleMemoryErrors,
  type MemorySettingsDraft
} from './memory-settings-model'

const BASE: MemorySettings = {
  endpoint: 'https://example.test/v1/embeddings',
  model: 'qwen3-embedding-8b',
  dimensions: 1024,
  batchSize: 64,
  embeddingsEnabled: true
}

function draft(patch: Partial<MemorySettingsDraft> = {}): MemorySettingsDraft {
  return { ...draftFromMemorySettings(BASE), ...patch }
}

describe('memory settings draft initialization', () => {
  it('builds a string draft from loaded settings with an empty key and no clear flag', () => {
    expect(draftFromMemorySettings(BASE)).toEqual({
      endpoint: BASE.endpoint,
      model: BASE.model,
      dimensions: '1024',
      batchSize: '64',
      embeddingsEnabled: true,
      apiKey: '',
      clearApiKey: false
    })
  })

  it('starts fresh after a saved state, dropping any typed key and clear flag', () => {
    const edited = draft({
      apiKey: 'typed-key',
      clearApiKey: true,
      endpoint: 'https://changed.test'
    })
    const adopted = draftFromMemorySettings({ ...BASE, endpoint: 'https://changed.test' })
    expect(adopted.endpoint).toBe('https://changed.test')
    expect(adopted.apiKey).toBe('')
    expect(adopted.clearApiKey).toBe(false)
    expect(edited.apiKey).toBe('typed-key')
  })

  it('disarms clear-key when a key is typed and arms it by emptying the key', () => {
    const armed = toggleMemoryClearKey(draft({ apiKey: 'old-pending' }))
    expect(armed.clearApiKey).toBe(true)
    expect(armed.apiKey).toBe('')
    const disarmed = updateMemoryDraftField(armed, 'apiKey', 'x')
    expect(disarmed.clearApiKey).toBe(false)
    expect(disarmed.apiKey).toBe('x')
    const kept = toggleMemoryClearKey(armed)
    expect(kept.clearApiKey).toBe(false)
  })
})

describe('memory settings normalization and validation', () => {
  it('trims text, parses whole numbers and trims a typed key', () => {
    expect(
      normalizeMemoryDraft(
        draft({
          endpoint: `  ${BASE.endpoint}  `,
          model: '  custom-model  ',
          dimensions: ' 2048 ',
          batchSize: ' 32 ',
          embeddingsEnabled: false,
          apiKey: '  secret-key  '
        })
      )
    ).toEqual({
      settings: {
        endpoint: BASE.endpoint,
        model: 'custom-model',
        dimensions: 2048,
        batchSize: 32,
        embeddingsEnabled: false
      },
      apiKey: 'secret-key',
      clearApiKey: false
    })
    expect(normalizedMemorySettings(draft({ dimensions: '1', batchSize: '256' }))).toEqual({
      ...BASE,
      dimensions: 1,
      batchSize: 256
    })
  })

  it.each([
    ['empty endpoint', { endpoint: '   ' }, 'endpoint', 'settings.memory.endpointInvalid'],
    [
      'endpoint over 2048',
      { endpoint: 'a'.repeat(2049) },
      'endpoint',
      'settings.memory.endpointInvalid'
    ],
    ['empty model', { model: '   ' }, 'model', 'settings.memory.modelInvalid'],
    ['model over 256', { model: 'm'.repeat(257) }, 'model', 'settings.memory.modelInvalid'],
    ['zero dimensions', { dimensions: '0' }, 'dimensions', 'settings.memory.dimensionsInvalid'],
    [
      'dimensions over 8192',
      { dimensions: '8193' },
      'dimensions',
      'settings.memory.dimensionsInvalid'
    ],
    [
      'fractional dimensions',
      { dimensions: '1024.5' },
      'dimensions',
      'settings.memory.dimensionsInvalid'
    ],
    ['text dimensions', { dimensions: 'abc' }, 'dimensions', 'settings.memory.dimensionsInvalid'],
    ['zero batch', { batchSize: '0' }, 'batchSize', 'settings.memory.batchSizeInvalid'],
    ['batch over 256', { batchSize: '257' }, 'batchSize', 'settings.memory.batchSizeInvalid'],
    ['fractional batch', { batchSize: '1.5' }, 'batchSize', 'settings.memory.batchSizeInvalid'],
    ['whitespace key', { apiKey: '   ' }, 'apiKey', 'settings.memory.keyInvalid'],
    ['key over 512', { apiKey: 'k'.repeat(513) }, 'apiKey', 'settings.memory.keyInvalid']
  ] as const)('rejects %s', (_name, patch, field, labelKey) => {
    const errors = memoryDraftErrors(draft(patch))
    expect(errors[field]).toBe(label(labelKey))
    expect(normalizeMemoryDraft(draft(patch))).toBeNull()
  })

  it('accepts the exact field limits', () => {
    const atLimits = draft({
      endpoint: 'e'.repeat(2048),
      model: 'm'.repeat(256),
      dimensions: '8192',
      batchSize: '256',
      apiKey: 'k'.repeat(512)
    })
    expect(memoryDraftErrors(atLimits)).toEqual({})
    expect(normalizeMemoryDraft(atLimits)).not.toBeNull()
  })

  it('shows errors only for touched fields until a save is attempted', () => {
    const invalid = draft({ endpoint: '', model: '', apiKey: '   ' })
    expect(visibleMemoryErrors(invalid, {}, false)).toEqual({})
    expect(visibleMemoryErrors(invalid, { endpoint: true }, false)).toEqual({
      endpoint: label('settings.memory.endpointInvalid')
    })
    expect(visibleMemoryErrors(invalid, {}, true)).toEqual(memoryDraftErrors(invalid))
  })
})

describe('memory settings dirty comparison', () => {
  it('treats normalized equality as clean and key edits as dirty', () => {
    expect(isMemoryDraftDirty(draft(), BASE)).toBe(false)
    expect(isMemoryDraftDirty(draft({ endpoint: ` ${BASE.endpoint} ` }), BASE)).toBe(false)
    expect(isMemoryDraftDirty(draft({ endpoint: 'https://other.test' }), BASE)).toBe(true)
    expect(isMemoryDraftDirty(draft({ model: 'other-model' }), BASE)).toBe(true)
    expect(isMemoryDraftDirty(draft({ dimensions: '2048' }), BASE)).toBe(true)
    expect(isMemoryDraftDirty(draft({ batchSize: '32' }), BASE)).toBe(true)
    expect(isMemoryDraftDirty(draft({ embeddingsEnabled: false }), BASE)).toBe(true)
    expect(isMemoryDraftDirty(draft({ apiKey: 'key' }), BASE)).toBe(true)
    expect(isMemoryDraftDirty(draft({ clearApiKey: true }), BASE)).toBe(true)
    expect(isMemoryDraftDirty(draft({ apiKey: '   ' }), BASE)).toBe(true)
  })

  it('treats invalid settings text as dirty', () => {
    expect(isMemoryDraftDirty(draft({ dimensions: '' }), BASE)).toBe(true)
  })
})

describe('memory settings save payload', () => {
  it('returns null for a clean draft or an invalid draft', () => {
    expect(buildMemorySaveInput(draft(), BASE)).toBeNull()
    expect(buildMemorySaveInput(draft(), BASE, true)).toBeNull()
    expect(buildMemorySaveInput(draft({ endpoint: '' }), BASE)).toBeNull()
  })

  it('sends the complete normalized settings object only for a settings change', () => {
    const input = buildMemorySaveInput(draft({ model: '  new-model  ', dimensions: ' 512 ' }), BASE)
    expect(input).toEqual({
      settings: { ...BASE, model: 'new-model', dimensions: 512 }
    })
    expect(input).not.toHaveProperty('apiKey')
    expect(input).not.toHaveProperty('clearApiKey')
    expect(input).not.toHaveProperty('confirmRebuild')
  })

  it('sends only apiKey for a key rotation and never sends settings', () => {
    const input = buildMemorySaveInput(draft({ apiKey: '  new-key  ' }), BASE)
    expect(input).toEqual({ apiKey: 'new-key' })
    expect(input).not.toHaveProperty('settings')
    expect(input).not.toHaveProperty('clearApiKey')
  })

  it('sends only clearApiKey for a clear and never sends settings', () => {
    const input = buildMemorySaveInput(draft({ clearApiKey: true }), BASE)
    expect(input).toEqual({ clearApiKey: true })
    expect(input).not.toHaveProperty('settings')
    expect(input).not.toHaveProperty('apiKey')
  })

  it('combines changed settings with at most one key operation', () => {
    const replacement = buildMemorySaveInput(
      draft({ endpoint: 'https://other.test', apiKey: 'key' }),
      BASE
    )
    expect(replacement).toEqual({
      settings: { ...BASE, endpoint: 'https://other.test' },
      apiKey: 'key'
    })
    const clearing = buildMemorySaveInput(
      draft({ embeddingsEnabled: false, clearApiKey: true }),
      BASE
    )
    expect(clearing).toEqual({
      settings: { ...BASE, embeddingsEnabled: false },
      clearApiKey: true
    })
    const bothKeyOps = buildMemorySaveInput(draft({ apiKey: 'typed', clearApiKey: true }), BASE)
    expect(bothKeyOps).toEqual({ apiKey: 'typed' })
    expect(bothKeyOps).not.toHaveProperty('clearApiKey')
  })

  it('treats a semantic-recall toggle as a settings change without inventing a rebuild flag', () => {
    const input = buildMemorySaveInput(draft({ embeddingsEnabled: false }), BASE)
    expect(input).toEqual({ settings: { ...BASE, embeddingsEnabled: false } })
    expect(input).not.toHaveProperty('confirmRebuild')
  })

  it('adds confirmRebuild only when explicitly confirming the rebuild', () => {
    expect(
      buildMemorySaveInput(draft({ endpoint: 'https://other.test', apiKey: 'key' }), BASE, true)
    ).toEqual({
      settings: { ...BASE, endpoint: 'https://other.test' },
      apiKey: 'key',
      confirmRebuild: true
    })
  })
})

describe('memory diagnostics formatting', () => {
  it('shortens long fingerprints and keeps short ones intact', () => {
    const full = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789'
    expect(shortFingerprint(full)).toBe('abcdef012345')
    expect(shortFingerprint('abc123')).toBe('abc123')
  })

  it('formats the active-index update time with localized date and time options', () => {
    const timestamp = 1_735_689_600_000
    expect(formatMemoryUpdatedAt(timestamp)).toBe(
      new Date(timestamp).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    )
  })
})
