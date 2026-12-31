import { z } from 'zod'

/** One A2A server route exposing an Agent_ agent or team. */
export const a2aExposureSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[a-z0-9][a-z0-9-]*$/, 'Exposure id must be a lowercase slug'),
  kind: z.enum(['agent', 'team']),
  targetId: z.string().trim().min(1).max(128)
})

/** Exposures list with bounded count and unique ids. */
export const a2aExposuresSchema = z
  .array(a2aExposureSchema)
  .max(20)
  .superRefine((exposures, context) => {
    const seen = new Set<string>()
    exposures.forEach((exposure, index) => {
      if (seen.has(exposure.id)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate A2A exposure id: ${exposure.id}`,
          path: [index, 'id']
        })
      }
      seen.add(exposure.id)
    })
  })

/**
 * Effective A2A v1.0 server settings. The bearer token is never part of the
 * stored shape; it lives in the encrypted SecretStore and is written separately.
 */
export interface A2aServerSettings {
  enabled: boolean
  mode: 'loopback' | 'lan'
  exposures: A2aExposure[]
}

/**
 * Persisted A2A v1.0 JSON-RPC server settings. LAN mode may be stored without
 * a token so a migrated settings file stays LAN-enabled; the missing-token
 * error is reported when the service starts.
 */
export const a2aServerSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    mode: z.enum(['loopback', 'lan']).default('loopback'),
    exposures: a2aExposuresSchema.default([])
  })
  .transform((settings): A2aServerSettings => ({
    enabled: settings.enabled,
    mode: settings.mode,
    exposures: settings.exposures
  }))

/**
 * Validate the IPC input that replaces A2A server settings plus an optional
 * replacement token or clear flag. Omitting both preserves the stored token.
 */
export const setA2aServerSchema = z
  .object({
    settings: a2aServerSettingsSchema,
    token: z.string().trim().max(256).optional(),
    clearToken: z.boolean().optional()
  })
  .superRefine((input, context) => {
    if (input.clearToken && input.token) {
      context.addIssue({
        code: 'custom',
        path: ['clearToken'],
        message: 'A replacement token and clearToken cannot be used together'
      })
    }
  })
  .transform((input) => ({
    settings: input.settings,
    ...(input.token ? { token: input.token } : {}),
    ...(input.clearToken ? { clearToken: true } : {})
  }))

/** One configured A2A server exposure. */
export type A2aExposure = z.infer<typeof a2aExposureSchema>

/** Input for replacing A2A server settings and optionally its stored token. */
export type SetA2aServerInput = z.output<typeof setA2aServerSchema>

/** Live status of one configured exposure. */
export interface A2aExposureStatus {
  id: string
  kind: 'agent' | 'team'
  targetId: string
  name: string
  description?: string
  available: boolean
  error?: string
  cardUrl?: string
  jsonRpcUrl?: string
}

/** Live status of the A2A server and its exposures. */
export interface A2aServerStatus {
  available: boolean
  running: boolean
  mode: 'loopback' | 'lan'
  baseUrl?: string
  port?: number
  error?: string
  startedAt?: number
  exposures: A2aExposureStatus[]
}

/** Settings plus live status and token state returned by the A2A IPC boundary. */
export interface A2aState {
  settings: A2aServerSettings
  status: A2aServerStatus
  /** Whether a bearer token is available in main; the value is never returned. */
  tokenConfigured: boolean
  /** False when the token exists only in process memory (no OS keychain). */
  tokenPersisted: boolean
  /** Whether OS keychain encryption is available for persisted secrets. */
  secureStorageAvailable: boolean
}

/** The disabled loopback default used when no A2A settings are stored yet. */
export function defaultA2aServerSettings(): A2aServerSettings {
  return { enabled: false, mode: 'loopback', exposures: [] }
}
