import { z } from 'zod'

/** Threshold keys the screen policy reads; each can be tuned from settings. */
export const SCREEN_THRESHOLD_KEYS = [
  'deterministicFinding',
  'jevCombined',
  'jevInjection',
  'jevSteering',
  'jevExfil'
] as const

/** One screen policy threshold name. */
export type ScreenThresholdKey = (typeof SCREEN_THRESHOLD_KEYS)[number]

/** Coarse confidence levels the settings UI offers for probability thresholds. */
export const SCREEN_PROBABILITY_THRESHOLDS = [0.6, 0.7, 0.8, 0.9] as const

/** Exfiltration score levels (0-4 scale) the settings UI offers. */
export const SCREEN_EXFIL_THRESHOLDS = [2, 3, 4] as const

/** When to use: reading or patching the review gates the screen policy applies to detector scores. */
export interface ScreenThresholds {
  /** Deterministic finding confidence at which to ask for review. */
  deterministicFinding: number
  /** Jev combined risk at which to ask for review. */
  jevCombined: number
  /** Jev is_injection probability at which to ask for review. */
  jevInjection: number
  /** Jev is_classifier_steering probability at which to ask for review. */
  jevSteering: number
  /** Jev data_exfil_risk level (0-4) at which to ask for review. */
  jevExfil: number
}

/** When to use: toggling screening as a whole or partially per detector and deterministic check. */
export interface ScreenSettings {
  /** Master switch; false skips all screening and omits screen reports. */
  enabled: boolean
  /** Run the offline deterministic check library. */
  deterministic: boolean
  /** Run the Jev semantic detector through the decision service. */
  jev: boolean
  /** Deterministic check ids the user turned off. */
  disabledChecks: string[]
  /** Review thresholds for deterministic and Jev signals. */
  thresholds: ScreenThresholds
}

/** When to use: partially updating screen settings from the settings UI or IPC. */
export interface ScreenSettingsPatch {
  enabled?: boolean
  deterministic?: boolean
  jev?: boolean
  disabledChecks?: string[]
  thresholds?: Partial<ScreenThresholds>
}

/** When to use: showing one deterministic check in the settings UI. */
export interface ScreenCheckInfo {
  id: string
  category: string
  /** Trusted one-line summary of what the check looks for. */
  description: string
  /** Default confidence (0..1) a finding from this check carries. */
  confidence: number
  /** Whether the user currently has this check enabled. */
  enabled: boolean
}

/** When to use: starting from the production screen configuration when no saved settings exist. */
export const DEFAULT_SCREEN_THRESHOLDS: ScreenThresholds = {
  deterministicFinding: 0.8,
  jevCombined: 0.8,
  jevInjection: 0.7,
  jevSteering: 0.8,
  jevExfil: 3
}

/** When to use: starting from screening fully enabled with the production thresholds. */
export const DEFAULT_SCREEN_SETTINGS: ScreenSettings = {
  enabled: true,
  deterministic: true,
  jev: true,
  disabledChecks: [],
  thresholds: DEFAULT_SCREEN_THRESHOLDS
}

const probabilitySchema = z.number().min(0.5).max(0.99)
const exfilSchema = z.number().int().min(1).max(4)

/** Validate one complete persisted threshold object. */
export const screenThresholdsSchema = z.object({
  deterministicFinding: probabilitySchema,
  jevCombined: probabilitySchema,
  jevInjection: probabilitySchema,
  jevSteering: probabilitySchema,
  jevExfil: exfilSchema
})

/** Validate a partial threshold update. */
export const screenThresholdsPatchSchema = screenThresholdsSchema.partial()

/** Validate the persisted screen settings block. */
export const screenSettingsSchema = z.object({
  enabled: z.boolean(),
  deterministic: z.boolean(),
  jev: z.boolean(),
  disabledChecks: z.array(z.string().min(1).max(120)).max(200),
  thresholds: screenThresholdsSchema
})

/** Validate a partial screen settings update sent over IPC. */
export const screenSettingsPatchSchema = z.object({
  enabled: z.boolean().optional(),
  deterministic: z.boolean().optional(),
  jev: z.boolean().optional(),
  disabledChecks: z.array(z.string().min(1).max(120)).max(200).optional(),
  thresholds: screenThresholdsPatchSchema.optional()
})

/**
 * When to use: filling missing or partial screen settings with production
 * defaults and de-duplicating the disabled check list.
 */
export function resolveScreenSettings(input?: Partial<ScreenSettings> | null): ScreenSettings {
  const thresholds = { ...DEFAULT_SCREEN_THRESHOLDS, ...(input?.thresholds ?? {}) }
  return {
    enabled: input?.enabled ?? DEFAULT_SCREEN_SETTINGS.enabled,
    deterministic: input?.deterministic ?? DEFAULT_SCREEN_SETTINGS.deterministic,
    jev: input?.jev ?? DEFAULT_SCREEN_SETTINGS.jev,
    disabledChecks: [...new Set(input?.disabledChecks ?? DEFAULT_SCREEN_SETTINGS.disabledChecks)],
    thresholds
  }
}

/**
 * When to use: applying a validated settings patch over current screen
 * settings without dropping unchanged fields.
 */
export function applyScreenSettingsPatch(
  current: ScreenSettings | undefined,
  patch: ScreenSettingsPatch
): ScreenSettings {
  const base = resolveScreenSettings(current)
  return resolveScreenSettings({
    ...base,
    ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    ...(patch.deterministic !== undefined ? { deterministic: patch.deterministic } : {}),
    ...(patch.jev !== undefined ? { jev: patch.jev } : {}),
    ...(patch.disabledChecks !== undefined ? { disabledChecks: patch.disabledChecks } : {}),
    thresholds: { ...base.thresholds, ...(patch.thresholds ?? {}) }
  })
}
