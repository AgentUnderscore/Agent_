import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { label } from '../../../../shared/labels'
import type { SetA2aServerInput } from '../../../../shared/a2a-server'
import {
  applyIdEdit,
  applyKindChange,
  applyTargetSelection,
  blankExposureDraft,
  draftFromSettings,
  draftToSettings,
  firstInvalidField,
  isA2aDraftDirty,
  MAX_A2A_EXPOSURES,
  safeA2aErrorDetail,
  validateA2aDraft,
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
  type DraftActionDeps
} from './a2a-server-state'

function replaceExposure(
  draft: A2aSettingsDraft,
  key: string,
  next: A2aExposureDraft
): A2aSettingsDraft {
  return {
    ...draft,
    exposures: draft.exposures.map((row) => (row.key === key ? next : row))
  }
}

function clearRowFieldError(
  errors: A2aDraftErrors,
  key: string,
  field: 'target' | 'id'
): A2aDraftErrors {
  const row = errors.rows[key]
  if (!row || row[field] === undefined) return errors
  const nextRow = { ...row }
  delete nextRow[field]
  const rows = { ...errors.rows }
  if (nextRow.target === undefined && nextRow.id === undefined) delete rows[key]
  else rows[key] = nextRow
  return { ...errors, rows }
}

function commitRowEdit(
  setLoaded: DraftActionDeps['setLoaded'],
  setErrors: DraftActionDeps['setErrors'],
  key: string,
  row: A2aExposureDraft,
  next: A2aExposureDraft
): void {
  updateDraft(setLoaded, (draft) => replaceExposure(draft, key, next))
  setErrors((errors) => {
    const cleared = clearRowFieldError(errors, key, 'target')
    return next.id !== row.id ? clearRowFieldError(cleared, key, 'id') : cleared
  })
}

function clearStaleTargetErrors(errors: A2aDraftErrors): A2aDraftErrors {
  const blocked = label('settings.a2a.refreshTargetsBlocked')
  let changed = false
  const rows: A2aDraftErrors['rows'] = {}
  for (const [key, row] of Object.entries(errors.rows)) {
    if (row.target !== blocked) {
      rows[key] = row
      continue
    }
    changed = true
    const next = { ...row }
    delete next.target
    if (next.id !== undefined) rows[key] = next
  }
  return changed ? { ...errors, rows } : errors
}

/** When to use: wiring kind, target and ID edits for one A2A exposure row. */
export function createExposureRowActions({
  loaded,
  setLoaded,
  setErrors,
  agents,
  teams
}: DraftActionDeps): {
  changeExposureKind: (key: string, kind: A2aExposureDraft['kind']) => void
  changeExposureTarget: (key: string, targetId: string) => void
  changeExposureId: (key: string, id: string) => void
} {
  const currentRow = (key: string): A2aExposureDraft | undefined =>
    loaded?.draft.exposures.find((row) => row.key === key)
  return {
    changeExposureKind: (key, kind) => {
      const row = currentRow(key)
      if (!row || row.kind === kind) return
      const next = applyKindChange(row, kind)
      commitRowEdit(setLoaded, setErrors, key, row, next)
    },
    changeExposureTarget: (key, targetId) => {
      const row = currentRow(key)
      if (!row) return
      const target = (row.kind === 'agent' ? agents : teams).find((item) => item.id === targetId)
      const next = applyTargetSelection(row, targetId, target?.name)
      if (next === row) return
      commitRowEdit(setLoaded, setErrors, key, row, next)
    },
    changeExposureId: (key, id) => {
      const row = currentRow(key)
      if (!row) return
      const next = applyIdEdit(row, id)
      if (next === row) return
      updateDraft(setLoaded, (draft) => replaceExposure(draft, key, next))
      setErrors((errors) => clearRowFieldError(errors, key, 'id'))
    }
  }
}

