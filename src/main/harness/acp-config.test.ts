import { describe, expect, it } from 'vitest'
import {
  advertisedModeLabels,
  advertisedModels,
  advertisedModes,
  advertisedReasoning,
  capabilitiesFromSession,
  configSelectionFor,
  fallbackAcpCapabilities,
  findModeOption,
  findModelOption,
  findReasoningOption,
  modeAvailable,
  runtimeModelsFrom,
  sessionConfigFrom,
  updateSessionConfig,
  updateSessionMode,
  usageFromPromptResponse,
  type AcpSessionConfig
} from './acp-config'
import { toolContentText, toolRawInput } from './acp-tool-content'

const MODEL_OPTION = {
  id: 'model',
  name: 'Model',
  category: 'model',
  type: 'select',
  currentValue: 'model-b',
  options: [
    { value: 'model-a', name: 'Model A', description: 'First' },
    { value: 'model-b', name: 'Model B' }
  ]
}

const REASONING_OPTION = {
  id: 'thought_level',
  name: 'Thinking',
  category: 'thought_level',
  type: 'select',
  currentValue: 'high',
  options: [
    { value: 'low', name: 'Low' },
    { value: 'medium', name: 'Medium' },
    { value: 'high', name: 'High' }
  ]
}

const MODE_OPTION = {
  id: 'mode',
  name: 'Mode',
  category: 'mode',
  type: 'select',
  currentValue: 'plan',
  options: [
    { value: 'default', name: 'Default' },
    { value: 'plan', name: 'Plan' }
  ]
}

const MODES = {
  currentModeId: 'plan',
  availableModes: [
    { id: 'plan', name: 'Plan' },
    { id: 'default', name: '' }
  ]
}

function open(response: unknown): AcpSessionConfig {
  return sessionConfigFrom('session-1', response as never)
}

function state(overrides: Partial<AcpSessionConfig> = {}): AcpSessionConfig {
  return { sessionId: 'session-1', modes: null, configOptions: [], legacyModels: [], ...overrides }
}

describe('sessionConfigFrom', () => {
  it('normalizes modes, config options and legacy models from an open response', () => {
    const config = open({
      modes: MODES,
      configOptions: [MODEL_OPTION],
      models: {
        currentModelId: 'm2',
        availableModels: [
          { modelId: 'm1', name: 'M1', description: 'desc' },
          { modelId: 'm2', displayName: 'M2' },
          { id: 'm3', value: 'ignored' },
          { noId: true },
          null
        ]
      }
    })

    expect(config.sessionId).toBe('session-1')
    expect(config.modes).toEqual(MODES)
    expect(config.configOptions).toEqual([MODEL_OPTION])
    expect(config.legacyModels).toEqual([
      { id: 'm1', name: 'M1', description: 'desc' },
      { id: 'm2', name: 'M2', isDefault: true },
      { id: 'm3', name: 'm3' }
    ])
  })

  it('reads the legacy model array shape and tolerates missing or malformed fields', () => {
    const arrayShaped = open({
      models: [
        { id: 'a', name: 'A' },
        { value: 'b', displayName: 'B' },
        'bad',
        {}
      ]
    })
    expect(arrayShaped.legacyModels).toEqual([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' }
    ])

    for (const response of [
      null,
      undefined,
      { modes: { availableModes: 'no' }, configOptions: 'no', models: { availableModels: 'no' } },
      { models: 'nope' }
    ]) {
      const config = open(response)
      expect(config).toMatchObject({ modes: null, configOptions: [], legacyModels: [] })
    }
  })
})

