import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'
import { label } from '../../../../shared/labels'
import {
  setRemoteProfileCredentialInputSchema,
  type RemoteProfile,
  type RemoteProfileCredentialState
} from '../../../../shared/harness'
import {
  applyRemoteDraft,
  blankRemoteDraft,
  firstErrorField,
  remoteDraftFromProfile,
  type RemoteDraftErrors,
  type RemoteDraftField,
  type RemoteProfileDraft,
  type RemoteProfileKind,
  type RemoteAuth
} from './remote-profiles-model'
import type { RemoteOperationGuard } from './remote-operation-guard'

/** Open editor state for one remote profile draft and its credential error. */
export interface RemoteEditorState {
  openId: number
  editingId: string | null
  draft: RemoteProfileDraft
  errors: RemoteDraftErrors
  credentialError: string | null
}

/** Local edit state and focus handoff for one remote profile at a time. */
export interface RemoteEditorApi {
  editor: RemoteEditorState | null
  setEditor: Dispatch<SetStateAction<RemoteEditorState | null>>
  addButtonRef: RefObject<HTMLButtonElement | null>
  registerRowAction: (id: string) => (node: HTMLButtonElement | null) => void
  openEditor: (profile: RemoteProfile | null) => void
  changeDraft: (patch: Partial<RemoteProfileDraft>) => void
  changeKind: (kind: RemoteProfileKind) => void
  changeAuth: (auth: RemoteAuth) => void
  applyEditor: () => RemoteDraftField | null
  cancelEdit: () => void
  removeProfile: (id: string) => void
}

/** Write-only credential operations for the open remote profile editor. */
export interface RemoteCredentialApi {
  /** Resolves true when the operation ran, so the mounted secret field can clear. */
  setCredential: (profileId: string, value: string) => Promise<boolean>
  /** Resolves true when the operation ran, so the mounted secret field can clear. */
  clearCredential: (profileId: string) => Promise<boolean>
  clearCredentialError: () => void
}

type FocusRequest = { kind: 'add' } | { kind: 'row'; id: string }

function clearedErrors(
  errors: RemoteDraftErrors,
  patch: Partial<RemoteProfileDraft>
): RemoteDraftErrors {
  const fields = (['name', 'id', 'baseUrl', 'cardPath'] as const).filter((field) => field in patch)
  if (fields.length === 0) return errors
  const next = { ...errors }
  for (const field of fields) delete next[field]
  return next
}

function withoutField(errors: RemoteDraftErrors, field: RemoteDraftField): RemoteDraftErrors {
  if (errors[field] === undefined) return errors
  const next = { ...errors }
  delete next[field]
  return next
}

function useRemoteDraftFields(
  setEditor: Dispatch<SetStateAction<RemoteEditorState | null>>
): Pick<RemoteEditorApi, 'changeDraft' | 'changeKind' | 'changeAuth'> {
  const changeDraft = (patch: Partial<RemoteProfileDraft>): void => {
    setEditor((current) =>
      current
        ? {
            ...current,
            draft: { ...current.draft, ...patch },
            errors: clearedErrors(current.errors, patch)
          }
        : current
    )
  }

  const changeKind = (kind: RemoteProfileKind): void => {
    setEditor((current) =>
      current
        ? {
            ...current,
            draft: { ...current.draft, kind, auth: 'none' },
            errors: withoutField(current.errors, 'cardPath')
          }
        : current
    )
  }

  const changeAuth = (auth: RemoteAuth): void => {
    setEditor((current) => (current ? { ...current, draft: { ...current.draft, auth } } : current))
  }

  return { changeDraft, changeKind, changeAuth }
}

function useRemoteFocus(
  statusRef: RefObject<HTMLDivElement | null>,
  editorOpen: boolean,
  profiles: RemoteProfile[]
): Pick<RemoteEditorApi, 'addButtonRef' | 'registerRowAction'> & {
  requestFocus: (request: FocusRequest) => void
} {
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const rowActionRefs = useRef(new Map<string, HTMLButtonElement | null>())
  const requestRef = useRef<FocusRequest | null>(null)

  useEffect(() => {
    const request = requestRef.current
    if (!request || editorOpen) return
    requestRef.current = null
    const row = request.kind === 'row' ? rowActionRefs.current.get(request.id) : null
    if (row) {
      row.focus()
      return
    }
    const add = addButtonRef.current
    if (add && !add.disabled) add.focus()
    else statusRef.current?.focus()
  }, [editorOpen, profiles, statusRef])

  return {
    addButtonRef,
    registerRowAction: (id) => (node) => {
      if (node) rowActionRefs.current.set(id, node)
      else rowActionRefs.current.delete(id)
    },
    requestFocus: (request) => {
      requestRef.current = request
    }
  }
}

