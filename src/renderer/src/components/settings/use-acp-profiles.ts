import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'
import { label } from '../../../../shared/labels'
import type { AcpProfile } from '../../../../shared/harness'
import { messageOf } from '@/stores/store-utils'
import {
  acpDraftFromProfile,
  applyAcpDraft,
  blankAcpDraft,
  type AcpDraftErrors,
  type AcpProfileDraft
} from './acp-profiles-model'
import { useRetryFocus } from './retry-focus'

/** Open editor state for one ACP profile draft. */
export interface AcpEditorState {
  openId: number
  editingId: string | null
  draft: AcpProfileDraft
  errors: AcpDraftErrors
}

type FocusRequest = { kind: 'add' } | { kind: 'row'; id: string }

/** Load effective ACP profiles on mount, with pending state and Retry focus. */
export function useAcpProfileLoad(): {
  loading: boolean
  loadError: string | null
  baseline: AcpProfile[]
  profiles: AcpProfile[]
  setBaseline: Dispatch<SetStateAction<AcpProfile[]>>
  setProfiles: Dispatch<SetStateAction<AcpProfile[]>>
  statusRef: RefObject<HTMLDivElement | null>
  retryRef: RefObject<HTMLButtonElement | null>
  activateRetry: () => void
} {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [baseline, setBaseline] = useState<AcpProfile[]>([])
  const [profiles, setProfiles] = useState<AcpProfile[]>([])
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    void window.api.getAcpProfiles().then(
      (list) => {
        if (!active) return
        setBaseline(list)
        setProfiles(list)
        setLoadError(null)
        setLoading(false)
      },
      (error) => {
        if (!active) return
        setLoadError(messageOf(error))
        setLoading(false)
      }
    )
    return () => {
      active = false
    }
  }, [attempt])

  const retry = (): void => {
    if (loading) return
    setLoading(true)
    setLoadError(null)
    setAttempt((value) => value + 1)
  }

  const showRetry = loadError !== null && !loading
  const { statusRef, retryRef, activateRetry } = useRetryFocus(loading, showRetry, retry)
  return {
    loading,
    loadError,
    baseline,
    profiles,
    setBaseline,
    setProfiles,
    statusRef,
    retryRef,
    activateRetry
  }
}

function useAcpFocus(
  openId: number,
  editorOpen: boolean,
  profiles: AcpProfile[]
): {
  nameInputRef: RefObject<HTMLInputElement | null>
  addButtonRef: RefObject<HTMLButtonElement | null>
  requestFocus: (request: FocusRequest) => void
  registerRowAction: (id: string) => (node: HTMLButtonElement | null) => void
} {
  const nameInputRef = useRef<HTMLInputElement>(null)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const rowActionRefs = useRef(new Map<string, HTMLButtonElement | null>())
  const requestRef = useRef<FocusRequest | null>(null)

  useEffect(() => {
    if (openId === 0) return
    nameInputRef.current?.focus()
  }, [openId])

  useEffect(() => {
    const request = requestRef.current
    if (!request || editorOpen) return
    requestRef.current = null
    if (request.kind === 'row') {
      const target = rowActionRefs.current.get(request.id)
      if (target) {
        target.focus()
        return
      }
    }
    addButtonRef.current?.focus()
  }, [editorOpen, profiles])

  return {
    nameInputRef,
    addButtonRef,
    requestFocus: (request) => {
      requestRef.current = request
    },
    registerRowAction: (id) => (node) => {
      if (node) rowActionRefs.current.set(id, node)
      else rowActionRefs.current.delete(id)
    }
  }
}

/** Local edit state for one ACP profile at a time, with row and Add focus restore. */
export function useAcpEditor(
  profiles: AcpProfile[],
  setProfiles: Dispatch<SetStateAction<AcpProfile[]>>,
  clearSaveError: () => void
): {
  editor: AcpEditorState | null
  nameInputRef: RefObject<HTMLInputElement | null>
  addButtonRef: RefObject<HTMLButtonElement | null>
  registerRowAction: (id: string) => (node: HTMLButtonElement | null) => void
  openEditor: (profile: AcpProfile | null) => void
  changeDraft: (patch: Partial<AcpProfileDraft>) => void
  applyEditor: () => void
  cancelEdit: () => void
  removeProfile: (id: string) => void
} {
  const [editor, setEditor] = useState<AcpEditorState | null>(null)
  const openCounter = useRef(0)
  const focus = useAcpFocus(editor?.openId ?? 0, editor !== null, profiles)

  const openEditor = (profile: AcpProfile | null): void => {
    openCounter.current += 1
    setEditor({
      openId: openCounter.current,
      editingId: profile?.id ?? null,
      draft: profile ? acpDraftFromProfile(profile) : blankAcpDraft(),
      errors: {}
    })
  }

  const changeDraft = (patch: Partial<AcpProfileDraft>): void => {
    setEditor((current) => {
      if (!current) return current
      const errors = { ...current.errors }
      for (const key of Object.keys(patch) as Array<keyof AcpProfileDraft>) delete errors[key]
      return { ...current, draft: { ...current.draft, ...patch }, errors }
    })
  }

  const applyEditor = (): void => {
    if (!editor) return
    const result = applyAcpDraft(profiles, editor.draft, editor.editingId)
    if (!result.ok) {
      setEditor({ ...editor, errors: result.errors })
      return
    }
    focus.requestFocus({ kind: 'row', id: result.profile.id })
    setProfiles(result.profiles)
    setEditor(null)
    clearSaveError()
  }

  const cancelEdit = (): void => {
    const editingId = editor?.editingId ?? null
    focus.requestFocus(editingId !== null ? { kind: 'row', id: editingId } : { kind: 'add' })
    setEditor(null)
  }

  const removeProfile = (id: string): void => {
    // The row no longer exists after removal, so focus returns to Add.
    focus.requestFocus({ kind: 'add' })
    const next = profiles.filter((profile) => profile.id !== id)
    setProfiles(next)
    clearSaveError()
  }

  return {
    editor,
    nameInputRef: focus.nameInputRef,
    addButtonRef: focus.addButtonRef,
    registerRowAction: focus.registerRowAction,
    openEditor,
    changeDraft,
    applyEditor,
    cancelEdit,
    removeProfile
  }
}

/** Save or cancel the editable ACP profile list against the persisted baseline. */
export function useAcpSave(
  profiles: AcpProfile[],
  baseline: AcpProfile[],
  setBaseline: Dispatch<SetStateAction<AcpProfile[]>>,
  setProfiles: Dispatch<SetStateAction<AcpProfile[]>>,
  editorOpen: boolean,
  saveError: string | null,
  setSaveError: Dispatch<SetStateAction<string | null>>
): {
  saving: boolean
  saveError: string | null
  announcement: string
  save: () => Promise<void>
  cancelChanges: () => void
} {
  const [saving, setSaving] = useState(false)
  const [announcement, setAnnouncement] = useState('')

  const save = async (): Promise<void> => {
    if (saving || editorOpen) return
    setSaving(true)
    setSaveError(null)
    setAnnouncement('')
    try {
      const returned = await window.api.setAcpProfiles({ profiles })
      setBaseline(returned)
      setProfiles(returned)
      setAnnouncement(label('harnesses.acp.saved'))
    } catch (error) {
      setSaveError(messageOf(error))
    } finally {
      setSaving(false)
    }
  }

  const cancelChanges = (): void => {
    if (saving || editorOpen) return
    setProfiles(baseline)
    setSaveError(null)
  }

  return { saving, saveError, announcement, save, cancelChanges }
}
