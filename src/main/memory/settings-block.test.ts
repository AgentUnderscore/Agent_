import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { defaultMemorySettings } from '../../shared/memory-settings'
import { SettingsService } from '../settings'

const dirs: string[] = []

function tempSettingsFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'memory-settings-'))
  dirs.push(dir)
  return join(dir, 'settings.json')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('settings memory block', () => {
  it('returns memory defaults on a fresh settings file', async () => {
    const service = new SettingsService(tempSettingsFile())
    const settings = await service.read()
    expect(settings.memory).toEqual(defaultMemorySettings())
    expect(settings.memory).toMatchObject({
      endpoint: 'https://opencode.ai/inference/go/openai/v1/embeddings',
      model: 'qwen3-embedding-8b',
      dimensions: 1024,
      batchSize: 64,
      embeddingsEnabled: true
    })
  })

  it('persists memory preferences without any secret field', async () => {
    const file = tempSettingsFile()
    const service = new SettingsService(file)
    const memory = {
      endpoint: 'https://example.test/v1/embeddings',
      model: 'custom-model',
      dimensions: 768,
      batchSize: 16,
      embeddingsEnabled: false
    }
    await service.setPreference({ memory })
    const reopened = new SettingsService(file)
    expect((await reopened.read()).memory).toEqual(memory)
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    expect(raw.memory).toEqual(memory)
    expect(JSON.stringify(raw.memory)).not.toMatch(/apiKey|secret|token/i)
  })

  it('falls back to memory defaults for a bad memory block without dropping other prefs', async () => {
    const file = tempSettingsFile()
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        modules: { toolbox: true },
        showOpenCodeAgents: false,
        memory: { endpoint: 42, dimensions: 'huge', batchSize: -1 }
      }),
      'utf8'
    )
    const service = new SettingsService(file)
    const settings = await service.read()
    expect(settings.showOpenCodeAgents).toBe(false)
    expect(settings.modules).toEqual({ toolbox: true })
    expect(settings.memory).toEqual(defaultMemorySettings())
  })
})
