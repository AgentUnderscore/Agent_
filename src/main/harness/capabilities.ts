import type { RuntimeCapabilities } from '../../shared/harness/runtime'

/**
 * When to use: harness adapters share the full capability shape and only
 * override the flags they actually support; absent flags stay conservative.
 */
export function capabilitiesWith(overrides: Partial<RuntimeCapabilities>): RuntimeCapabilities {
  return {
    steer: false,
    queue: false,
    approvals: false,
    questions: false,
    resume: false,
    modelSelection: false,
    reasoningEffort: false,
    fastMode: false,
    modes: [],
    configOptions: {},
    compact: false,
    fork: false,
    diff: false,
    streaming: 'coarse',
    sandbox: 'host',
    ...overrides
  }
}

/** Build a fresh, independently mutable capability snapshot for one adapter. */
export function capabilitySnapshot(overrides: Partial<RuntimeCapabilities>): RuntimeCapabilities {
  return structuredClone(capabilitiesWith(overrides))
}