describe('config state updates and option lookup', () => {
  it('updates config options and mirrors the mode option current value into modes', () => {
    const config = state({ modes: MODES })
    updateSessionConfig(config, [MODE_OPTION] as never)
    expect(config.configOptions).toHaveLength(1)
    expect(config.modes?.currentModeId).toBe('plan')

    updateSessionConfig(config, [
      { ...MODE_OPTION, currentValue: 'default' }
    ] as never)
    expect(config.modes?.currentModeId).toBe('default')

    updateSessionConfig(config, null)
    expect(config.configOptions).toHaveLength(1)
  })

  it('updates the current mode in both state shapes', () => {
    const config = state({ modes: MODES, configOptions: [MODE_OPTION] as never })
    updateSessionMode(config, 'default')
    expect(config.modes?.currentModeId).toBe('default')
    expect(config.configOptions[0]).toMatchObject({ currentValue: 'default' })

    const optionOnly = state({ configOptions: [MODE_OPTION] as never })
    updateSessionMode(optionOnly, 'default')
    expect(optionOnly.modes).toBeNull()
    expect(optionOnly.configOptions[0]).toMatchObject({ currentValue: 'default' })
  })

  it('finds select options by category first, then id, ignoring boolean options', () => {
    const byCategory = state({
      configOptions: [
        { id: 'model', type: 'boolean', category: 'model', name: 'Model' },
        { id: 'other', type: 'select', category: 'model', name: 'Model', currentValue: 'a', options: [] },
        MODEL_OPTION
      ] as never
    })
    expect(findModelOption(byCategory)).toMatchObject({ id: 'other' })

    const byId = state({
      configOptions: [{ ...MODEL_OPTION, id: 'model', category: undefined }] as never
    })
    expect(findModelOption(byId)).toMatchObject({ id: 'model' })

    const reasoning = state({
      configOptions: [
        { ...REASONING_OPTION, id: 'reasoning_effort', category: undefined }
      ] as never
    })
    expect(findReasoningOption(reasoning)).toMatchObject({ id: 'reasoning_effort' })

    const mode = state({ configOptions: [MODE_OPTION] as never })
    expect(findModeOption(mode)).toMatchObject({ id: 'mode' })
    expect(findModelOption(state())).toBeNull()
    expect(findReasoningOption(state())).toBeNull()
    expect(findModeOption(state())).toBeNull()
  })
})

describe('advertised catalogs', () => {
  it('flattens grouped select options with name and description fallbacks', () => {
    const grouped = {
      id: 'model',
      name: 'Model',
      type: 'select',
      category: 'model',
      currentValue: 'g2',
      options: [
        {
          group: 'Group',
          name: 'Group',
          options: [{ value: 'g1', name: '', description: 'one' }]
        },
        { value: 'g2', name: 'G2', description: 'two' }
      ]
    }
    const config = state({ configOptions: [grouped] as never })
    expect(advertisedModels(config)).toEqual([
      { value: 'g1', name: 'g1', description: 'one' },
      { value: 'g2', name: 'G2', description: 'two' }
    ])
  })

  it('falls back from config options to legacy models and mode state to a mode option', () => {
    const legacy = state({
      legacyModels: [
        { id: 'legacy-a', name: 'Legacy A', description: 'd' },
        { id: 'legacy-b', name: 'Legacy B', isDefault: true }
      ]
    })
    expect(advertisedModels(legacy)).toEqual([
      { value: 'legacy-a', name: 'Legacy A', description: 'd' },
      { value: 'legacy-b', name: 'Legacy B' }
    ])

    const withModes = state({ modes: MODES as never, configOptions: [MODE_OPTION] as never })
    expect(advertisedModes(withModes)).toEqual(['plan', 'default'])
    expect(advertisedModeLabels(withModes)).toEqual([
      { value: 'plan', name: 'Plan' },
      { value: 'default', name: 'default' }
    ])

    const optionOnly = state({ configOptions: [MODE_OPTION] as never })
    expect(advertisedModes(optionOnly)).toEqual(['default', 'plan'])
    expect(advertisedModeLabels(optionOnly)).toEqual([
      { value: 'default', name: 'Default' },
      { value: 'plan', name: 'Plan' }
    ])

    expect(advertisedReasoning(state({ configOptions: [REASONING_OPTION] as never }))).toEqual([
      { value: 'low', name: 'Low' },
      { value: 'medium', name: 'Medium' },
      { value: 'high', name: 'High' }
    ])
    expect(advertisedModes(state())).toEqual([])
    expect(advertisedModeLabels(state())).toEqual([])
    expect(advertisedReasoning(state())).toEqual([])
  })
})

