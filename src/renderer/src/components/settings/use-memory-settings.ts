import { useEffect, useRef, useState, type RefObject } from 'react'
import { label } from '../../../../shared/labels'
import type {
  MemorySettings,
  MemorySettingsSaveInput,
  MemorySettingsState
} from '../../../../shared/memory-settings'
import type { MemorySettingsActionResult } from '@/stores/app-state'
import {
  buildMemorySaveInput,
  draftFromMemorySettings,
  isMemoryDraftDirty,
  memoryDraftErrors,
  normalizeMemoryDraft,
  toggleMemoryClearKey,
  updateMemoryDraftField,
  visibleMemoryErrors,
  type MemoryDraftErrors,
  type MemoryField,
  type MemorySettingsDraft,
  type MemoryTouched
} from './memory-settings-model'

/** One frozen rebuild-consent attempt: validated payload and loaded/new provider summaries. */
export interface MemoryRebuildAttempt {
  input: MemorySettingsSaveInput
  oldSettings: MemorySettings
  newSettings: MemorySettings
  count: number
}

/** Focus handle for returning the Memory page to its Save action or body. */
export interface MemorySettingsFocus {
  saveRef: RefObject<HTMLButtonElement | null>
  restoreFocus: () => void
}

/** Controller for the loaded Memory settings form: draft, validation, save and consent. */
export interface MemorySettingsController {
  loaded: MemorySettingsState
  draft: MemorySettingsDraft
  errors: MemoryDraftErrors
  saveFailed: boolean
  saving: boolean
  disabled: boolean
  consent: MemoryRebuildAttempt | null
  consentPending: boolean
  consentError: string | null
  canSave: boolean
  canDiscard: boolean
  saveRef: RefObject<HTMLButtonElement | null>
  changeField: (field: MemoryField, value: string) => void
  toggleSemantic: () => void
  toggleClearKey: () => void
  discard: () => void
  save: () => Promise<void>
  cancelConsent: () => void
  confirmConsent: () => Promise<void>
}

function useMemoryDraftForm(
  initial: MemorySettingsState,
  saving: boolean
): {
  loaded: MemorySettingsState
  draft: MemorySettingsDraft
  errors: MemoryDraftErrors
  dirty: boolean
  valid: boolean
  saveFailed: boolean
  changeField: (field: MemoryField, value: string) => void
  toggleSemantic: () => void
  toggleClearKey: () => void
  discard: () => void
  adopt: (state: MemorySettingsState) => void
  beginAttempt: () => void
  markSaveFailed: () => void
} {
  const [loaded, setLoaded] = useState(initial)
  const [draft, setDraft] = useState(() => draftFromMemorySettings(initial.settings))
  const [touched, setTouched] = useState<MemoryTouched>({})
  const [attempted, setAttempted] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const errors = visibleMemoryErrors(draft, touched, attempted)
  const dirty = isMemoryDraftDirty(draft, loaded.settings)
  const valid = Object.keys(memoryDraftErrors(draft)).length === 0
  const resetDraft = (settings: MemorySettings): void => {
    setDraft(draftFromMemorySettings(settings))
    setTouched({})
    setAttempted(false)
    setSaveFailed(false)
  }
  const adopt = (state: MemorySettingsState): void => {
    setLoaded(state)
    resetDraft(state.settings)
  }
  const changeField = (field: MemoryField, value: string): void => {
    if (saving) return
    setDraft((current) => updateMemoryDraftField(current, field, value))
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }))
    setSaveFailed(false)
  }
  const toggleSemantic = (): void => {
    if (saving) return
    setDraft((current) => ({ ...current, embeddingsEnabled: !current.embeddingsEnabled }))
    setSaveFailed(false)
  }
  const toggleClearKey = (): void => {
    if (saving) return
    setDraft(toggleMemoryClearKey)
    setSaveFailed(false)
  }
  const discard = (): void => {
    if (saving) return
    resetDraft(loaded.settings)
  }
  const beginAttempt = (): void => {
    setAttempted(true)
    setSaveFailed(false)
  }
  const markSaveFailed = (): void => {
    setSaveFailed(true)
  }
  return {
    loaded,
    draft,
    errors,
    dirty,
    valid,
    saveFailed,
    changeField,
    toggleSemantic,
    toggleClearKey,
    discard,
    adopt,
    beginAttempt,
    markSaveFailed
  }
}

/**
 * When to use: holding the Save button focus target across a remounted or closed consent flow.
 */
export function useMemorySettingsFocus(
  fallbackFocus: RefObject<HTMLDivElement | null>
): MemorySettingsFocus {
  const saveRef = useRef<HTMLButtonElement>(null)
  const pending = useRef(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!pending.current) return
    pending.current = false
    const button = saveRef.current
    const target = button && !button.disabled ? button : fallbackFocus.current
    target?.focus({ preventScroll: true })
  }, [tick, fallbackFocus])
  const restoreFocus = (): void => {
    pending.current = true
    setTick((value) => value + 1)
  }
  return { saveRef, restoreFocus }
}

