import { z } from 'zod'

/** Smallest update-check interval allowed in settings. */
export const MIN_UPDATE_INTERVAL_MINUTES = 5
/** Largest update-check interval allowed in settings. */
export const MAX_UPDATE_INTERVAL_MINUTES = 1440
/** Default check cadence, channel and switch: on, every 30 minutes, stable. */
export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = {
  autoCheck: true,
  intervalMinutes: 30,
  channel: 'stable'
}

/** Stable releases or opt-in beta releases. */
export type UpdateChannel = 'stable' | 'prerelease'

/** One persisted automatic-update preference, used to track in-flight saves. */
export type UpdatePreferenceField = 'channel' | 'autoCheck' | 'interval'

/** Persisted automatic-update preferences. */
export interface UpdateSettings {
  autoCheck: boolean
  intervalMinutes: number
  channel: UpdateChannel
}

/** Validate persisted and complete update settings. */
export const updateSettingsSchema = z.object({
  autoCheck: z.boolean(),
  intervalMinutes: z
    .number()
    .int()
    .min(MIN_UPDATE_INTERVAL_MINUTES)
    .max(MAX_UPDATE_INTERVAL_MINUTES),
  channel: z.enum(['stable', 'prerelease'])
})

/** Validate a partial settings change from the renderer. */
export const updateSettingsPatchSchema = updateSettingsSchema.partial()
/** Inferred partial input for changing automatic-update settings. */
export type UpdateSettingsPatch = z.infer<typeof updateSettingsPatchSchema>

/** Fill missing or invalid stored update settings from the defaults. */
export function resolveUpdateSettings(
  value: unknown,
  defaultChannel: UpdateChannel = DEFAULT_UPDATE_SETTINGS.channel
): UpdateSettings {
  const fallback = { ...DEFAULT_UPDATE_SETTINGS, channel: defaultChannel }
  const parsed = updateSettingsPatchSchema.safeParse(value)
  if (!parsed.success) return fallback
  return {
    autoCheck: parsed.data.autoCheck ?? fallback.autoCheck,
    intervalMinutes: parsed.data.intervalMinutes ?? fallback.intervalMinutes,
    channel: parsed.data.channel ?? fallback.channel
  }
}

/** Merge a partial change onto current settings and validate the result. */
export function applyUpdateSettingsPatch(
  current: UpdateSettings,
  patch: UpdateSettingsPatch
): UpdateSettings {
  return updateSettingsSchema.parse({ ...resolveUpdateSettings(current), ...patch })
}

/** Clamp a download percentage to a rounded 0-100 value, or null when it is unavailable. */
export function clampUpdatePercent(value: number | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** What the update service is doing right now. */
export type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'up-to-date' | 'error'

/** Snapshot pushed to the renderer for the toast and settings page. */
export interface UpdateState {
  status: UpdateStatus
  /** False in unpackaged dev builds where electron-updater cannot run. */
  supported: boolean
  currentVersion: string
  /** Target version while an update is downloading or ready to install. */
  version?: string
  /** Download progress 0-100 while status is downloading. */
  percent?: number
  /** True after the user chose Later for this version in this session. */
  dismissed?: boolean
  /** Error text when status is error. */
  message?: string
  /** Epoch milliseconds when the last state change or check result arrived. */
  checkedAt?: number
}
