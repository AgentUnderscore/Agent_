import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'
import { useAppStore } from '@/stores/app-store'
import {
  generateA2aToken,
  safeA2aErrorDetail,
  type A2aDraftErrors,
  type A2aExposureDraft,
  type A2aSettingsDraft,
  type A2aTargetOption
} from './a2a-server-model'
import {
  EMPTY_ERRORS,
  loadedFromState,
  updateDraft,
  type A2aLoaded,
  type CopySource,
  type DraftActionDeps,
  type FocusTarget
} from './a2a-server-state'
import {
  createExposureListActions,
  createExposureRowActions,
  useA2aCopy,
  useA2aRefresh,
  useA2aSave
} from './use-a2a-actions'
import { useSettingsLoadState } from './settings-load-state'

interface A2aServerController {
  baseId: string
  loading: boolean
  loadError: string | null
  targetsError: string | null
  loaded: A2aLoaded | null
  retry: () => void
  statusRef: RefObject<HTMLDivElement | null>
  retryRef: RefObject<HTMLButtonElement | null>
  activateRetry: () => void
  addButtonRef: RefObject<HTMLButtonElement | null>
  errors: A2aDraftErrors
  agents: A2aTargetOption[]
  teams: A2aTargetOption[]
  changeEnabled: (enabled: boolean) => void
  changeMode: (mode: A2aSettingsDraft['mode']) => void
  changeToken: (token: string) => void
  generateToken: () => void
  clearStoredToken: () => void
  addExposure: () => void
  changeExposureKind: (key: string, kind: A2aExposureDraft['kind']) => void
  changeExposureTarget: (key: string, targetId: string) => void
  changeExposureId: (key: string, id: string) => void
  removeExposure: (key: string) => void
  saving: boolean
  discarding: boolean
  saveError: string | null
  announcement: string
  setAnnouncement: Dispatch<SetStateAction<string>>
  save: () => Promise<void>
  discardChanges: () => Promise<void>
  refreshing: boolean
  refreshError: string | null
  refresh: () => Promise<void>
  copyError: CopySource | null
  copyText: (text: string, source: CopySource) => void
  copyStoredToken: () => void
}

function useA2aAlive(): RefObject<boolean> {
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  return alive
}

function useA2aLoad(): {
  loading: boolean
  loadError: string | null
  targetsError: string | null
  targetsStale: boolean
  teams: A2aTargetOption[]
  setTeams: Dispatch<SetStateAction<A2aTargetOption[]>>
  setTargetsError: Dispatch<SetStateAction<string | null>>
  setTargetsStale: Dispatch<SetStateAction<boolean>>
  loaded: A2aLoaded | null
  setLoaded: Dispatch<SetStateAction<A2aLoaded | null>>
  retry: () => void
  statusRef: RefObject<HTMLDivElement | null>
  retryRef: RefObject<HTMLButtonElement | null>
  activateRetry: () => void
} {
  const [targetsError, setTargetsError] = useState<string | null>(null)
  const [targetsStale, setTargetsStale] = useState(false)
  const [teams, setTeams] = useState<A2aTargetOption[]>([])
  const [loaded, setLoaded] = useState<A2aLoaded | null>(null)
  const {
    loading,
    loadError,
    attempt,
    setLoading,
    setLoadError,
    retry,
    statusRef,
    retryRef,
    activateRetry
  } = useSettingsLoadState({
    showRetryExtra: loaded === null && targetsError !== null,
    onRetry: () => {
      setTargetsError(null)
      setTargetsStale(false)
    }
  })

  useEffect(() => {
    let active = true
    const run = async (): Promise<void> => {
      const [stateResult, teamsResult] = await Promise.allSettled([
        window.api.getA2aState(),
        window.api.listTeams()
      ])
      if (!active) return
      const nextLoadError =
        stateResult.status === 'rejected' ? safeA2aErrorDetail(stateResult.reason) : null
      const nextTargetsError =
        teamsResult.status === 'rejected' ? safeA2aErrorDetail(teamsResult.reason) : null
      setTeams(
        teamsResult.status === 'fulfilled'
          ? teamsResult.value.map((team) => ({ id: team.id, name: team.name }))
          : []
      )
      if (stateResult.status === 'fulfilled' && teamsResult.status === 'fulfilled') {
        setLoaded(loadedFromState(stateResult.value, 1))
      } else {
        setLoaded(null)
      }
      setLoadError(nextLoadError)
      setTargetsError(nextTargetsError)
      if (teamsResult.status === 'fulfilled') setTargetsStale(false)
      setLoading(false)
    }
    void run()
    return () => {
      active = false
    }
  }, [attempt, setLoading, setLoadError])

  return {
    loading,
    loadError,
    targetsError,
    targetsStale,
    teams,
    setTeams,
    setTargetsError,
    setTargetsStale,
    loaded,
    setLoaded,
    retry,
    statusRef,
    retryRef,
    activateRetry
  }
}

