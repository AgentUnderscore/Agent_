import type {
  AgentCapabilities,
  LoadSessionResponse,
  NewSessionResponse,
  ResumeSessionResponse,
  SessionConfigOption,
  SessionConfigSelect,
  SessionConfigSelectGroup,
  SessionConfigSelectOption,
  SessionModeState
} from '@agentclientprotocol/sdk'
import type { RuntimeCapabilities, RuntimeModel } from '../../shared/harness/runtime'
import { asRecord, asString, num } from './records'
import { usageFields } from './usage-fields'

/** One selectable option value extracted from an ACP config option. */
export interface AcpConfigValue {
  value: string
  name: string
  description?: string
}

/** Legacy model entry some ACP agents include beside standard configOptions. */
export interface AcpLegacyModel {
  id: string
  name: string
  description?: string
  isDefault?: boolean
}

/** Normalized session modes and configuration options tracked per session. */
export interface AcpSessionConfig {
  sessionId: string
  modes: SessionModeState | null
  configOptions: SessionConfigOption[]
  legacyModels: AcpLegacyModel[]
}

/** Session lifecycle response shape shared by new, load and resume. */
export type AcpSessionOpenResponse =
  NewSessionResponse | LoadSessionResponse | ResumeSessionResponse | null | undefined

function isSelectOption(option: SessionConfigOption): option is SessionConfigSelect & {
  type: 'select'
} & SessionConfigOption {
  return option.type === 'select'
}

function flattenSelectOptions(option: SessionConfigSelect): AcpConfigValue[] {
  const rows: AcpConfigValue[] = []
  for (const entry of option.options) {
    if (Array.isArray((entry as SessionConfigSelectGroup).options)) {
      for (const grouped of (entry as SessionConfigSelectGroup).options) rows.push(toValue(grouped))
    } else {
      rows.push(toValue(entry as SessionConfigSelectOption))
    }
  }
  return rows
}

function toValue(option: SessionConfigSelectOption): AcpConfigValue {
  const description = asString(option.description)
  return {
    value: option.value,
    name: asString(option.name) ?? option.value,
    ...(description ? { description } : {})
  }
}

function parseLegacyModels(response: unknown): AcpLegacyModel[] {
  const record = asRecord(response)
  if (!record) return []
  const models = asRecord(record.models)
  const raw = Array.isArray(models?.availableModels)
    ? models.availableModels
    : Array.isArray(record.models)
      ? record.models
      : []
  const current =
    asString(models?.currentModelId) ?? asString(asRecord(record.models)?.currentModelId)
  const result: AcpLegacyModel[] = []
  for (const item of raw) {
    const model = asRecord(item)
    if (!model) continue
    const id = asString(model.modelId) ?? asString(model.id) ?? asString(model.value)
    if (!id) continue
    const description = asString(model.description)
    result.push({
      id,
      name: asString(model.name) ?? asString(model.displayName) ?? id,
      ...(description ? { description } : {}),
      ...(id === current ? { isDefault: true } : {})
    })
  }
  return result
}

/** Convert a session/new, load or resume response into tracked config state. */
export function sessionConfigFrom(
  sessionId: string,
  response: AcpSessionOpenResponse
): AcpSessionConfig {
  const record = asRecord(response) ?? {}
  const options = Array.isArray(record.configOptions)
    ? (record.configOptions as SessionConfigOption[])
    : []
  const modesRecord = asRecord(record.modes)
  const modes =
    modesRecord && Array.isArray(modesRecord.availableModes)
      ? (modesRecord as unknown as SessionModeState)
      : null
  return {
    sessionId,
    modes,
    configOptions: options,
    legacyModels: parseLegacyModels(response)
  }
}

/** Update tracked config options from a set_config_option or update payload. */
export function updateSessionConfig(
  state: AcpSessionConfig,
  configOptions: SessionConfigOption[] | null | undefined
): void {
  if (!Array.isArray(configOptions)) return
  state.configOptions = configOptions
  const modeOption = findModeOption(state)
  if (state.modes && modeOption && isSelectOption(modeOption)) {
    state.modes = { ...state.modes, currentModeId: modeOption.currentValue }
  }
}

