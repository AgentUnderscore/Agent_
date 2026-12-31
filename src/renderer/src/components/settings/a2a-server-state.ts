import type { Dispatch, SetStateAction } from 'react'
import type { A2aServerSettings, A2aServerStatus, A2aState } from '../../../../shared/a2a-server'
import {
  draftFromSettings,
  type A2aDraftErrors,
  type A2aSettingsDraft,
  type A2aTargetOption
} from './a2a-server-model'

/** When to use: holding the persisted baseline, editable draft, last status and token metadata for A2A settings. */
export interface A2aLoaded {
  baseline: A2aServerSettings
  draft: A2aSettingsDraft
  status: A2aServerStatus
  tokenConfigured: boolean
  tokenPersisted: boolean
  secureStorageAvailable: boolean
  notice: boolean
  nextKey: number
}

/** When to use: naming a focusable A2A settings control after validation or row changes. */
export type FocusTarget =
  | { kind: 'token' }
  | { kind: 'add' }
  | { kind: 'limit' }
  | { kind: 'row'; key: string; field: 'kind' | 'target' | 'id' }

/** When to use: identifying which copy control reported a clipboard failure. */
export type CopySource = 'token' | 'url'

/** When to use: passing loaded state and draft callbacks to A2A draft action factories. */
export interface DraftActionDeps {
  loaded: A2aLoaded | null
  setLoaded: Dispatch<SetStateAction<A2aLoaded | null>>
  setErrors: Dispatch<SetStateAction<A2aDraftErrors>>
  agents: A2aTargetOption[]
  teams: A2aTargetOption[]
  requestFocus: (target: FocusTarget) => void
}

/** When to use: starting an empty A2A validation error set. */
export const EMPTY_ERRORS: A2aDraftErrors = { rows: {} }

/** When to use: replacing baseline, draft, status and token metadata from an A2A state response. */
export function loadedFromState(state: A2aState, nextKey: number): A2aLoaded {
  return {
    baseline: state.settings,
    draft: draftFromSettings(state.settings, nextKey),
    status: state.status,
    tokenConfigured: state.tokenConfigured,
    tokenPersisted: state.tokenPersisted,
    secureStorageAvailable: state.secureStorageAvailable,
    notice: false,
    nextKey: nextKey + state.settings.exposures.length
  }
}

/** When to use: updating the editable A2A draft while a loaded state exists. */
export function updateDraft(
  setLoaded: Dispatch<SetStateAction<A2aLoaded | null>>,
  update: (draft: A2aSettingsDraft) => A2aSettingsDraft
): void {
  setLoaded((current) => (current ? { ...current, draft: update(current.draft) } : current))
}
