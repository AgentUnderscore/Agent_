import { z } from 'zod'

/** How a shipped team preset gets installed: when first picked, or at app startup. */
export const presetInstallModeSchema = z.enum(['on-demand', 'pre-installed'])
/** How a shipped team preset gets installed. */
export type PresetInstallMode = z.infer<typeof presetInstallModeSchema>

/** Validate a change to how a shipped team preset is installed. */
export const setPresetTeamModeSchema = z.object({
  presetID: z.string().min(1),
  mode: presetInstallModeSchema
})

/** Inferred input for changing how a shipped team preset is installed. */
export type SetPresetTeamModeInput = z.infer<typeof setPresetTeamModeSchema>
