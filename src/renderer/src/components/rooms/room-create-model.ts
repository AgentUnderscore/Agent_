import { label } from '../../../../shared/labels'
import type {
  CreateRoomInput,
  RoomParticipantInput,
  RoomProfile
} from '../../../../shared/harness/room'

/** Maximum number of participants accepted in one room create request. */
export const MAX_PARTICIPANTS = 12
/** Maximum trimmed room and participant name length. */
export const NAME_MAX = 80
/** Maximum trimmed project folder path length. */
export const FOLDER_MAX = 1000
const HANDLE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/
const ADAPTER_ID = 'opencode'

/** One editable participant row in the room create dialog. */
export interface ParticipantDraft {
  key: number
  name: string
  handle: string
  nameBlurred: boolean
}

/** A partial edit to one participant row's text fields. */
export type ParticipantPatch = Partial<Pick<ParticipantDraft, 'name' | 'handle'>>

/** State and validation exposed by the room create form hook. */
export interface CreateForm {
  name: string
  setName: (value: string) => void
  nameError: string | null
  blurName: () => void
  profileId: string
  setProfileId: (value: string) => void
  folder: string
  setFolder: (value: string) => void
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
  return { key, name: '', handle: '', nameBlurred: false }
}

/** True when both trimmed row fields are empty, so the row is omitted from the request. */
export function participantRowBlank(row: ParticipantDraft): boolean {
  return row.name.trim() === '' && row.handle.trim() === ''
}

function rowHasContent(row: ParticipantDraft): boolean {
  return row.name !== '' || row.handle.trim() !== ''
}

/** True when a participant row can be submitted as typed; blank rows are valid. */
export function participantRowValid(row: ParticipantDraft): boolean {
  if (row.name === '' && row.handle.trim() === '') return true
  const name = row.name.trim()
  if (name.length < 1 || name.length > NAME_MAX) return false
  const handle = row.handle.trim()
  return handle === '' || HANDLE_RE.test(handle)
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

function participantInput(row: ParticipantDraft): RoomParticipantInput {
  const handle = row.handle.trim()
  return {
    name: row.name.trim(),
    ...(handle ? { handle } : {}),
    adapterId: ADAPTER_ID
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
  rows: ParticipantDraft[]
): CreateRoomInput {
  const trimmedFolder = folder.trim()
  return {
    name: name.trim(),
    profileId,
    ...(trimmedFolder ? { projectFolder: trimmedFolder } : {}),
    participants: rows.filter((row) => !participantRowBlank(row)).map(participantInput)
  }
}