/** Local edit state for one remote profile at a time, with row, Add and status focus restore. */
export function useRemoteEditor(
  profiles: RemoteProfile[],
  setProfiles: Dispatch<SetStateAction<RemoteProfile[]>>,
  statusRef: RefObject<HTMLDivElement | null>
): RemoteEditorApi {
  const [editor, setEditor] = useState<RemoteEditorState | null>(null)
  const openCounter = useRef(0)
  const { changeDraft, changeKind, changeAuth } = useRemoteDraftFields(setEditor)
  const { addButtonRef, registerRowAction, requestFocus } = useRemoteFocus(
    statusRef,
    editor !== null,
    profiles
  )

  const openEditor = (profile: RemoteProfile | null): void => {
    openCounter.current += 1
    setEditor({
      openId: openCounter.current,
      editingId: profile?.id ?? null,
      draft: profile ? remoteDraftFromProfile(profile) : blankRemoteDraft(),
      errors: {},
      credentialError: null
    })
  }

  const applyEditor = (): RemoteDraftField | null => {
    if (!editor) return null
    const result = applyRemoteDraft(profiles, editor.draft, editor.editingId)
    if (!result.ok) {
      setEditor({ ...editor, errors: result.errors })
      return firstErrorField(result.errors)
    }
    requestFocus({ kind: 'row', id: result.profile.id })
    setProfiles(result.profiles)
    setEditor(null)
    return null
  }

  const cancelEdit = (): void => {
    const editingId = editor?.editingId ?? null
    requestFocus(editingId !== null ? { kind: 'row', id: editingId } : { kind: 'add' })
    setEditor(null)
  }

  const removeProfile = (id: string): void => {
    requestFocus({ kind: 'add' })
    setProfiles(profiles.filter((profile) => profile.id !== id))
  }

  return {
    editor,
    setEditor,
    addButtonRef,
    registerRowAction,
    openEditor,
    changeDraft,
    changeKind,
    changeAuth,
    applyEditor,
    cancelEdit,
    removeProfile
  }
}

interface CredentialSettle {
  onCredential: (profileId: string, state: RemoteProfileCredentialState) => void
  onAnnounce: (message: string) => void
  onFailed: () => void
}

/** Immediate set and clear operations for one saved remote profile's credential. */
export function useRemoteCredentialOp(
  openId: number,
  guard: RemoteOperationGuard,
  setEditor: Dispatch<SetStateAction<RemoteEditorState | null>>,
  settle: CredentialSettle
): RemoteCredentialApi {
  const updateEditor = (update: (current: RemoteEditorState) => RemoteEditorState): void => {
    setEditor((current) => (current && current.openId === openId ? update(current) : current))
  }

  const clearCredentialError = (): void => {
    updateEditor((current) =>
      current.credentialError === null ? current : { ...current, credentialError: null }
    )
  }

  const setCredentialError = (message: string): void => {
    updateEditor((current) =>
      current.credentialError === message ? current : { ...current, credentialError: message }
    )
  }

  const write = async (profileId: string, value: string | null): Promise<boolean> => {
    const token = guard.begin(value === null ? 'clear' : 'set')
    if (token === null) return false
    settle.onAnnounce('')
    try {
      const state = await window.api.setRemoteProfileCredential({ profileId, value })
      if (!guard.isCurrent(token)) return false
      settle.onCredential(profileId, state)
      clearCredentialError()
      settle.onAnnounce(
        label(
          value === null ? 'harnesses.remote.credentialCleared' : 'harnesses.remote.credentialSet'
        )
      )
      return true
    } catch {
      if (!guard.isCurrent(token)) return false
      setCredentialError(label('harnesses.remote.credentialError'))
      settle.onFailed()
      return true
    } finally {
      guard.end(token)
    }
  }

  const setCredential = (profileId: string, value: string): Promise<boolean> => {
    if (guard.isBusy()) return Promise.resolve(false)
    const parsed = setRemoteProfileCredentialInputSchema.safeParse({ profileId, value })
    if (!parsed.success) {
      setCredentialError(label('harnesses.remote.credentialInvalid'))
      return Promise.resolve(true)
    }
    return write(profileId, parsed.data.value)
  }

  const clearCredential = (profileId: string): Promise<boolean> => write(profileId, null)

  return { setCredential, clearCredential, clearCredentialError }
}