/** When to use: wiring add and remove for the A2A exposure list with focus restore. */
export function createExposureListActions({
  loaded,
  setLoaded,
  setErrors,
  requestFocus
}: DraftActionDeps): {
  addExposure: () => void
  removeExposure: (key: string) => void
} {
  return {
    addExposure: () => {
      if (!loaded || loaded.draft.exposures.length >= MAX_A2A_EXPOSURES) return
      const key = `r${loaded.nextKey}`
      setLoaded((state) =>
        state
          ? {
              ...state,
              draft: {
                ...state.draft,
                exposures: [...state.draft.exposures, blankExposureDraft(key)]
              },
              nextKey: state.nextKey + 1
            }
          : state
      )
      requestFocus({ kind: 'row', key, field: 'kind' })
    },
    removeExposure: (key) => {
      if (!loaded) return
      const index = loaded.draft.exposures.findIndex((row) => row.key === key)
      if (index < 0) return
      const neighbor = loaded.draft.exposures[index + 1] ?? loaded.draft.exposures[index - 1]
      setLoaded((state) =>
        state
          ? {
              ...state,
              draft: {
                ...state.draft,
                exposures: state.draft.exposures.filter((row) => row.key !== key)
              }
            }
          : state
      )
      setErrors((errors) => {
        if (!(key in errors.rows)) return errors
        const rows = { ...errors.rows }
        delete rows[key]
        return { ...errors, rows }
      })
      requestFocus(neighbor ? { kind: 'row', key: neighbor.key, field: 'kind' } : { kind: 'add' })
    }
  }
}

/** When to use: validating, saving and discarding the A2A server settings draft. */
export function useA2aSave({
  loaded,
  setLoaded,
  setErrors,
  agents,
  teams,
  requestFocus,
  alive,
  targetsStale,
  setRefreshError
}: DraftActionDeps & {
  alive: RefObject<boolean>
  targetsStale: boolean
  setRefreshError: Dispatch<SetStateAction<string | null>>
}): {
  saving: boolean
  discarding: boolean
  saveError: string | null
  announcement: string
  setAnnouncement: Dispatch<SetStateAction<string>>
  save: () => Promise<void>
  discardChanges: () => Promise<void>
} {
  const [saving, setSaving] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const savingRef = useRef(false)
  const discardingRef = useRef(false)

  const save = async (): Promise<void> => {
    if (savingRef.current || !loaded || loaded.status.available === false) return
    setSaveError(null)
    setAnnouncement('')
    const errors = validateA2aDraft(
      loaded.draft,
      agents,
      teams,
      targetsStale,
      loaded.tokenConfigured
    )
    const first = firstInvalidField(errors, loaded.draft)
    if (first !== null) {
      setErrors(errors)
      requestFocus(first)
      return
    }
    setErrors(EMPTY_ERRORS)
    savingRef.current = true
    setSaving(true)
    try {
      const token = loaded.draft.token.trim()
      const input: SetA2aServerInput = {
        settings: draftToSettings(loaded.draft),
        ...(loaded.draft.clearToken ? { clearToken: true } : token ? { token } : {})
      }
      const returned = await window.api.setA2aSettings(input)
      if (!alive.current) return
      setLoaded(loadedFromState(returned, loaded.nextKey))
      setAnnouncement(label('settings.a2a.saved'))
    } catch (error) {
      if (alive.current) setSaveError(safeA2aErrorDetail(error))
    } finally {
      savingRef.current = false
      if (alive.current) setSaving(false)
    }
  }

  const discardChanges = async (): Promise<void> => {
    if (savingRef.current || discardingRef.current || !loaded) return
    if (loaded.notice) {
      discardingRef.current = true
      setDiscarding(true)
      setSaveError(null)
      setRefreshError(null)
      try {
        const returned = await window.api.getA2aState()
        if (!alive.current) return
        setLoaded((current) => (current ? loadedFromState(returned, current.nextKey) : current))
        setErrors(EMPTY_ERRORS)
      } catch (error) {
        if (alive.current) setRefreshError(safeA2aErrorDetail(error))
      } finally {
        discardingRef.current = false
        if (alive.current) setDiscarding(false)
      }
      return
    }
    setLoaded((current) =>
      current
        ? {
            ...current,
            draft: draftFromSettings(current.baseline, current.nextKey),
            nextKey: current.nextKey + current.baseline.exposures.length,
            notice: false
          }
        : current
    )
    setSaveError(null)
    setErrors(EMPTY_ERRORS)
  }

  return { saving, discarding, saveError, announcement, setAnnouncement, save, discardChanges }
}