function useMemoryConsent({
  save,
  onSaved,
  restoreFocus,
  clearAnnouncement
}: {
  save: (input: MemorySettingsSaveInput) => Promise<MemorySettingsActionResult>
  onSaved: (state: MemorySettingsState) => void
  restoreFocus: () => void
  clearAnnouncement: () => void
}): {
  consent: MemoryRebuildAttempt | null
  consentPending: boolean
  consentError: string | null
  openConsent: (attempt: MemoryRebuildAttempt) => void
  cancelConsent: () => void
  confirmConsent: () => Promise<void>
} {
  const [consent, setConsent] = useState<MemoryRebuildAttempt | null>(null)
  const [consentPending, setConsentPending] = useState(false)
  const [consentError, setConsentError] = useState<string | null>(null)
  const busy = useRef(false)

  const openConsent = (attempt: MemoryRebuildAttempt): void => {
    setConsentError(null)
    setConsent(attempt)
  }
  const cancelConsent = (): void => {
    if (busy.current || consentPending) return
    setConsentError(null)
    setConsent(null)
    restoreFocus()
  }
  const confirmConsent = async (): Promise<void> => {
    if (consent === null || busy.current) return
    clearAnnouncement()
    busy.current = true
    setConsentPending(true)
    setConsentError(null)
    const result = await save({ ...consent.input, confirmRebuild: true })
    busy.current = false
    setConsentPending(false)
    if (!result.ok) {
      setConsentError(label('settings.memory.consentError'))
      return
    }
    if (!result.result.saved) {
      setConsentError(label('settings.memory.consentUnexpected'))
      return
    }
    onSaved(result.result.state)
    setConsent(null)
    restoreFocus()
  }
  return { consent, consentPending, consentError, openConsent, cancelConsent, confirmConsent }
}

interface MemorySaveOptions {
  save: (input: MemorySettingsSaveInput) => Promise<MemorySettingsActionResult>
  loaded: MemorySettingsState
  draft: MemorySettingsDraft
  valid: boolean
  dirty: boolean
  saving: boolean
  consentOpen: boolean
  beginAttempt: () => void
  markSaveFailed: () => void
  openConsent: (attempt: MemoryRebuildAttempt) => void
  onSaved: (state: MemorySettingsState) => void
  clearAnnouncement: () => void
}

function useMemorySaveFlow(options: MemorySaveOptions): {
  canSave: boolean
  canDiscard: boolean
  saveDraft: () => Promise<void>
} {
  const busy = useRef(false)
  const {
    save,
    loaded,
    draft,
    valid,
    dirty,
    saving,
    consentOpen,
    beginAttempt,
    markSaveFailed,
    openConsent,
    onSaved,
    clearAnnouncement
  } = options
  const saveDraft = async (): Promise<void> => {
    if (saving || consentOpen || busy.current) return
    beginAttempt()
    if (!dirty || !valid) return
    const normalized = normalizeMemoryDraft(draft)
    if (normalized === null) return
    const input = buildMemorySaveInput(draft, loaded.settings)
    if (input === null) return
    clearAnnouncement()
    busy.current = true
    const result = await save(input)
    busy.current = false
    if (!result.ok) {
      markSaveFailed()
      return
    }
    if (result.result.saved) {
      onSaved(result.result.state)
      return
    }
    openConsent({
      input,
      oldSettings: loaded.settings,
      newSettings: normalized.settings,
      count: result.result.rebuildCount
    })
  }
  return {
    canSave: dirty && valid && !saving && !consentOpen,
    canDiscard: dirty && !saving && !consentOpen,
    saveDraft
  }
}

/**
 * When to use: wiring the loaded Memory settings draft, save flow, rebuild consent and focus restore.
 */
export function useMemorySettings(
  initial: MemorySettingsState,
  saving: boolean,
  save: (input: MemorySettingsSaveInput) => Promise<MemorySettingsActionResult>,
  setAnnouncement: (text: string) => void,
  focus: MemorySettingsFocus
): MemorySettingsController {
  const form = useMemoryDraftForm(initial, saving)
  const { saveRef, restoreFocus } = focus
  const clearAnnouncement = (): void => setAnnouncement('')
  const onSaved = (state: MemorySettingsState): void => {
    form.adopt(state)
    setAnnouncement(label('settings.memory.saved'))
  }
  const consent = useMemoryConsent({ save, onSaved, restoreFocus, clearAnnouncement })
  const flow = useMemorySaveFlow({
    save,
    loaded: form.loaded,
    draft: form.draft,
    valid: form.valid,
    dirty: form.dirty,
    saving,
    consentOpen: consent.consent !== null,
    beginAttempt: form.beginAttempt,
    markSaveFailed: form.markSaveFailed,
    openConsent: consent.openConsent,
    onSaved,
    clearAnnouncement
  })
  return {
    loaded: form.loaded,
    draft: form.draft,
    errors: form.errors,
    saveFailed: form.saveFailed,
    saving,
    disabled: saving || consent.consentPending,
    consent: consent.consent,
    consentPending: consent.consentPending,
    consentError: consent.consentError,
    canSave: flow.canSave,
    canDiscard: flow.canDiscard,
    saveRef,
    changeField: form.changeField,
    toggleSemantic: form.toggleSemantic,
    toggleClearKey: form.toggleClearKey,
    discard: form.discard,
    save: flow.saveDraft,
    cancelConsent: consent.cancelConsent,
    confirmConsent: consent.confirmConsent
  }
}
