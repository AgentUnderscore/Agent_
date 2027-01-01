import { label } from '../../../../shared/labels'
import {
  remoteProfileSchema,
  remoteProfilesSchema,
  type RemoteProfile,
  type RemoteProfileCredentialState
} from '../../../../shared/harness'

/** Maximum number of remote participant profiles the editor accepts. */
export const MAX_REMOTE_PROFILES = 20

/** Default agent card path preset for a remote A2A agent profile. */
export const DEFAULT_REMOTE_CARD_PATH = '/.well-known/agent-card.json'

/** Remote participant profile kind. */
export type RemoteProfileKind = RemoteProfile['kind']

/** Authentication mode chosen in the remote profile editor. */
export type RemoteAuth = 'none' | 'basic' | 'bearer'

/** Raw editor text for one remote participant profile. */
export interface RemoteProfileDraft {
  name: string
  id: string
  kind: RemoteProfileKind
  baseUrl: string
  cardPath: string
  auth: RemoteAuth
}

const FIELD_ERROR_KEYS = {
  name: 'harnesses.remote.nameError',
  id: 'harnesses.remote.idError',
  baseUrl: 'harnesses.remote.urlError',
  cardPath: 'harnesses.remote.cardPathError'
} as const

/** A draft field that carries a validation message, in editor order. */
export type RemoteDraftField = keyof typeof FIELD_ERROR_KEYS

const DRAFT_FIELD_ORDER: readonly RemoteDraftField[] = ['name', 'id', 'baseUrl', 'cardPath']

/** Per-field validation messages for one remote profile draft. */
export interface RemoteDraftErrors {
  name?: string
  id?: string
  baseUrl?: string
  cardPath?: string
  limit?: string
}

/** Outcome of applying one editor draft to the staged remote profile list. */
export type RemoteApplyResult =
  | { ok: true; profiles: RemoteProfile[]; profile: RemoteProfile }
  | { ok: false; errors: RemoteDraftErrors }

function draftField(value: unknown): RemoteDraftField | null {
  return value === 'name' || value === 'id' || value === 'baseUrl' || value === 'cardPath'
    ? value
    : null
}

/** A fresh blank remote profile draft: Remote OpenCode with no authentication. */
export function blankRemoteDraft(): RemoteProfileDraft {
  return {
    name: '',
    id: '',
    kind: 'opencode',
    baseUrl: '',
    cardPath: DEFAULT_REMOTE_CARD_PATH,
    auth: 'none'
  }
}

/** Editable text fields for one saved remote profile. */
export function remoteDraftFromProfile(profile: RemoteProfile): RemoteProfileDraft {
  return {
    name: profile.name,
    id: profile.id,
    kind: profile.kind,
    baseUrl: profile.baseUrl,
    cardPath: profile.kind === 'a2a' ? profile.cardPath : DEFAULT_REMOTE_CARD_PATH,
    auth: profile.auth
  }
}

function candidateOf(draft: RemoteProfileDraft): Record<string, unknown> {
  const shared = { name: draft.name, id: draft.id, baseUrl: draft.baseUrl }
  if (draft.kind === 'opencode') {
    return { kind: 'opencode', ...shared, auth: draft.auth === 'basic' ? 'basic' : 'none' }
  }
  return {
    kind: 'a2a',
    ...shared,
    cardPath: draft.cardPath,
    auth: draft.auth === 'bearer' ? 'bearer' : 'none'
  }
}

/** Schema-normalized profile for one draft, or null when the draft is invalid. */
function normalizedDraftProfile(draft: RemoteProfileDraft): RemoteProfile | null {
  const parsed = remoteProfileSchema.safeParse(candidateOf(draft))
  return parsed.success ? parsed.data : null
}

/** First draft field carrying a validation message, in editor order. */
export function firstErrorField(errors: RemoteDraftErrors): RemoteDraftField | null {
  return DRAFT_FIELD_ORDER.find((field) => errors[field] !== undefined) ?? null
}

function placeCandidate(
  profiles: RemoteProfile[],
  candidate: Record<string, unknown>,
  editingId: string | null
): { list: unknown[]; index: number } {
  const editingAt = editingId === null ? -1 : profiles.findIndex((item) => item.id === editingId)
  if (editingAt < 0) return { list: [...profiles, candidate], index: profiles.length }
  return {
    list: profiles.map((item, at) => (at === editingAt ? candidate : item)),
    index: editingAt
  }
}

