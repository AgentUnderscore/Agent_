import { label } from '../../../../shared/labels'
import type {
  StorageExistingChoice,
  StorageTargetInspection
} from '../../../../shared/storage-settings'

/** Focusable targets the Storage settings flow moves focus to. */
export type StorageFlowFocus = 'choice' | 'pending' | 'choose' | 'useDefault' | 'fallback'

/** The action that opened the inline existing-data choice. */
export type StorageFlowInitiator = 'choose' | 'useDefault'

/** Picked target, inspection and unsent radio choice kept local to the Storage page. */
export interface StorageFlowInspection {
  inspection: StorageTargetInspection
  choice: StorageExistingChoice | null
  returnFocus: StorageFlowInitiator
  stale: boolean
}

/** Local Storage settings state; authoritative info and operation lock live in the store. */
export interface StorageFlowState {
  inspection: StorageFlowInspection | null
  inspecting: boolean
  picking: boolean
  retryInspect: { target: string; initiator: StorageFlowInitiator } | null
  retryRequest: { target: string; initiator: StorageFlowInitiator } | null
  actionAlert: string | null
  choiceAlert: string | null
  pendingAlert: string | null
}

/** Fresh local flow state with no target, choice or alert in progress. */
export const INITIAL_FLOW: StorageFlowState = {
  inspection: null,
  inspecting: false,
  picking: false,
  retryInspect: null,
  retryRequest: null,
  actionAlert: null,
  choiceAlert: null,
  pendingAlert: null
}

/** Show a readable API error, falling back when the error text is empty. */
export function readableStorageError(error: string | null | undefined): string {
  const message = error?.trim()
  return message ? message : label('settings.storage.errorFallback')
}
