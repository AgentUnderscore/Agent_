import { describe, expect, it } from 'vitest'
import { HARNESS_ORCHESTRATOR_ENV, harnessOrchestratorEnabled } from './feature'

describe('harnessOrchestratorEnabled', () => {
  it('is off by default and only enables on the exact opt-in value', () => {
    expect(harnessOrchestratorEnabled({})).toBe(false)
    expect(harnessOrchestratorEnabled({ [HARNESS_ORCHESTRATOR_ENV]: 'true' })).toBe(false)
    expect(harnessOrchestratorEnabled({ [HARNESS_ORCHESTRATOR_ENV]: '1' })).toBe(true)
  })
})
