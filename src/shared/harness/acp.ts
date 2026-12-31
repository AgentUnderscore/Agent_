import { z } from 'zod'

/** Prefix used for dynamic room adapter ids created from ACP launch profiles. */
export const ACP_ADAPTER_PREFIX = 'acp:'

/** Valid profile id: a short lowercase slug used in the adapter id. */
export const ACP_PROFILE_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

/** Environment variable names accepted in an ACP launch profile. */
export const ACP_ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

const acpEnvSchema = z
  .unknown()
  .optional()
  .transform((value, context): Record<string, string> => {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    context.addIssue({
      code: 'custom',
      message: 'Environment variables must be an object of string values'
    })
    return z.NEVER
  }
  const entries: Array<[string, string]> = []
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key.length > 128 || !ACP_ENV_NAME_RE.test(key)) {
      context.addIssue({
        code: 'custom',
        message: 'Environment names must be shell identifiers',
        path: [key]
      })
      continue
    }
    if (typeof item !== 'string' || item.length > 4096) {
      context.addIssue({
        code: 'custom',
        message: 'Environment values must be strings of at most 4096 characters',
        path: [key]
      })
      continue
    }
    entries.push([key, item])
  }
  return Object.fromEntries(entries)
})

/** Validate one user-configured ACP agent launch profile. */
export const acpProfileSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(ACP_PROFILE_ID_RE, 'Profile id must be a lowercase slug'),
  name: z.string().trim().min(1).max(80),
  command: z.string().trim().min(1).max(1024),
  args: z.array(z.string().max(500)).max(32).default([]),
  env: acpEnvSchema
})

/** Validate the persisted list of ACP profiles, rejecting duplicate ids. */
export const acpProfilesSchema = z
  .array(acpProfileSchema)
  .max(20)
  .superRefine((profiles, context) => {
    const seen = new Set<string>()
    profiles.forEach((profile, index) => {
      if (seen.has(profile.id)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate ACP profile id: ${profile.id}`,
          path: [index, 'id']
        })
      }
      seen.add(profile.id)
    })
  })

/** Validate a full replacement of the user's ACP profile registry. */
export const setAcpProfilesInputSchema = z.object({
  profiles: acpProfilesSchema
})

/** One user-configured external ACP agent launch profile. */
export type AcpProfile = z.infer<typeof acpProfileSchema>

/** Input for replacing the persisted ACP profile list. */
export type SetAcpProfilesInput = z.infer<typeof setAcpProfilesInputSchema>

/** Return the room adapter id for one ACP profile. */
export function acpAdapterId(profileId: string): string {
  return `${ACP_ADAPTER_PREFIX}${profileId}`
}

/** True when a room adapter id belongs to an ACP launch profile. */
export function isAcpAdapterId(adapterId: string): boolean {
  return adapterId.startsWith(ACP_ADAPTER_PREFIX)
}

/** Extract the ACP profile id from an adapter id, or null for other adapters. */
export function acpProfileIdFromAdapterId(adapterId: string): string | null {
  return isAcpAdapterId(adapterId) ? adapterId.slice(ACP_ADAPTER_PREFIX.length) : null
}
