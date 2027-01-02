import { useEffect, useRef } from 'react'
import { useRoomsStore } from '@/stores/rooms-store'
import type { CreateForm } from './room-create-model'
import type { RoomFolderPicker } from './use-room-folder-picker'

/** Handoff controls the close-reset path must clear. */
export interface CloseResetHandoff {
  reset: () => void
}

/** Reset form state when the parent closes the dialog, skipping an internal close that already reset. */
function useParentCloseReset(open: boolean, reset: () => void): { markHandled: () => void } {
  const wasOpen = useRef(open)
  const handled = useRef(false)
  const resetRef = useRef(reset)
  useEffect(() => {
    resetRef.current = reset
  })
  useEffect(() => {
    if (wasOpen.current && !open && !handled.current) resetRef.current()
    if (open) handled.current = false
    wasOpen.current = open
  }, [open])
  return {
    markHandled: () => {
      handled.current = true
    }
  }
}

/** Draft lifecycle: reset on close (internal or parent-driven) and the dialog's change handler. */
export function useRoomCreateLifecycle({
  open,
  onOpenChange,
  form,
  picker,
  handoff
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  form: CreateForm
  picker: RoomFolderPicker
  handoff: CloseResetHandoff
}): { change: (next: boolean) => void } {
  const resetState = (): void => {
    handoff.reset()
    picker.clearBrowseError()
    form.reset()
  }
  const parentClose = useParentCloseReset(open, resetState)
  const change = (next: boolean): void => {
    if (!next && (useRoomsStore.getState().createPending || picker.browsing)) return
    if (!next) {
      resetState()
      parentClose.markHandled()
    }
    onOpenChange(next)
  }
  return { change }
}
