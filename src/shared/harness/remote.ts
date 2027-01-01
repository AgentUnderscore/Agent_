import { z } from 'zod'
import {
  PROFILE_ID_RE,
  profileIdSchema,
  profileNameSchema,
  rejectDuplicateProfileIds
} from './profile-schema'

/** Prefix used for dynamic room adapter ids created from remote OpenCode profiles. */
export const REMOTE_OPENCODE_ADAPTER_PREFIX = 'remote-opencode:'

/** Prefix used for dynamic room adapter ids created from remote A2A profiles. */
export const REMOTE_A2A_ADAPTER_PREFIX = 'remote-a2a:'

/** Valid remote profile id: a short lowercase slug used in the adapter id. */
export const REMOTE_PROFILE_ID_RE = PROFILE_ID_RE

const baseUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .url('Remote base URL must be a valid URL')
  .superRefine((value, context) => {
    let parsed: URL
    try {
      parsed = new URL(value)
    } catch {
      return
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      context.addIssue({
        code: 'custom',
        message: 'Remote base URL must use http or https'
      })
    }
    if (parsed.username || parsed.password) {
      context.addIssue({
        code: 'custom',
        message: 'Remote base URL must not contain credentials; store them as a secret'
      })
    }
  })
  .transform((value) => value.replace(/\/+$/, ''))

const sharedProfileFields = {
  id: profileIdSchema(),
  name: profileNameSchema(),
  baseUrl: baseUrlSchema
}

/** Validate one remote OpenCode server profile. */
export const remoteOpenCodeProfileSchema = z.object({
  kind: z.literal('opencode'),
  ...sharedProfileFields,
  /** Basic auth username `opencode` with a password from SecretStore, or no auth. */
  auth: z.enum(['none', 'basic']).default('none')
})

/** Validate one remote A2A agent profile. */
export const remoteA2aProfileSchema = z
  .object({
    kind: z.literal('a2a'),
    ...sharedProfileFields,
    /** Agent card path resolved against the base URL. */
    cardPath: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .regex(/^\/[^\s]*$/, 'Card path must be an absolute path')
      .default('/.well-known/agent-card.json'),
    /** Bearer token from SecretStore, or no auth. */
    auth: z.enum(['none', 'bearer']).default('none')
  })
  .superRefine((profile, context) => {
    let base: URL
    try {
      base = new URL(profile.baseUrl)
    } catch {
      return
    }
    let resolved: URL
    try {
      resolved = new URL(profile.cardPath, profile.baseUrl)
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'Card path must resolve under the base URL origin',
        path: ['cardPath']
      })
      return
    }
    if (resolved.origin !== base.origin) {
      context.addIssue({
        code: 'custom',
        message: 'Card path must stay on the base URL origin',
        path: ['cardPath']
      })
    }
  })

/** Validate one user-configured remote participant profile. */
export const remoteProfileSchema = z.discriminatedUnion('kind', [
  remoteOpenCodeProfileSchema,
  remoteA2aProfileSchema
])

/** Validate the persisted remote profile list, rejecting duplicate ids across kinds. */
export const remoteProfilesSchema = z
  .array(remoteProfileSchema)
  .max(20)
  .superRefine((profiles, context) => rejectDuplicateProfileIds(profiles, context, 'remote'))

/** Validate a full replacement of the user's remote profile registry. */
export const setRemoteProfilesInputSchema = z.object({
  profiles: remoteProfilesSchema
})

/** Validate a write-only credential update for one saved remote profile. */
export const setRemoteProfileCredentialInputSchema = z.object({
  profileId: profileIdSchema(),
  value: z.string().min(1).max(4096).nullable()
})

/** One user-configured remote participant profile. */
export type RemoteProfile = z.infer<typeof remoteProfileSchema>

/** Input for replacing the persisted remote profile list. */
export type SetRemoteProfilesInput = z.infer<typeof setRemoteProfilesInputSchema>

/** Input for setting or clearing one remote profile credential. */
export type SetRemoteProfileCredentialInput = z.infer<typeof setRemoteProfileCredentialInputSchema>

/** Whether a stored credential exists for one remote profile. */
export interface RemoteProfileCredentialState {
  configured: boolean
  persisted: boolean
}

/** Remote profiles plus per-profile credential presence, never secret values. */
export interface RemoteProfilesState {
  profiles: RemoteProfile[]
  credentials: Record<string, RemoteProfileCredentialState>
}

/** Return the room adapter id for one remote profile. */
export function remoteAdapterId(profile: Pick<RemoteProfile, 'kind' | 'id'>): string {
  const prefix =
    profile.kind === 'opencode' ? REMOTE_OPENCODE_ADAPTER_PREFIX : REMOTE_A2A_ADAPTER_PREFIX
  return `${prefix}${profile.id}`
}

/** Return the SecretStore key holding one remote profile's password or token. */
export function remoteProfileSecretKey(profile: Pick<RemoteProfile, 'kind' | 'id'>): string {
  const suffix = profile.kind === 'opencode' ? 'password' : 'token'
  return `remote.${profile.kind}.${profile.id}.${suffix}`
}

/** True when a room adapter id belongs to a remote participant profile. */
export function isRemoteAdapterId(adapterId: string): boolean {
  return (
    adapterId.startsWith(REMOTE_OPENCODE_ADAPTER_PREFIX) ||
    adapterId.startsWith(REMOTE_A2A_ADAPTER_PREFIX)
  )
}

/** Extract the profile id from a remote adapter id, or null for other adapters. */
export function remoteProfileIdFromAdapterId(adapterId: string): string | null {
  if (adapterId.startsWith(REMOTE_OPENCODE_ADAPTER_PREFIX)) {
    return adapterId.slice(REMOTE_OPENCODE_ADAPTER_PREFIX.length)
  }
  if (adapterId.startsWith(REMOTE_A2A_ADAPTER_PREFIX)) {
    return adapterId.slice(REMOTE_A2A_ADAPTER_PREFIX.length)
  }
  return null
}