function focusElementFor(
  target: FocusTarget,
  baseId: string,
  addButton: HTMLButtonElement | null
): HTMLElement | null {
  if (target.kind === 'add' || target.kind === 'limit') return addButton
  if (target.kind === 'token') return document.getElementById(`${baseId}-token`)
  return document.getElementById(`${baseId}-${target.key}-${target.field}`)
}

function useA2aFocus(baseId: string): {
  addButtonRef: RefObject<HTMLButtonElement | null>
  requestFocus: (target: FocusTarget) => void
} {
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const targetRef = useRef<FocusTarget | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const target = targetRef.current
    if (!target) return
    targetRef.current = null
    focusElementFor(target, baseId, addButtonRef.current)?.focus()
  }, [tick, baseId])
  const requestFocus = (target: FocusTarget): void => {
    targetRef.current = target
    setTick((value) => value + 1)
  }
  return { addButtonRef, requestFocus }
}

function clearTokenError(errors: A2aDraftErrors): A2aDraftErrors {
  return errors.token === undefined ? errors : { ...errors, token: undefined }
}

function createServerFieldActions({ setLoaded, setErrors }: DraftActionDeps): {
  changeEnabled: (enabled: boolean) => void
  changeMode: (mode: A2aSettingsDraft['mode']) => void
  changeToken: (token: string) => void
  generateToken: () => void
  clearStoredToken: () => void
} {
  return {
    changeEnabled: (enabled) => updateDraft(setLoaded, (draft) => ({ ...draft, enabled })),
    changeMode: (mode) => {
      updateDraft(setLoaded, (draft) => ({ ...draft, mode }))
      setErrors(clearTokenError)
    },
    changeToken: (token) => {
      updateDraft(setLoaded, (draft) => ({ ...draft, token, clearToken: false }))
      setErrors(clearTokenError)
    },
    generateToken: () => {
      const token = generateA2aToken()
      updateDraft(setLoaded, (draft) => ({ ...draft, token, clearToken: false }))
      setErrors(clearTokenError)
    },
    clearStoredToken: () => {
      updateDraft(setLoaded, (draft) => ({ ...draft, token: '', clearToken: true }))
      setErrors(clearTokenError)
    }
  }
}

/** When to use: wiring A2A server settings load, draft edits, validation, save, refresh and copy actions. */
export function useA2aServer(): A2aServerController {
  const baseId = useId()
  const alive = useA2aAlive()
  const load = useA2aLoad()
  const { addButtonRef, requestFocus } = useA2aFocus(baseId)
  const [errors, setErrors] = useState<A2aDraftErrors>(EMPTY_ERRORS)
  const bots = useAppStore((state) => state.bots)
  const agents = bots.map((bot) => ({ id: bot.id, name: bot.name }))
  const deps: DraftActionDeps = {
    loaded: load.loaded,
    setLoaded: load.setLoaded,
    setErrors,
    agents,
    teams: load.teams,
    requestFocus
  }
  const fields = createServerFieldActions(deps)
  const rows = createExposureRowActions(deps)
  const list = createExposureListActions(deps)
  const refreshState = useA2aRefresh({
    loaded: load.loaded,
    setLoaded: load.setLoaded,
    alive,
    setErrors,
    setTeams: load.setTeams,
    setTargetsError: load.setTargetsError,
    setTargetsStale: load.setTargetsStale
  })
  const saveState = useA2aSave({
    ...deps,
    alive,
    targetsStale: load.targetsStale,
    setRefreshError: refreshState.setRefreshError
  })
  const copyState = useA2aCopy(saveState.setAnnouncement, alive)
  return {
    baseId,
    loading: load.loading,
    loadError: load.loadError,
    targetsError: load.targetsError,
    loaded: load.loaded,
    retry: load.retry,
    statusRef: load.statusRef,
    retryRef: load.retryRef,
    activateRetry: load.activateRetry,
    addButtonRef,
    errors,
    agents,
    teams: load.teams,
    ...fields,
    ...rows,
    ...list,
    saving: saveState.saving,
    discarding: saveState.discarding,
    saveError: saveState.saveError,
    announcement: saveState.announcement,
    setAnnouncement: saveState.setAnnouncement,
    save: saveState.save,
    discardChanges: saveState.discardChanges,
    refreshing: refreshState.refreshing,
    refreshError: refreshState.refreshError,
    refresh: refreshState.refresh,
    copyError: copyState.copyError,
    copyText: copyState.copyText,
    copyStoredToken: copyState.copyStoredToken
  }
}
