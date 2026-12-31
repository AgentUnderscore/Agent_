import { label } from '../../../../shared/labels'
import type {
  CreateRoomInput,
  RoomAdapterInfo,
  RoomParticipantInput,
  RoomProfile
} from '../../../../shared/harness/room'
import {
  adapterForRow,
  advertisedModes,
  fastModeState,
  modelSelectable,
  reasoningEffortsFor,
  resolvedAdapterId,
  selectedRowModel,
  type ParticipantDraft,
  type ParticipantPatch,
  type RoomAdapterCatalog
} from './room-participant-options'

/** Maximum number of participants accepted in one room create request. */
export const MAX_PARTICIPANTS = 12
/** Maximum trimmed room and participant name length. */
export const NAME_MAX = 80
/** Maximum trimmed project folder path length. */
export const FOLDER_MAX = 1000
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/

/** State and validation exposed by the room create form hook. */
export interface CreateForm {
  name: string
  setName: (value: string) => void
  nameError: string | null
  blurName: () => void
  profileId: string
  setProfileId: (value: string) => void
  folder: string
  folderChoice: string
  selectFolder: (choice: string, folder: string) => void
  folderError: string | null
  rows: ParticipantDraft[]
  addRow: () => void
  removeRow: (key: number) => void
  updateRow: (key: number, patch: ParticipantPatch) => void
  blurRow: (key: number) => void
  attempted: boolean
  markAttempted: () => void
  valid: boolean
  input: () => CreateRoomInput
  reset: () => void
}

/** Create one blank participant row with a stable React key. */
export function blankParticipantDraft(key: number): ParticipantDraft {
  return {
    key,
    name: '',
    handle: '',
    nameBlurred: false,
    adapterId: '',
    mode: '',
    model: '',
    reasoningEffort: '',
    fastMode: false
  }
}

/** True when both trimmed row fields are empty, so the row is omitted from the request. */
function participantRowBlank(row: ParticipantDraft): boolean {
  return row.name.trim() === '' && row.handle.trim() === ''
}

function rowHasContent(row: ParticipantDraft): boolean {
  return row.name.trim() !== '' || row.handle.trim() !== ''
}

function rowAdapterConfigValid(row: ParticipantDraft, adapter: RoomAdapterInfo): boolean {
  const models = adapter.models ?? []
  if (row.mode !== '' && !advertisedModes(adapter).includes(row.mode)) return false
  if (row.model !== '') {
    if (!modelSelectable(adapter) || !models.some((model) => model.id === row.model)) return false
  }
  if (row.reasoningEffort !== '') {
    if (!reasoningEffortsFor(row, adapter).includes(row.reasoningEffort)) return false
  }
  if (row.fastMode && !fastModeState(row, adapter).enabled) return false
  return true
}

/** True when a participant row can be submitted as typed; blank rows are valid. */
export function participantRowValid(row: ParticipantDraft, catalog: RoomAdapterCatalog): boolean {
  const name = row.name.trim()
  const handle = row.handle.trim()
  if (name === '' && handle === '') return true
  if (name.length < 1 || name.length > NAME_MAX) return false
  if (handle !== '' && !HANDLE_RE.test(handle)) return false
  const adapter = adapterForRow(row, catalog)
  if (!adapter) return false
  return rowAdapterConfigValid(row, adapter)
}

/** Localized participant name error for one row, or null when none is shown yet. */
export function participantNameError(
  row: ParticipantDraft,
  number: number,
  attempted: boolean
): string | null {
  const name = row.name.trim()
  if (name.length > NAME_MAX) return label('rooms.create.participantNameTooLong')
  if (name.length === 0 && rowHasContent(row) && (row.nameBlurred || attempted)) {
    return label('rooms.create.participantNameRequired', { number })
  }
  return null
}

/** Localized participant handle error for one row, or null when the handle is fine. */
export function participantHandleError(row: ParticipantDraft, number: number): string | null {
  const handle = row.handle.trim()
  if (handle === '') return null
  if (row.name.trim() === '') return label('rooms.create.handleNeedsName', { number })
  if (!HANDLE_RE.test(handle)) return label('rooms.create.handleInvalid')
  return null
}

function participantInput(
  row: ParticipantDraft,
  catalog: RoomAdapterCatalog
): RoomParticipantInput {
  const adapterId = resolvedAdapterId(row, catalog) ?? ''
  const adapter = adapterForRow(row, catalog)
  const handle = row.handle.trim()
  const model = selectedRowModel(row, adapter)?.id ?? ''
  const mode =
    row.mode !== '' && advertisedModes(adapter).includes(row.mode) ? row.mode : ''
  const efforts = reasoningEffortsFor(row, adapter)
  const reasoningEffort =
    row.reasoningEffort !== '' && efforts.includes(row.reasoningEffort) ? row.reasoningEffort : ''
  const fastMode = row.fastMode && fastModeState(row, adapter).enabled
  const metadata: Record<string, unknown> = {}
  if (mode !== '') metadata.mode = mode
  if (reasoningEffort !== '') metadata.reasoningEffort = reasoningEffort
  if (fastMode) metadata.fastMode = true
  return {
    name: row.name.trim(),
    ...(handle ? { handle } : {}),
    adapterId,
    ...(model ? { model } : {}),
    ...(Object.keys(metadata).length > 0 ? { metadata } : {})
  }
}

/** Localized profile name for the built-in code and content rooms. */
export function roomProfileLabel(profile: RoomProfile): string {
  if (profile.id === 'code') return label('rooms.profile.code')
  if (profile.id === 'content') return label('rooms.profile.content')
  return profile.name
}

/** Short workspace policy summary shown beside the profile picker. */
export function roomWorkspaceSummary(profile: RoomProfile | undefined): string {
  if (!profile) return ''
  const perParticipant = profile.workspace.perParticipant
    ? label('rooms.policy.perParticipant')
    : label('rooms.policy.shared')
  return `${profile.workspace.provider} · ${perParticipant}`
}

/** Build the single createRoom payload from the validated form values. */
export function buildRoomInput(
  name: string,
  profileId: string,
  folder: string,
  rows: ParticipantDraft[],
  catalog: RoomAdapterCatalog
): CreateRoomInput {
  const trimmedFolder = folder.trim()
  return {
    name: name.trim(),
    profileId,
    ...(trimmedFolder ? { projectFolder: trimmedFolder } : {}),
    participants: rows
      .filter((row) => !participantRowBlank(row))
      .map((row) => participantInput(row, catalog))
  }
}