describe('capabilitiesFromSession and fallbackAcpCapabilities', () => {
  it('gates model, reasoning, mode and resume capabilities on what was advertised', () => {
    const capabilities = capabilitiesFromSession({
      agentCapabilities: { sessionCapabilities: { resume: {} } } as never,
      config: state({
        modes: MODES as never,
        configOptions: [MODEL_OPTION, REASONING_OPTION] as never
      })
    })

    expect(capabilities).toEqual({
      steer: false,
      queue: true,
      approvals: true,
      questions: false,
      resume: true,
      modelSelection: true,
      reasoningEffort: true,
      fastMode: false,
      modes: ['plan', 'default'],
      configOptions: {
        resume: true,
        modes: true,
        model: true,
        reasoningEffort: true,
        approvals: true,
        queue: true
      },
      compact: false,
      fork: false,
      diff: false,
      streaming: 'token',
      sandbox: 'host'
    })
  })

  it('keeps resume through loadSession and disables unadvertised options', () => {
    const load = capabilitiesFromSession({
      agentCapabilities: { loadSession: true } as never,
      config: state()
    })
    expect(load).toMatchObject({
      resume: true,
      modelSelection: false,
      reasoningEffort: false,
      modes: [],
      configOptions: {
        resume: true,
        modes: false,
        model: false,
        reasoningEffort: false,
        approvals: true,
        queue: true
      }
    })

    const none = capabilitiesFromSession({ config: state() })
    expect(none).toMatchObject({
      resume: false,
      steer: false,
      questions: false,
      fastMode: false,
      modelSelection: false,
      reasoningEffort: false,
      configOptions: { resume: false }
    })
  })

  it('returns conservative fallback capabilities before an agent can be probed', () => {
    expect(fallbackAcpCapabilities()).toEqual({
      steer: false,
      queue: true,
      approvals: true,
      questions: false,
      resume: false,
      modelSelection: false,
      reasoningEffort: false,
      fastMode: false,
      modes: [],
      configOptions: {
        modes: false,
        model: false,
        reasoningEffort: false,
        approvals: true,
        queue: true
      },
      compact: false,
      fork: false,
      diff: false,
      streaming: 'token',
      sandbox: 'host'
    })
  })
})

describe('runtimeModelsFrom and configSelectionFor', () => {
  it('folds reasoning options into every advertised model and marks defaults', () => {
    const config = state({ configOptions: [MODEL_OPTION, REASONING_OPTION] as never })
    expect(runtimeModelsFrom(config)).toEqual([
      {
        id: 'model-a',
        name: 'Model A',
        description: 'First',
        reasoningEfforts: ['low', 'medium', 'high'],
        defaultReasoningEffort: 'high'
      },
      {
        id: 'model-b',
        name: 'Model B',
        isDefault: true,
        reasoningEfforts: ['low', 'medium', 'high'],
        defaultReasoningEffort: 'high'
      }
    ])
  })

  it('maps legacy models without reasoning when no config options exist', () => {
    const config = state({
      legacyModels: [
        { id: 'legacy-a', name: 'Legacy A', description: 'd' },
        { id: 'legacy-b', name: 'Legacy B', isDefault: true }
      ]
    })
    expect(runtimeModelsFrom(config)).toEqual([
      { id: 'legacy-a', name: 'Legacy A', description: 'd' },
      { id: 'legacy-b', name: 'Legacy B', isDefault: true }
    ])
    expect(runtimeModelsFrom(state())).toEqual([])
  })

  it('omits default reasoning when the reasoning option has no current value', () => {
    const config = state({
      configOptions: [
        MODEL_OPTION,
        { ...REASONING_OPTION, currentValue: '' }
      ] as never
    })
    const models = runtimeModelsFrom(config)
    expect(models[0]).toMatchObject({ reasoningEfforts: ['low', 'medium', 'high'] })
    expect(models[0]).not.toHaveProperty('defaultReasoningEffort')
  })

  it('returns config selections only for allowed non-current values', () => {
    const config = state({
      configOptions: [MODEL_OPTION, { ...MODEL_OPTION, id: 'other' }, REASONING_OPTION] as never
    })
    expect(configSelectionFor(config, 'model', undefined)).toBeNull()
    expect(configSelectionFor(config, 'model', '')).toBeNull()
    expect(configSelectionFor(config, 'model', 'model-b')).toBeNull()
    expect(configSelectionFor(config, 'model', 'missing')).toBeNull()
    expect(configSelectionFor(config, 'model', 'model-a')).toEqual({
      configId: 'model',
      value: 'model-a'
    })
    expect(configSelectionFor(config, 'reasoningEffort', 'low')).toEqual({
      configId: 'thought_level',
      value: 'low'
    })
    expect(configSelectionFor(config, 'reasoningEffort', 'model-a')).toBeNull()
    expect(configSelectionFor(state(), 'model', 'model-a')).toBeNull()
  })

  it('checks mode availability against session modes or a mode option', () => {
    expect(modeAvailable(state({ modes: MODES as never }), 'plan')).toBe(true)
    expect(modeAvailable(state({ modes: MODES as never }), 'missing')).toBe(false)
    expect(modeAvailable(state({ modes: MODES as never }), undefined)).toBe(false)
    expect(modeAvailable(state({ configOptions: [MODE_OPTION] as never }), 'default')).toBe(true)
    expect(modeAvailable(state(), 'plan')).toBe(false)
  })
})