function applySingleErrors(
  issues: Array<{ path: PropertyKey[]; message: string }>,
  errors: RemoteDraftErrors
): void {
  for (const issue of issues) {
    const field = draftField(issue.path[0])
    if (field && errors[field] === undefined) {
      errors[field] =
        field === 'cardPath' && issue.message.includes('origin')
          ? label('harnesses.remote.cardPathOriginError')
          : label(FIELD_ERROR_KEYS[field])
    }
  }
}

function applyListErrors(
  issues: Array<{ code: string; path: PropertyKey[] }>,
  candidateAt: number,
  errors: RemoteDraftErrors
): void {
  for (const issue of issues) {
    if (issue.path.length === 0) {
      errors.limit = label('harnesses.remote.limit')
      continue
    }
    if (issue.code === 'custom' && issue.path[0] === candidateAt && issue.path[1] === 'id') {
      errors.id = label('harnesses.remote.idDuplicate')
    }
  }
}

/**
 * Validate one editor draft with the shared remote profile schemas and return
 * the next staged list, or the per-field errors that block the apply.
 */
export function applyRemoteDraft(
  profiles: RemoteProfile[],
  draft: RemoteProfileDraft,
  editingId: string | null
): RemoteApplyResult {
  const errors: RemoteDraftErrors = {}
  const candidate = candidateOf(draft)
  const single = remoteProfileSchema.safeParse(candidate)
  if (!single.success) applySingleErrors(single.error.issues, errors)
  const { list, index } = placeCandidate(profiles, candidate, editingId)
  const parsed = remoteProfilesSchema.safeParse(list)
  if (!parsed.success) applyListErrors(parsed.error.issues, index, errors)
  const normalizedId = draft.id.trim()
  if (
    normalizedId.length > 0 &&
    profiles.some((item, at) => at !== index && item.id === normalizedId)
  ) {
    errors.id = label('harnesses.remote.idDuplicate')
  }
  if (!parsed.success || Object.keys(errors).length > 0) return { ok: false, errors }
  const profile = parsed.data[index]
  if (profile === undefined) {
    errors.limit = label('harnesses.remote.limit')
    return { ok: false, errors }
  }
  return { ok: true, profiles: parsed.data, profile }
}

/** True when two remote profiles carry the same schema-normalized values. */
function sameRemoteProfile(left: RemoteProfile, right: RemoteProfile): boolean {
  if (left.kind !== right.kind || left.id !== right.id || left.name !== right.name) return false
  if (left.baseUrl !== right.baseUrl || left.auth !== right.auth) return false
  return left.kind === 'a2a' && right.kind === 'a2a' ? left.cardPath === right.cardPath : true
}

/** True when the staged list and the last confirmed baseline carry the same profiles. */
export function sameRemoteProfiles(left: RemoteProfile[], right: RemoteProfile[]): boolean {
  if (left.length !== right.length) return false
  return left.every((profile, index) => {
    const other = right[index]
    return other !== undefined && sameRemoteProfile(profile, other)
  })
}

/**
 * True when the editor draft differs from the saved profile it edits. A draft
 * that does not parse yet counts as changed, and a missing saved profile
 * counts as changed because the draft is a new record.
 */
export function draftDiffersFromSaved(
  draft: RemoteProfileDraft,
  saved: RemoteProfile | undefined
): boolean {
  if (saved === undefined) return true
  const normalized = normalizedDraftProfile(draft)
  return normalized === null || !sameRemoteProfile(normalized, saved)
}

/** Credential presence text for one saved profile; a missing status is unknown, never missing. */
export function credentialStatusText(state: RemoteProfileCredentialState | undefined): string {
  if (state === undefined) return label('harnesses.remote.credentialUnknown')
  if (!state.configured) return label('harnesses.remote.credentialMissing')
  return label(
    state.persisted ? 'harnesses.remote.credentialPersisted' : 'harnesses.remote.credentialSession'
  )
}

/**
 * Saved profile ids whose stored credential a staged save would delete: the
 * profile was removed, changed kind, or changed its normalized endpoint URL or
 * A2A card path. A profile whose credential status is missing counts as having
 * one.
 */
export function droppedCredentialIds(
  baseline: RemoteProfile[],
  staged: RemoteProfile[],
  credentials: Record<string, RemoteProfileCredentialState>
): string[] {
  return baseline
    .filter((saved) => {
      const state = credentials[saved.id]
      if (state !== undefined && !state.configured) return false
      const next = staged.find((profile) => profile.id === saved.id)
      if (next === undefined || next.kind !== saved.kind || next.baseUrl !== saved.baseUrl) {
        return true
      }
      return next.kind === 'a2a' && saved.kind === 'a2a' && next.cardPath !== saved.cardPath
    })
    .map((saved) => saved.id)
}