/** When to use: refreshing A2A server status without replacing dirty draft edits. */
export function useA2aRefresh({
  loaded,
  setLoaded,
  alive,
  setErrors,
  setTeams,
  setTargetsError,
  setTargetsStale
}: {
  loaded: A2aLoaded | null
  setLoaded: DraftActionDeps['setLoaded']
  alive: RefObject<boolean>
  setErrors: DraftActionDeps['setErrors']
  setTeams: Dispatch<SetStateAction<A2aTargetOption[]>>
  setTargetsError: Dispatch<SetStateAction<string | null>>
  setTargetsStale: Dispatch<SetStateAction<boolean>>
}): {
  refreshing: boolean
  refreshError: string | null
  setRefreshError: Dispatch<SetStateAction<string | null>>
  refresh: () => Promise<void>
} {
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const refreshingRef = useRef(false)
  const generationRef = useRef(0)

  const refresh = async (): Promise<void> => {
    if (refreshingRef.current || !loaded) return
    refreshingRef.current = true
    const generation = ++generationRef.current
    setRefreshing(true)
    setRefreshError(null)
    setTargetsError(null)
    try {
      const [stateResult, teamsResult] = await Promise.allSettled([
        window.api.getA2aState(),
        window.api.listTeams()
      ])
      if (!alive.current || generation !== generationRef.current) return
      if (teamsResult.status === 'fulfilled') {
        setTeams(teamsResult.value.map((team) => ({ id: team.id, name: team.name })))
        setTargetsError(null)
        setTargetsStale(false)
        setErrors(clearStaleTargetErrors)
      } else {
        setTargetsError(safeA2aErrorDetail(teamsResult.reason))
        setTargetsStale(true)
      }
      if (stateResult.status === 'fulfilled') {
        setLoaded((current) => {
          if (!current) return current
          if (isA2aDraftDirty(current.draft, current.baseline)) {
            return {
              ...current,
              status: stateResult.value.status,
              tokenConfigured: stateResult.value.tokenConfigured,
              tokenPersisted: stateResult.value.tokenPersisted,
              secureStorageAvailable: stateResult.value.secureStorageAvailable,
              notice: true
            }
          }
          return loadedFromState(stateResult.value, current.nextKey)
        })
      } else {
        setRefreshError(safeA2aErrorDetail(stateResult.reason))
      }
    } finally {
      if (generation === generationRef.current) {
        refreshingRef.current = false
        if (alive.current) setRefreshing(false)
      }
    }
  }

  return { refreshing, refreshError, setRefreshError, refresh }
}

/** When to use: copying A2A URLs and the stored token with a polite outcome or copy-failure alert. */
export function useA2aCopy(
  setAnnouncement: Dispatch<SetStateAction<string>>,
  alive: RefObject<boolean>
): {
  copyError: CopySource | null
  copyText: (text: string, source: CopySource) => void
  copyStoredToken: () => void
} {
  const [copyError, setCopyError] = useState<CopySource | null>(null)

  const copyText = (text: string, source: CopySource): void => {
    if (text === '') return
    setCopyError(null)
    setAnnouncement('')
    const fail = (): void => {
      if (alive.current) setCopyError(source)
    }
    try {
      navigator.clipboard.writeText(text).then(() => {
        if (alive.current) setAnnouncement(label('settings.a2a.copied'))
      }, fail)
    } catch {
      fail()
    }
  }

  const copyStoredToken = (): void => {
    setCopyError(null)
    setAnnouncement('')
    const fail = (): void => {
      if (alive.current) setCopyError('token')
    }
    try {
      window.api.copyA2aToken().then(() => {
        if (alive.current) setAnnouncement(label('settings.a2a.copied'))
      }, fail)
    } catch {
      fail()
    }
  }

  return { copyError, copyText, copyStoredToken }
}
