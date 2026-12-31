import { useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { RoomProfile } from '../../../../shared/harness/room'
import {
  FOLDER_MAX,
  MAX_PARTICIPANTS,
  NAME_MAX,
  blankParticipantDraft,
  buildRoomInput,
  participantRowValid,
  type CreateForm
} from './room-create-model'
import type {
  ParticipantDraft,
  ParticipantPatch,
  RoomAdapterCatalog
} from './room-participant-options'

function applyPatch(row: ParticipantDraft, patch: ParticipantPatch): ParticipantDraft {
  if ('adapterId' in patch) {
    return { ...row, ...patch, mode: '', model: '', reasoningEffort: '', fastMode: false }
  }
  if ('model' in patch) {
    return { ...row, ...patch, reasoningEffort: '', fastMode: false }
  }
  return { ...row, ...patch }
}

/** Manage the room create form fields, touched state and validation. */
export function useCreateForm(profiles: RoomProfile[], catalog: RoomAdapterCatalog): CreateForm {
  const nextKey = useRef(1)
  const firstProfile = profiles[0]?.id ?? ''
  const [name, setName] = useState('')
  const [nameBlurred, setNameBlurred] = useState(false)
  const [profileId, setProfileId] = useState(() => firstProfile)
  const [folder, setFolder] = useState('')
  const [rows, setRows] = useState<ParticipantDraft[]>(() => [blankParticipantDraft(0)])
  const [attempted, setAttempted] = useState(false)

  const reset = (): void => {
    nextKey.current += 1
    setName('')
    setNameBlurred(false)
    setProfileId(firstProfile)
    setFolder('')
    setRows([blankParticipantDraft(nextKey.current)])
    setAttempted(false)
  }

  const addRow = (): void => {
    if (rows.length >= MAX_PARTICIPANTS) return
    nextKey.current += 1
    setRows((current) => [...current, blankParticipantDraft(nextKey.current)])
  }

  const removeRow = (key: number): void => {
    setRows((current) => current.filter((row) => row.key !== key))
  }

  const updateRow = (key: number, patch: ParticipantPatch): void => {
    setRows((current) => current.map((row) => (row.key === key ? applyPatch(row, patch) : row)))
  }

  const blurRow = (key: number): void => {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, nameBlurred: true } : row))
    )
  }

  const trimmedName = name.trim()
  const trimmedFolder = folder.trim()
  const nameValid = trimmedName.length >= 1 && trimmedName.length <= NAME_MAX
  const nameError =
    trimmedName.length > NAME_MAX
      ? label('rooms.create.nameTooLong')
      : trimmedName.length === 0 && (nameBlurred || attempted || name !== '')
        ? label('rooms.create.nameRequired')
        : null
  const folderError = trimmedFolder.length > FOLDER_MAX ? label('rooms.create.folderTooLong') : null
  const profileValid = profiles.some((profile) => profile.id === profileId)
  const rowsValid = rows.every((row) => participantRowValid(row, catalog))

  return {
    name,
    setName,
    nameError,
    blurName: () => setNameBlurred(true),
    profileId,
    setProfileId,
    folder,
    setFolder,
    folderError,
    rows,
    addRow,
    removeRow,
    updateRow,
    blurRow,
    attempted,
    markAttempted: () => setAttempted(true),
    valid: nameValid && trimmedFolder.length <= FOLDER_MAX && profileValid && rowsValid,
    input: () => buildRoomInput(name, profileId, folder, rows, catalog),
    reset
  }
}
