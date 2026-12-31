import { label } from '../../../../shared/labels'
import type { A2aExposure, A2aServerSettings } from '../../../../shared/a2a-server'

/** Maximum number of A2A exposures the server accepts. */
export const MAX_A2A_EXPOSURES = 20

const TOKEN_MIN_LENGTH = 16
const TOKEN_MAX_LENGTH = 256
const ID_MAX_LENGTH = 32
const TARGET_MAX_LENGTH = 128
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const SAFE_ERROR_MESSAGES = new Set([
  'The experimental harness orchestrator is disabled',
  'LAN mode requires a bearer token of at least 16 characters'
])

/** When to use: turning an unknown A2A failure into a safe allowlisted detail or empty text. */
export function safeA2aErrorDetail(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return SAFE_ERROR_MESSAGES.has(message) ? message : ''
}

/** When to use: showing a backend status detail only when it is a known safe fixed message. */
export function safeA2aStatusDetail(message: string | undefined): string | null {
  return message !== undefined && SAFE_ERROR_MESSAGES.has(message) ? message : null
}

/** One editable A2A exposure row with a stable local key and suggestion state. */
export interface A2aExposureDraft {
  key: string
  id: string
  kind: A2aExposure['kind']
  targetId: string
  /**
   * True once the ID was typed or saved, so a target suggestion leaves it alone.
   * Saved rows start edited so retargeting keeps their stable public URL ID.
   */
  idEdited: boolean
}

/** Editable copy of the persisted A2A server settings plus token edits. */
export interface A2aSettingsDraft {
  enabled: boolean
  mode: A2aServerSettings['mode']
  /** Write-only replacement token; blank preserves whatever main already stored. */
  token: string
  /** When true, saving deletes the token stored in main. */
  clearToken: boolean
  exposures: A2aExposureDraft[]
}

/** Per-field validation messages for the A2A settings draft. */
export interface A2aDraftErrors {
  token?: string
  limit?: string
  rows: Record<string, { target?: string; id?: string }>
}

/** One selectable A2A exposure target: an agent or a team. */
export interface A2aTargetOption {
  id: string
  name: string
}

/** When to use: turning persisted A2A settings into the editable settings draft. */
export function draftFromSettings(settings: A2aServerSettings, firstKey = 1): A2aSettingsDraft {
  return {
    enabled: settings.enabled,
    mode: settings.mode,
    token: '',
    clearToken: false,
    exposures: settings.exposures.map((exposure, index) => ({
      key: `r${firstKey + index}`,
      id: exposure.id,
      kind: exposure.kind,
      targetId: exposure.targetId,
      // A persisted ID is a deliberate stable exposure URL, so retargeting keeps it.
      idEdited: true
    }))
  }
}

/** When to use: adding a fresh agent exposure row to the A2A settings draft. */
export function blankExposureDraft(key: string): A2aExposureDraft {
  return { key, id: '', kind: 'agent', targetId: '', idEdited: false }
}

/** When to use: building the token-free persisted part of an A2A settings draft. */
export function draftToSettings(draft: A2aSettingsDraft): A2aServerSettings {
  return {
    enabled: draft.enabled,
    mode: draft.mode,
    exposures: draft.exposures.map((row) => ({
      id: row.id.trim(),
      kind: row.kind,
      targetId: row.targetId.trim()
    }))
  }
}

function sameExposures(left: A2aExposure[], right: A2aExposure[]): boolean {
  if (left.length !== right.length) return false
  return left.every((exposure, index) => {
    const other = right[index]
    return (
      other !== undefined &&
      exposure.id === other.id &&
      exposure.kind === other.kind &&
      exposure.targetId === other.targetId
    )
  })
}

function sameSettings(left: A2aServerSettings, right: A2aServerSettings): boolean {
  return (
    left.enabled === right.enabled &&
    left.mode === right.mode &&
    sameExposures(left.exposures, right.exposures)
  )
}

/** When to use: checking whether the editable A2A settings or token edits differ from the baseline. */
export function isA2aDraftDirty(draft: A2aSettingsDraft, baseline: A2aServerSettings): boolean {
  return (
    draft.clearToken || draft.token.trim() !== '' || !sameSettings(draftToSettings(draft), baseline)
  )
}

/** When to use: suggesting an exposure ID from the chosen target's display name. */
export function slugFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ID_MAX_LENGTH)
    .replace(/-+$/g, '')
}

/** When to use: generating a random bearer token with the platform crypto source. */
export function generateA2aToken(): string {
  const bytes = new Uint8Array(32)
  globalThis.crypto.getRandomValues(bytes)
  let token = ''
  for (const byte of bytes) token += TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length]
  return token
}

