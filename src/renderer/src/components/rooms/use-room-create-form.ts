import { useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { RoomProfile } from '../../../../shared/harness/room'
import {
  MAX_PARTICIPANTS,
  NAME_MAX,
  blankParticipantDraft,
  buildRoomInput,
  participantRowValid,
  type CreateForm
} from './room-create-model'
import { NO_FOLDER } from './room-create-folder-model'
import { folderValidation, profileRequiresFolder } from './room-create-validation'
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

/** Participant rows for one room draft: add, remove, patch and blur. */
function useParticipantRows(): {
  rows: ParticipantDraft[]
  addRow: () => void
  removeRow: (key: number) => void
  updateRow: (key: number, patch: ParticipantPatch) => void
  blurRow: (key: number) => void
  reset: () => void
} {
  const nextKey = useRef(1)
  const [rows, setRows] = useState<ParticipantDraft[]>(() => [blankParticipantDraft(0)])

  return {
    rows,
    addRow: () => {
      if (rows.length >= MAX_PARTICIPANTS) return
      nextKey.current += 1
      setRows((current) => [...current, blankParticipantDraft(nextKey.current)])
    },
    removeRow: (key) => {
      setRows((current) => current.filter((row) => row.key !== key))
    },
    updateRow: (key, patch) => {
      setRows((current) => current.map((row) => (row.key === key ? applyPatch(row, patch) : row)))
    },
    blurRow: (key) => {
      setRows((current) =>
        current.map((row) => (row.key === key ? { ...row, nameBlurred: true } : row))
      )
    },
    reset: () => {
      nextKey.current += 1
      setRows([blankParticipantDraft(nextKey.current)])
    }
  }
}

/** Manage the room create form fields, touched state and validation. */
export function useCreateForm(profiles: RoomProfile[], catalog: RoomAdapterCatalog): CreateForm {
  const participants = useParticipantRows()
  const firstProfile = profiles[0]?.id ?? ''
  const [name, setName] = useState('')
  const [nameBlurred, setNameBlurred] = useState(false)
  const [profileId, setProfileId] = useState(() => firstProfile)
  const [folder, setFolder] = useState('')
  const [folderChoice, setFolderChoice] = useState(NO_FOLDER)
  const [folderTouched, setFolderTouched] = useState(false)
  const [attempted, setAttempted] = useState(false)

  const reset = (): void => {
    setName('')
    setNameBlurred(false)
    setProfileId(firstProfile)
    setFolder('')
    setFolderChoice(NO_FOLDER)
    setFolderTouched(false)
    participants.reset()
    setAttempted(false)
  }

  const selectFolder = (choice: string, path: string): void => {
    setFolderChoice(choice)
    setFolder(path)
    if (path.trim() === '') setFolderTouched(true)
  }

  const trimmedName = name.trim()
  const selectedProfile = profiles.find((profile) => profile.id === profileId)
  const folderRequired = profileRequiresFolder(selectedProfile)
  const folderCheck = folderValidation(folder, folderRequired, folderTouched, attempted)
  const nameValid = trimmedName.length >= 1 && trimmedName.length <= NAME_MAX
  const nameError =
    trimmedName.length > NAME_MAX
      ? label('rooms.create.nameTooLong')
      : trimmedName.length === 0 && (nameBlurred || attempted || name !== '')
        ? label('rooms.create.nameRequired')
        : null
  const profileValid = selectedProfile !== undefined
  const rows = participants.rows
  const rowsValid = rows.every((row) => participantRowValid(row, catalog))

  return {
    name,
    setName,
    nameError,
    blurName: () => setNameBlurred(true),
    profileId,
    setProfileId,
    folder,
    folderChoice,
    selectFolder,
    folderError: folderCheck.error,
    folderRequired,
    rows,
    addRow: participants.addRow,
    removeRow: participants.removeRow,
    updateRow: participants.updateRow,
    blurRow: participants.blurRow,
    attempted,
    markAttempted: () => setAttempted(true),
    valid:
      nameValid &&
      !folderCheck.missing &&
      folderCheck.error === null &&
      profileValid &&
      rowsValid,
    input: () => buildRoomInput(name, profileId, folder, rows, catalog),
    reset
  }
}
