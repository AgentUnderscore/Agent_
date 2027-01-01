import { z } from 'zod'

/** Valid profile id: a short lowercase slug shared by ACP and remote profiles. */
export const PROFILE_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/

/** When to use: a profile registry validates one slug id field. */
export function profileIdSchema(): z.ZodString {
  return z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(PROFILE_ID_RE, 'Profile id must be a lowercase slug')
}

/** When to use: a profile registry validates one human-readable name field. */
export function profileNameSchema(): z.ZodString {
  return z.string().trim().min(1).max(80)
}

/** Reject duplicate profile ids in one list with an issue on each later occurrence. */
export function rejectDuplicateProfileIds(
  profiles: Array<{ id: string }>,
  context: z.RefinementCtx,
  label: string
): void {
  const seen = new Set<string>()
  profiles.forEach((profile, index) => {
    if (seen.has(profile.id)) {
      context.addIssue({
        code: 'custom',
        message: `Duplicate ${label} profile id: ${profile.id}`,
        path: [index, 'id']
      })
    }
    seen.add(profile.id)
  })
}
