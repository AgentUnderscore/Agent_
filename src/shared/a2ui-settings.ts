import { z } from 'zod'

/** Confidence levels Jev must reach before an A2UI widget suggestion is accepted. */
export const A2UI_CHOOSER_THRESHOLDS = [0.4, 0.55, 0.7, 0.85] as const

/** One configurable A2UI widget-chooser confidence threshold. */
export type A2uiChooserThreshold = (typeof A2UI_CHOOSER_THRESHOLDS)[number]

/** Default chooser confidence when a workspace has not picked a level yet. */
export const DEFAULT_A2UI_CHOOSER_THRESHOLD: A2uiChooserThreshold = 0.55

/** Validate one persisted or submitted chooser threshold. */
export const a2uiChooserThresholdSchema = z.union([
  z.literal(0.4),
  z.literal(0.55),
  z.literal(0.7),
  z.literal(0.85)
])

/** Validate enabling or disabling the Jev A2UI widget chooser. */
export const setA2uiChooserSchema = z.object({
  enabled: z.boolean()
})

/** Validate a widget-chooser confidence threshold change. */
export const setA2uiChooserThresholdSchema = z.object({
  threshold: a2uiChooserThresholdSchema
})

/** Inferred input for toggling the A2UI widget chooser. */
export type SetA2uiChooserInput = z.infer<typeof setA2uiChooserSchema>

/** Inferred input for changing the A2UI chooser confidence threshold. */
export type SetA2uiChooserThresholdInput = z.infer<typeof setA2uiChooserThresholdSchema>