describe('usageFromPromptResponse', () => {
  it('maps top-level usage and cached token sums with top-level cost', () => {
    expect(
      usageFromPromptResponse({
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          cachedReadTokens: 2,
          cachedWriteTokens: 1
        },
        cost: 0.02
      })
    ).toEqual({ inputTokens: 10, outputTokens: 5, cachedTokens: 3, cost: 0.02 })
  })

  it('reads _meta.usage snake_case fields and usage cost', () => {
    expect(
      usageFromPromptResponse({
        _meta: {
          usage: {
            input_tokens: 7,
            output_tokens: 3,
            cache_read_input_tokens: 4,
            cost: 0.5
          }
        }
      })
    ).toEqual({ inputTokens: 7, outputTokens: 3, cachedTokens: 4, cost: 0.5 })
  })

  it('handles cached write only, zero cached read and top-level precedence over _meta', () => {
    expect(usageFromPromptResponse({ usage: { cachedWriteTokens: 5 } })).toEqual({
      cachedTokens: 5
    })
    expect(usageFromPromptResponse({ usage: { cachedReadTokens: 0 } })).toEqual({
      cachedTokens: 0
    })
    expect(
      usageFromPromptResponse({
        usage: { inputTokens: 1 },
        _meta: { usage: { inputTokens: 2 } }
      })
    ).toEqual({ inputTokens: 1 })
  })

  it('returns null for missing, malformed or all-empty usage', () => {
    for (const response of [
      null,
      'text',
      {},
      { usage: {} },
      { usage: { inputTokens: Number.NaN } },
      { usage: { inputTokens: '10' } },
      { _meta: { usage: null } }
    ]) {
      expect(usageFromPromptResponse(response)).toBeNull()
    }
    expect(usageFromPromptResponse({ usage: { inputTokens: Number.NaN, outputTokens: 2 } })).toEqual(
      { outputTokens: 2 }
    )
  })
})

describe('toolContentText and toolRawInput', () => {
  it('describes content, diff, terminal and session entries', () => {
    expect(
      toolContentText([
        { type: 'content', content: { type: 'text', text: 'hello' } },
        { type: 'diff', path: 'a.ts' },
        { type: 'terminal', terminalId: 'term-1' },
        { type: 'session', sessionId: 'sess-1' },
        { type: 'content', content: { type: 'image', data: 'x' } },
        { type: 'unknown' },
        null
      ])
    ).toBe('hello\ndiff a.ts\nterminal term-1\nsession sess-1')
  })

  it('returns undefined for empty or non-array content and truncates long text', () => {
    expect(toolContentText(null)).toBeUndefined()
    expect(toolContentText('text')).toBeUndefined()
    expect(toolContentText([])).toBeUndefined()
    expect(toolContentText([{ type: 'diff' }, { type: 'terminal' }, { type: 'session' }])).toBeUndefined()
    expect(toolContentText([{ type: 'content', content: { type: 'text', text: '   ' } }])).toBeUndefined()
    const long = toolContentText([
      { type: 'content', content: { type: 'text', text: 'a'.repeat(5000) } }
    ])
    expect(long).toHaveLength(4000)
  })

  it('returns rawInput from a tool call record', () => {
    expect(toolRawInput({ rawInput: { command: 'ls' } })).toEqual({ command: 'ls' })
    expect(toolRawInput({})).toBeUndefined()
  })
})