/** Update the tracked current mode after a set_mode call or update. */
export function updateSessionMode(state: AcpSessionConfig, modeId: string): void {
  if (state.modes) state.modes = { ...state.modes, currentModeId: modeId }
  const option = findModeOption(state)
  if (option && isSelectOption(option)) {
    const next = state.configOptions.map((item) =>
      item.id === option.id ? { ...item, currentValue: modeId } : item
    )
    state.configOptions = next as SessionConfigOption[]
  }
}

function categoryOf(option: SessionConfigOption): string | undefined {
  return asString(option.category) ?? undefined
}

/** Find the standard model select option when the agent advertises one. */
export function findModelOption(state: AcpSessionConfig): SessionConfigOption | null {
  return (
    state.configOptions.find(
      (option) => isSelectOption(option) && categoryOf(option) === 'model'
    ) ??
    state.configOptions.find((option) => isSelectOption(option) && option.id === 'model') ??
    null
  )
}

/** Find the standard reasoning/thinking select option when advertised. */
export function findReasoningOption(state: AcpSessionConfig): SessionConfigOption | null {
  return (
    state.configOptions.find(
      (option) => isSelectOption(option) && categoryOf(option) === 'thought_level'
    ) ??
    state.configOptions.find(
      (option) =>
        isSelectOption(option) &&
        (option.id === 'thought_level' || option.id === 'reasoning_effort')
    ) ??
    null
  )
}

/** Find a mode select option when modes are not carried in SessionModeState. */
export function findModeOption(state: AcpSessionConfig): SessionConfigOption | null {
  return (
    state.configOptions.find((option) => isSelectOption(option) && categoryOf(option) === 'mode') ??
    state.configOptions.find((option) => isSelectOption(option) && option.id === 'mode') ??
    null
  )
}

/** Distinct mode ids advertised by session modes or a mode config option. */
export function advertisedModes(state: AcpSessionConfig): string[] {
  if (state.modes && state.modes.availableModes.length > 0) {
    return state.modes.availableModes.map((mode) => mode.id)
  }
  const option = findModeOption(state)
  return option && isSelectOption(option)
    ? flattenSelectOptions(option).map((item) => item.value)
    : []
}

/** Selectable model values advertised by config options or legacy models. */
export function advertisedModels(state: AcpSessionConfig): AcpConfigValue[] {
  const option = findModelOption(state)
  if (option && isSelectOption(option)) return flattenSelectOptions(option)
  return state.legacyModels.map((model) => ({
    value: model.id,
    name: model.name,
    ...(model.description ? { description: model.description } : {})
  }))
}

/** Reasoning levels advertised by the standard thought-level option. */
export function advertisedReasoning(state: AcpSessionConfig): AcpConfigValue[] {
  const option = findReasoningOption(state)
  return option && isSelectOption(option) ? flattenSelectOptions(option) : []
}

/** Selectable mode values with labels, for UI catalogs. */
export function advertisedModeLabels(state: AcpSessionConfig): AcpConfigValue[] {
  if (state.modes && state.modes.availableModes.length > 0) {
    return state.modes.availableModes.map((mode) => ({
      value: mode.id,
      name: mode.name || mode.id
    }))
  }
  const option = findModeOption(state)
  return option && isSelectOption(option) ? flattenSelectOptions(option) : []
}

function resumeCapability(capabilities: AgentCapabilities | null | undefined): boolean {
  return Boolean(capabilities?.loadSession || capabilities?.sessionCapabilities?.resume)
}

/**
 * When to use: mapping negotiated ACP agent capabilities and the session's
 * advertised modes/config options into the orchestrator's capability contract.
 * ACP never supports portable steering, fork or questions; model/reasoning/mode
 * support is gated on what the agent actually advertised.
 */
