import { label } from '../../../../shared/labels'
import type { RoomProfile } from '../../../../shared/harness/room'

/** Maximum trimmed project folder path length. */
export const FOLDER_MAX = 1000

/** True when the selected profile requires a project folder for its workspaces. */
export function profileRequiresFolder(profile: RoomProfile | undefined): boolean {
  return profile?.workspace.provider === 'worktree'
}

/** Localized folder error and missing-required state for the folder field. */
export function folderValidation(
  folder: string,
  folderRequired: boolean,
  touched: boolean,
  attempted: boolean
): { error: string | null; missing: boolean } {
  const trimmed = folder.trim()
  if (trimmed.length > FOLDER_MAX) {
    return { error: label('rooms.create.folderTooLong'), missing: false }
  }
  const missing = folderRequired && trimmed.length === 0
  const error = missing && (touched || attempted) ? label('rooms.create.folderRequired') : null
  return { error, missing }
}