/** When to use: choosing an exposure target and filling an untouched ID suggestion. */
export function applyTargetSelection(
  row: A2aExposureDraft,
  targetId: string,
  targetName: string | undefined
): A2aExposureDraft {
  if (row.targetId === targetId) return row
  const suggestion = targetName === undefined ? '' : slugFromName(targetName)
  const id = row.idEdited ? row.id : suggestion
  return { ...row, targetId, id }
}

/** When to use: switching an exposure row between agent and team targets. */
export function applyKindChange(
  row: A2aExposureDraft,
  kind: A2aExposure['kind']
): A2aExposureDraft {
  if (row.kind === kind) return row
  return { ...row, kind, targetId: '', id: row.idEdited ? row.id : '' }
}

/** When to use: recording a manual exposure ID edit so target suggestions leave it alone. */
export function applyIdEdit(row: A2aExposureDraft, id: string): A2aExposureDraft {
  if (row.idEdited && row.id === id) return row
  return { ...row, id, idEdited: true }
}

/** When to use: building target select options, keeping a saved missing target visible. */
export function targetOptions(
  kind: A2aExposure['kind'],
  currentTargetId: string,
  agents: A2aTargetOption[],
  teams: A2aTargetOption[]
): Array<{ value: string; label: string }> {
  const targets = kind === 'agent' ? agents : teams
  const options = targets.map((target) => ({ value: target.id, label: target.name }))
  const current = currentTargetId.trim()
  if (current !== '' && !options.some((option) => option.value === current)) {
    return [
      { value: current, label: label('settings.a2a.missingTarget', { id: current }) },
      ...options
    ]
  }
  return options
}

/** When to use: checking the A2A settings draft before saving. */
export function validateA2aDraft(
  draft: A2aSettingsDraft,
  agents: A2aTargetOption[],
  teams: A2aTargetOption[],
  teamsStale = false,
  tokenConfigured = false
): A2aDraftErrors {
  const errors: A2aDraftErrors = { rows: {} }
  const token = draft.token.trim()
  const preservesStoredToken = token === '' && !draft.clearToken && tokenConfigured
  if (token.length > TOKEN_MAX_LENGTH) {
    errors.token = label('settings.a2a.tokenTooLong')
  } else if (draft.mode === 'lan' && !preservesStoredToken && token.length < TOKEN_MIN_LENGTH) {
    errors.token = label('settings.a2a.tokenInvalid')
  }
  if (draft.exposures.length > MAX_A2A_EXPOSURES) {
    errors.limit = label('settings.a2a.limit')
  }
  const idCounts = new Map<string, number>()
  for (const row of draft.exposures) {
    const id = row.id.trim()
    if (id !== '') idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
  }
  for (const row of draft.exposures) {
    const rowErrors: { target?: string; id?: string } = {}
    const targetId = row.targetId.trim()
    const targets = row.kind === 'agent' ? agents : teams
    const targetAvailable =
      targetId.length > 0 &&
      targetId.length <= TARGET_MAX_LENGTH &&
      targets.some((target) => target.id === targetId)
    if (!targetAvailable) rowErrors.target = label('settings.a2a.targetRequired')
    else if (teamsStale && row.kind === 'team') {
      rowErrors.target = label('settings.a2a.refreshTargetsBlocked')
    }
    const id = row.id.trim()
    const idValid = id.length >= 1 && id.length <= ID_MAX_LENGTH && ID_PATTERN.test(id)
    if (!idValid) rowErrors.id = label('settings.a2a.idInvalid')
    else if ((idCounts.get(id) ?? 0) > 1) rowErrors.id = label('settings.a2a.idDuplicate')
    if (rowErrors.target !== undefined || rowErrors.id !== undefined) {
      errors.rows[row.key] = rowErrors
    }
  }
  return errors
}

/** When to use: moving focus to the first field an A2A settings validation rejected. */
export function firstInvalidField(
  errors: A2aDraftErrors,
  draft: A2aSettingsDraft
):
  | { kind: 'token' }
  | { kind: 'row'; key: string; field: 'target' | 'id' }
  | { kind: 'limit' }
  | null {
  if (errors.token !== undefined) return { kind: 'token' }
  for (const row of draft.exposures) {
    const rowErrors = errors.rows[row.key]
    if (!rowErrors) continue
    if (rowErrors.target !== undefined) return { kind: 'row', key: row.key, field: 'target' }
    if (rowErrors.id !== undefined) return { kind: 'row', key: row.key, field: 'id' }
  }
  if (errors.limit !== undefined) return { kind: 'limit' }
  return null
}
