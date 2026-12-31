import { label } from '../../../../shared/labels'
import { acpProfileSchema, acpProfilesSchema, type AcpProfile } from '../../../../shared/harness'

/** Maximum number of ACP launch profiles the editor accepts. */
export const MAX_ACP_PROFILES = 20

/** Raw editor text for one ACP launch profile. */
export interface AcpProfileDraft {
  name: string
  id: string
  command: string
  args: string
  env: string
}

/** Per-field validation messages for one ACP profile draft. */
export interface AcpDraftErrors {
  name?: string
  id?: string
  command?: string
  args?: string
  env?: string
  limit?: string
}

/** Outcome of applying one editor draft to the editable profile list. */
export type AcpApplyResult =
  { ok: true; profiles: AcpProfile[]; profile: AcpProfile } | { ok: false; errors: AcpDraftErrors }

type AcpField = keyof AcpProfileDraft

const FIELD_ERROR_KEYS = {
  name: 'harnesses.acp.nameError',
  id: 'harnesses.acp.idError',
  command: 'harnesses.acp.commandError',
  args: 'harnesses.acp.argsError',
  env: 'harnesses.acp.envError'
} as const

function fieldErrorText(field: AcpField): string {
  return label(FIELD_ERROR_KEYS[field])
}

function draftField(value: unknown): AcpField | null {
  return value === 'name' ||
    value === 'id' ||
    value === 'command' ||
    value === 'args' ||
    value === 'env'
    ? value
    : null
}

function parseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) }
  } catch {
    return { ok: false }
  }
}

/** A fresh blank ACP profile draft. */
export function blankAcpDraft(): AcpProfileDraft {
  return { name: '', id: '', command: '', args: '[]', env: '{}' }
}

/** Editable text fields for an existing ACP profile. */
export function acpDraftFromProfile(profile: AcpProfile): AcpProfileDraft {
  return {
    name: profile.name,
    id: profile.id,
    command: profile.command,
    args: JSON.stringify(profile.args ?? [], null, 2),
    env: JSON.stringify(profile.env ?? {}, null, 2)
  }
}

function candidateIndex(profiles: AcpProfile[], editingId: string | null): number {
  if (editingId === null) return profiles.length
  const index = profiles.findIndex((profile) => profile.id === editingId)
  return index >= 0 ? index : profiles.length
}

function withCandidate(
  profiles: AcpProfile[],
  candidate: Record<string, unknown>,
  editingId: string | null
): { list: unknown[]; index: number } {
  const index = candidateIndex(profiles, editingId)
  const list: unknown[] = [...profiles]
  if (editingId !== null && index < profiles.length) list[index] = candidate
  else list.push(candidate)
  return { list, index }
}

function applySingleErrors(issues: Array<{ path: PropertyKey[] }>, errors: AcpDraftErrors): void {
  for (const issue of issues) {
    const field = draftField(issue.path[0])
    if (field && errors[field] === undefined) errors[field] = fieldErrorText(field)
  }
}

function applyListErrors(
  issues: Array<{ code: string; path: PropertyKey[] }>,
  list: unknown[],
  candidateId: string,
  candidateAt: number,
  errors: AcpDraftErrors
): void {
  for (const issue of issues) {
    if (issue.path.length === 0) {
      errors.limit = label('harnesses.acp.limit')
      continue
    }
    if (issue.code !== 'custom') continue
    const duplicate = list.some((entry, index) => {
      if (index === candidateAt || typeof entry !== 'object' || entry === null) return false
      const id = (entry as { id?: unknown }).id
      return typeof id === 'string' && id.trim() === candidateId
    })
    if (duplicate && candidateId !== '') errors.id = label('harnesses.acp.idDuplicate')
  }
}

/**
 * Validate one editor draft with the shared ACP profile schemas and return the
 * next editable list, or the per-field errors that block the apply.
 */
export function applyAcpDraft(
  profiles: AcpProfile[],
  draft: AcpProfileDraft,
  editingId: string | null
): AcpApplyResult {
  const errors: AcpDraftErrors = {}
  const args = parseJson(draft.args)
  const env = parseJson(draft.env)
  if (!args.ok) errors.args = label('harnesses.acp.argsError')
  if (!env.ok) errors.env = label('harnesses.acp.envError')
  const candidate = {
    name: draft.name,
    id: draft.id,
    command: draft.command,
    args: args.ok ? args.value : [],
    env: env.ok ? env.value : {}
  }
  const single = acpProfileSchema.safeParse(candidate)
  if (!single.success) applySingleErrors(single.error.issues, errors)
  const { list, index } = withCandidate(profiles, candidate, editingId)
  const parsed = acpProfilesSchema.safeParse(list)
  const candidateId = single.success ? single.data.id : draft.id.trim()
  if (!parsed.success) {
    applyListErrors(parsed.error.issues, list, candidateId, index, errors)
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { ok: false, errors }
  const applied = parsed.data[index]
  if (!applied) return { ok: false, errors: { limit: label('harnesses.acp.limit') } }
  return { ok: true, profiles: parsed.data, profile: applied }
}

function sameArgs(left: AcpProfile['args'], right: AcpProfile['args']): boolean {
  const a = left ?? []
  const b = right ?? []
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function sameEnv(left: AcpProfile['env'], right: AcpProfile['env']): boolean {
  const a = left ?? {}
  const b = right ?? {}
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
  )
}

/** True when the editable list and the saved baseline carry the same profiles. */
export function sameAcpProfiles(left: AcpProfile[], right: AcpProfile[]): boolean {
  if (left.length !== right.length) return false
  return left.every((profile, index) => {
    const other = right[index]
    if (!other) return false
    return (
      profile.id === other.id &&
      profile.name === other.name &&
      profile.command === other.command &&
      sameArgs(profile.args, other.args) &&
      sameEnv(profile.env, other.env)
    )
  })
}