export function capabilitiesFromSession(input: {
  agentCapabilities?: AgentCapabilities | null
  config: AcpSessionConfig
}): RuntimeCapabilities {
  const modes = advertisedModes(input.config)
  const models = advertisedModels(input.config)
  const reasoning = advertisedReasoning(input.config)
  return {
    steer: false,
    queue: true,
    approvals: true,
    questions: false,
    resume: resumeCapability(input.agentCapabilities),
    modelSelection: models.length > 0,
    reasoningEffort: reasoning.length > 0,
    fastMode: false,
    modes,
    configOptions: {
      resume: resumeCapability(input.agentCapabilities),
      modes: modes.length > 0,
      model: models.length > 0,
      reasoningEffort: reasoning.length > 0,
      approvals: true,
      queue: true
    },
    compact: false,
    fork: false,
    diff: false,
    streaming: 'token',
    sandbox: 'host'
  }
}

/** Conservative capabilities used when an agent cannot be probed yet. */
export function fallbackAcpCapabilities(): RuntimeCapabilities {
  return {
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
  }
}

/**
 * When to use: building the room creation model picker for an ACP profile.
 * Maps advertised model values and folds the thought-level choices into each
 * model's reasoning efforts, since ACP advertises them as separate options.
 */
export function runtimeModelsFrom(config: AcpSessionConfig): RuntimeModel[] {
  const models = advertisedModels(config)
  const reasoning = advertisedReasoning(config)
  const modelOption = findModelOption(config)
  const currentModel =
    modelOption && isSelectOption(modelOption)
      ? modelOption.currentValue
      : config.legacyModels.find((model) => model.isDefault)?.id
  const reasoningOption = findReasoningOption(config)
  const currentReasoning =
    reasoningOption && isSelectOption(reasoningOption) ? reasoningOption.currentValue : undefined
  return models.map((model) => ({
    id: model.value,
    name: model.name,
    ...(model.description ? { description: model.description } : {}),
    ...(model.value === currentModel ? { isDefault: true } : {}),
    ...(reasoning.length > 0
      ? {
          reasoningEfforts: reasoning.map((item) => item.value),
          ...(currentReasoning ? { defaultReasoningEffort: currentReasoning } : {})
        }
      : {})
  }))
}

/** Find the config option and current value for a requested tuning setting. */
export function configSelectionFor(
  state: AcpSessionConfig,
  kind: 'model' | 'reasoningEffort',
  desired: string | undefined
): { configId: string; value: string } | null {
  if (!desired) return null
  const option = kind === 'model' ? findModelOption(state) : findReasoningOption(state)
  if (!option || !isSelectOption(option)) return null
  if (option.currentValue === desired) return null
  const allowed = flattenSelectOptions(option).some((item) => item.value === desired)
  return allowed ? { configId: option.id, value: desired } : null
}

/** True when the agent advertised the requested mode id. */
export function modeAvailable(state: AcpSessionConfig, mode: string | undefined): boolean {
  return Boolean(mode && advertisedModes(state).includes(mode))
}

/**
 * When to use: an ACP prompt response carries optional usage. Reads both the
 * standard `_meta.usage` location and the top-level `usage` extension shape
 * returned by Antigravity, then maps it to runtime usage event fields.
 */
export function usageFromPromptResponse(response: unknown): {
  inputTokens?: number
  outputTokens?: number
  cachedTokens?: number
  cost?: number
} | null {
  const record = asRecord(response)
  if (!record) return null
  const meta = asRecord(record._meta)
  const usage = asRecord(record.usage) ?? asRecord(meta?.usage)
  if (!usage) return null
  const inputTokens = num(usage.inputTokens) ?? num(usage.input_tokens)
  const outputTokens = num(usage.outputTokens) ?? num(usage.output_tokens)
  const cachedRead = num(usage.cachedReadTokens) ?? num(usage.cache_read_input_tokens)
  const cachedWrite = num(usage.cachedWriteTokens) ?? num(usage.cache_write_input_tokens)
  const cost = num(usage.cost) ?? num(record.cost)
  const cachedTokens =
    cachedRead !== undefined || cachedWrite !== undefined
      ? (cachedRead ?? 0) + (cachedWrite ?? 0)
      : undefined
  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    cachedTokens === undefined &&
    cost === undefined
  ) {
    return null
  }
  return usageFields({ inputTokens, outputTokens, cachedTokens, cost })
}
