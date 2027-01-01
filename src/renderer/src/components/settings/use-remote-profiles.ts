import { useEffect, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { label } from '../../../../shared/labels'
import type { RemoteProfile, RemoteProfileCredentialState } from '../../../../shared/harness'
import { messageOf } from '@/stores/store-utils'
import {
  useRemoteOperationGuard,
  type RemoteOperation,
  type RemoteOperationGuard
} from './remote-operation-guard'
import {
  draftDiffersFromSaved,
  droppedCredentialIds,
  sameRemoteProfiles
} from './remote-profiles-model'
import { useSettingsLoadState } from './settings-load-state'
import {
  useRemoteCredentialOp,
  useRemoteEditor,
  type RemoteEditorApi,
  type RemoteEditorState
} from './use-remote-editor'

/** Per-profile credential presence by saved profile id. */
export type RemoteCredentials = Record<string, RemoteProfileCredentialState>

/** Focus targets the remote participants section passes straight to its nodes. */
export interface RemoteParticipantsRefs {
  statusRef: RefObject<HTMLDivElement | null>
  retryRef: RefObject<HTMLButtonElement | null>
  addButtonRef: RefObject<HTMLButtonElement | null>
}

/** Everything the remote participants section renders and dispatches. */
export type RemoteParticipantsController = Omit<RemoteEditorApi, 'setEditor' | 'addButtonRef'> & {
  loading: boolean
  loadError: string | null
  activateRetry: () => void
  baseline: RemoteProfile[]
  profiles: RemoteProfile[]
  credentials: RemoteCredentials
  dirty: boolean
  droppedIds: string[]
  identityLocked: boolean
  credentialReady: boolean
  credentialPending: 'set' | 'clear' | null
  setCredential: (profileId: string, value: string) => Promise<boolean>
  clearCredential: (profileId: string) => Promise<boolean>
  saving: boolean
  refreshing: boolean
  announcement: string
  saveUncertain: boolean
  refreshError: boolean
  reconciled: boolean
  credentialStale: boolean
  save: () => Promise<void>
  cancelChanges: () => void
  refresh: () => Promise<void>
}

interface RemoteListDeps {
  baseline: RemoteProfile[]
  dirty: boolean
  editorOpen: boolean
  guard: RemoteOperationGuard
  setBaseline: Dispatch<SetStateAction<RemoteProfile[]>>
  setProfiles: Dispatch<SetStateAction<RemoteProfile[]>>
  setCredentials: Dispatch<SetStateAction<RemoteCredentials>>
}

interface RemoteSaveDeps {
  profiles: RemoteProfile[]
  dirty: boolean
  editorOpen: boolean
  guard: RemoteOperationGuard
  setBaseline: Dispatch<SetStateAction<RemoteProfile[]>>
  setProfiles: Dispatch<SetStateAction<RemoteProfile[]>>
  reloadCredentials: (token: number) => Promise<void>
}

interface RemoteLoadApi {
  loading: boolean
  loadError: string | null
  baseline: RemoteProfile[]
  profiles: RemoteProfile[]
  credentials: RemoteCredentials
  setBaseline: Dispatch<SetStateAction<RemoteProfile[]>>
  setProfiles: Dispatch<SetStateAction<RemoteProfile[]>>
  setCredentials: Dispatch<SetStateAction<RemoteCredentials>>
  statusRef: RefObject<HTMLDivElement | null>
  retryRef: RefObject<HTMLButtonElement | null>
  activateRetry: () => void
}

function useRemoteProfileLoad(): RemoteLoadApi {
  const [baseline, setBaseline] = useState<RemoteProfile[]>([])
  const [profiles, setProfiles] = useState<RemoteProfile[]>([])
  const [credentials, setCredentials] = useState<RemoteCredentials>({})
  const loadState = useSettingsLoadState()
  const { attempt, setLoading, setLoadError } = loadState

  useEffect(() => {
    let active = true
    const load = async (): Promise<void> => {
      try {
        const state = await window.api.getRemoteProfiles()
        if (!active) return
        setBaseline(state.profiles)
        setProfiles(state.profiles)
        setCredentials(state.credentials)
        setLoadError(null)
      } catch (error) {
        if (!active) return
        setLoadError(messageOf(error))
      }
      if (active) setLoading(false)
    }
    void load()
    return () => {
      active = false
    }
  }, [attempt, setLoading, setLoadError])

  return { ...loadState, baseline, profiles, credentials, setBaseline, setProfiles, setCredentials }
}

function useRemoteRefresh(deps: RemoteListDeps): {
  refreshing: boolean
  refreshError: boolean
  reconciled: boolean
  credentialStale: boolean
  markCredentialStale: () => void
  clearCredentialStale: () => void
  clearReconciled: () => void
  clearAfterSave: () => void
  reloadCredentials: (token: number) => Promise<void>
  refresh: () => Promise<boolean>
} {
  const [refreshError, setRefreshError] = useState(false)
  const [reconciled, setReconciled] = useState(false)
  const [credentialStale, setCredentialStale] = useState(false)
  const refreshing = deps.guard.pending === 'refresh'

  const reloadCredentials = async (token: number): Promise<void> => {
    try {
      const state = await window.api.getRemoteProfiles()
      if (!deps.guard.isCurrent(token)) return
      deps.setCredentials(state.credentials)
      setRefreshError(false)
    } catch {
      if (!deps.guard.isCurrent(token)) return
      deps.setCredentials({})
      setRefreshError(true)
    }
  }

  const refresh = async (): Promise<boolean> => {
    if (deps.editorOpen) return false
    const token = deps.guard.begin('refresh')
    if (token === null) return false
    try {
      const state = await window.api.getRemoteProfiles()
      if (!deps.guard.isCurrent(token)) return false
      deps.setBaseline(state.profiles)
      deps.setCredentials(state.credentials)
      if (!deps.dirty) deps.setProfiles(state.profiles)
      setReconciled(deps.dirty)
      setRefreshError(false)
      setCredentialStale(false)
      return true
    } catch {
      if (!deps.guard.isCurrent(token)) return false
      setRefreshError(true)
      return false
    } finally {
      deps.guard.end(token)
    }
  }

  return {
    refreshing,
    refreshError,
    reconciled,
    credentialStale,
    markCredentialStale: () => setCredentialStale(true),
    clearCredentialStale: () => setCredentialStale(false),
    clearReconciled: () => setReconciled(false),
    clearAfterSave: () => {
      setReconciled(false)
      setCredentialStale(false)
    },
    reloadCredentials,
    refresh
  }
}

function useRemoteSave(deps: RemoteSaveDeps): {
  saving: boolean
  saveUncertain: boolean
  announcement: string
  setAnnouncement: (message: string) => void
  clearUncertain: () => void
  save: () => Promise<boolean>
} {
  const [saveUncertain, setSaveUncertain] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const saving = deps.guard.pending === 'save'

  const save = async (): Promise<boolean> => {
    if (deps.editorOpen || !deps.dirty || saveUncertain) return false
    const token = deps.guard.begin('save')
    if (token === null) return false
    setAnnouncement('')
    try {
      const returned = await window.api.setRemoteProfiles({ profiles: deps.profiles })
      if (!deps.guard.isCurrent(token)) return false
      deps.setBaseline(returned)
      deps.setProfiles(returned)
      setSaveUncertain(false)
      setAnnouncement(label('harnesses.remote.saved'))
      await deps.reloadCredentials(token)
      return deps.guard.isCurrent(token)
    } catch {
      if (!deps.guard.isCurrent(token)) return false
      setSaveUncertain(true)
      return false
    } finally {
      deps.guard.end(token)
    }
  }

  return {
    saving,
    saveUncertain,
    announcement,
    setAnnouncement,
    clearUncertain: () => setSaveUncertain(false),
    save
  }
}

function savedProfileOf(
  editor: RemoteEditorState | null,
  baseline: RemoteProfile[]
): RemoteProfile | undefined {
  if (editor === null || editor.editingId === null) return undefined
  return baseline.find(
    (profile) => profile.id === editor.editingId && profile.kind === editor.draft.kind
  )
}

function credentialPendingOf(pending: RemoteOperation | null): 'set' | 'clear' | null {
  return pending === 'set' || pending === 'clear' ? pending : null
}

/**
 * Load, edit, save and reconcile the remote participant profile list. The
 * returned refs are separate from the render state so callers destructure them
 * before passing the rest to child views.
 */
export function useRemoteParticipants(): RemoteParticipantsController & RemoteParticipantsRefs {
  const load = useRemoteProfileLoad()
  const { baseline, profiles, credentials, setBaseline, setProfiles, setCredentials } = load
  const dirty = !sameRemoteProfiles(profiles, baseline)
  const guard = useRemoteOperationGuard()
  const editorApi = useRemoteEditor(profiles, setProfiles, load.statusRef)
  const editorOpen = editorApi.editor !== null
  const refreshApi = useRemoteRefresh({
    baseline,
    dirty,
    editorOpen,
    guard,
    setBaseline,
    setProfiles,
    setCredentials
  })
  const saveApi = useRemoteSave({
    profiles,
    dirty,
    editorOpen,
    guard,
    setBaseline,
    setProfiles,
    reloadCredentials: refreshApi.reloadCredentials
  })
  const credentialApi = useRemoteCredentialOp(
    editorApi.editor?.openId ?? 0,
    guard,
    editorApi.setEditor,
    {
      onCredential: (profileId, state) => {
        setCredentials((current) => ({ ...current, [profileId]: state }))
        refreshApi.clearCredentialStale()
      },
      onAnnounce: saveApi.setAnnouncement,
      onFailed: refreshApi.markCredentialStale
    }
  )
  const credentialPending = credentialPendingOf(guard.pending)
  const saved = savedProfileOf(editorApi.editor, baseline)
  const refresh = async (): Promise<void> => {
    if (!(await refreshApi.refresh())) return
    saveApi.clearUncertain()
    credentialApi.clearCredentialError()
  }
  const save = async (): Promise<void> => {
    if (await saveApi.save()) refreshApi.clearAfterSave()
  }
  const cancelChanges = (): void => {
    if (editorOpen || guard.isBusy()) return
    setProfiles(baseline)
    refreshApi.clearReconciled()
  }
  const credentialReady =
    editorApi.editor !== null &&
    saved !== undefined &&
    !draftDiffersFromSaved(editorApi.editor.draft, saved) &&
    !dirty &&
    !saveApi.saveUncertain
  return {
    ...load,
    ...editorApi,
    ...refreshApi,
    ...saveApi,
    ...credentialApi,
    credentialPending,
    dirty,
    droppedIds: dirty ? droppedCredentialIds(baseline, profiles, credentials) : [],
    identityLocked: saved !== undefined,
    credentialReady,
    save,
    cancelChanges,
    refresh
  }
}
