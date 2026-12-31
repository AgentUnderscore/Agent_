import { useEffect, useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { Project } from '../../../../shared/project-types'
import { useProjectStore } from '@/stores/project-store'
import { TEMP_FOLDER, browsedFolder, selectFolderValue } from './room-create-folder-model'

/** Project list state and folder browsing actions for the room create folder field. */
export interface RoomFolderPicker {
  projects: Project[]
  listLoading: boolean
  listError: string | null
  browsing: boolean
  browseError: string | null
  clearBrowseError: () => void
  retry: () => void
  browse: () => Promise<void>
  choose: (value: string) => void
}

/**
 * Load the project list when the room dialog opens, browse for an unregistered
 * folder, and map selector values back to folder paths.
 */
export function useRoomFolderPicker(
  open: boolean,
  blocked: boolean,
  selectFolder: (choice: string, folder: string) => void
): RoomFolderPicker {
  const projects = useProjectStore((state) => state.projects)
  const listLoading = useProjectStore((state) => state.listLoading)
  const listError = useProjectStore((state) => state.listError)
  const load = useProjectStore((state) => state.load)
  const [browsing, setBrowsing] = useState(false)
  const [browseError, setBrowseError] = useState<string | null>(null)
  const inFlight = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const browse = async (): Promise<void> => {
    if (inFlight.current || blocked) return
    inFlight.current = true
    setBrowsing(true)
    setBrowseError(null)
    try {
      const chosen = await window.api.chooseWorkspaceFolder()
      if (!mounted.current) return
      if (chosen) {
        const next = browsedFolder(chosen, useProjectStore.getState().projects)
        selectFolder(next.choice, next.folder)
      }
    } catch {
      if (mounted.current) setBrowseError(label('rooms.create.browseFolderError'))
    } finally {
      inFlight.current = false
      if (mounted.current) setBrowsing(false)
    }
  }

  const choose = (value: string): void => {
    if (value === TEMP_FOLDER || blocked) return
    const next = selectFolderValue(value, projects)
    if (next) selectFolder(next.choice, next.folder)
  }

  return {
    projects,
    listLoading,
    listError,
    browsing,
    browseError,
    clearBrowseError: () => setBrowseError(null),
    retry: () => {
      void load()
    },
    browse,
    choose
  }
}
