import { label } from '../../../../shared/labels'
import type { StorageExistingChoice } from '../../../../shared/storage-settings'
import { useAppStore } from '@/stores/app-store'
import { messageOf } from '@/stores/store-utils'
import {
  INITIAL_FLOW,
  readableStorageError,
  type StorageFlowFocus,
  type StorageFlowInitiator,
  type StorageFlowState
} from './storage-flow'

/** Local state bridge the Storage flow helpers read and update. */
export interface StorageFlowContext {
  alive: () => boolean
  getFlow: () => StorageFlowState
  patch: (patch: Partial<StorageFlowState>) => void
  focus: (target: StorageFlowFocus) => void
  announce: (text: string) => void
}

function busy(ctx: StorageFlowContext): boolean {
  const flow = ctx.getFlow()
  return flow.picking || flow.inspecting || useAppStore.getState().storageOperation !== null
}

function resetFlow(ctx: StorageFlowContext): void {
  ctx.patch({ ...INITIAL_FLOW })
}

async function submitMoveRequest(
  ctx: StorageFlowContext,
  input: { target: string; existingChoice?: StorageExistingChoice },
  mode: 'actions' | 'choice',
  initiator: StorageFlowInitiator = 'choose'
): Promise<void> {
  ctx.patch({
    actionAlert: null,
    choiceAlert: null,
    pendingAlert: null,
    retryInspect: null,
    retryRequest: null
  })
  const result = await useAppStore.getState().requestStorageMove(input)
  if (!ctx.alive()) return
  if (result.ok) {
    resetFlow(ctx)
    ctx.announce(label('settings.storage.pendingTitle'))
    ctx.focus('pending')
    return
  }
  const error = readableStorageError(result.error)
  const info = useAppStore.getState().storageInfo
  if (info?.pendingMove) {
    resetFlow(ctx)
    ctx.patch({ pendingAlert: error })
    ctx.announce(label('settings.storage.pendingTitle'))
    ctx.focus('pending')
    return
  }
  if (info?.source === 'env') {
    resetFlow(ctx)
    ctx.patch({ actionAlert: error })
    return
  }
  if (mode === 'choice') {
    const current = ctx.getFlow().inspection
    ctx.patch({
      inspection: current ? { ...current, stale: true } : null,
      choiceAlert: error
    })
    return
  }
  ctx.patch({ actionAlert: error, retryRequest: { target: input.target, initiator } })
}

async function inspectStorageFolder(
  ctx: StorageFlowContext,
  target: string,
  initiator: StorageFlowInitiator
): Promise<void> {
  ctx.patch({
    inspecting: true,
    inspection: null,
    actionAlert: null,
    choiceAlert: null,
    pendingAlert: null,
    retryInspect: null,
    retryRequest: null
  })
  try {
    const inspection = await window.api.inspectStorageTarget({ target })
    if (!ctx.alive()) return
    if (inspection.hasAppData) {
      ctx.patch({
        inspecting: false,
        inspection: { inspection, choice: null, returnFocus: initiator, stale: false }
      })
      ctx.focus('choice')
      return
    }
    ctx.patch({ inspecting: false })
    await submitMoveRequest(ctx, { target: inspection.target }, 'actions', initiator)
  } catch (error) {
    if (!ctx.alive()) return
    ctx.patch({
      inspecting: false,
      actionAlert: readableStorageError(messageOf(error)),
      retryInspect: { target, initiator }
    })
  }
}

/** Open the folder picker, then inspect or directly request the chosen folder. */
export async function pickStorageFolder(ctx: StorageFlowContext): Promise<void> {
  if (busy(ctx)) return
  ctx.patch({
    picking: true,
    actionAlert: null,
    choiceAlert: null,
    pendingAlert: null,
    retryInspect: null,
    retryRequest: null
  })
  try {
    const target = await window.api.chooseWorkspaceFolder()
    if (!ctx.alive()) return
    ctx.patch({ picking: false })
    if (target) await inspectStorageFolder(ctx, target, 'choose')
  } catch (error) {
    if (!ctx.alive()) return
    ctx.patch({ picking: false, actionAlert: readableStorageError(messageOf(error)) })
  }
}

/** Use the default app data folder through the same inspection and choice flow. */
export async function pickDefaultStorageLocation(ctx: StorageFlowContext): Promise<void> {
  const info = useAppStore.getState().storageInfo
  if (!info || info.source !== 'bootstrap' || info.current === info.defaultRoot) return
  if (busy(ctx)) return
  await inspectStorageFolder(ctx, info.defaultRoot, 'useDefault')
}

/** Select one radio choice; no request is sent until Continue. */
export function selectExistingChoice(ctx: StorageFlowContext, choice: StorageExistingChoice): void {
  const flow = ctx.getFlow()
  if (!flow.inspection || busy(ctx)) return
  ctx.patch({ inspection: { ...flow.inspection, choice } })
}

/**
 * Continue with the selected radio choice. After a stale rejection it only
 * re-checks the folder: a changed destination drops the old selection and
 * waits for an explicit new choice instead of submitting blindly.
 */
export async function continueExistingChoice(ctx: StorageFlowContext): Promise<void> {
  const flow = ctx.getFlow()
  const current = flow.inspection
  if (!current || current.choice === null || busy(ctx)) return
  if (!current.stale) {
    await submitMoveRequest(
      ctx,
      { target: current.inspection.target, existingChoice: current.choice },
      'choice'
    )
    return
  }
  const previousAlert = flow.choiceAlert
  ctx.patch({ inspecting: true, choiceAlert: null })
  try {
    const fresh = await window.api.inspectStorageTarget({ target: current.inspection.target })
    if (!ctx.alive()) return
    if (!fresh.hasAppData) {
      resetFlow(ctx)
      ctx.patch({ actionAlert: readableStorageError(previousAlert) })
      ctx.focus('choose')
      return
    }
    const sameTarget = fresh.target === current.inspection.target
    ctx.patch({
      inspecting: false,
      inspection: {
        inspection: fresh,
        choice: sameTarget ? current.choice : null,
        returnFocus: current.returnFocus,
        stale: false
      }
    })
    if (!sameTarget) ctx.focus('choice')
  } catch (error) {
    if (!ctx.alive()) return
    ctx.patch({
      inspecting: false,
      choiceAlert: readableStorageError(messageOf(error))
    })
  }
}

/** Return to idle without writing and focus the action that opened the choice. */
export function cancelExistingChoice(ctx: StorageFlowContext): void {
  const flow = ctx.getFlow()
  if (busy(ctx)) return
  const returnFocus = flow.inspection?.returnFocus ?? 'choose'
  resetFlow(ctx)
  ctx.focus(returnFocus)
}

/** Retry a failed inspection or direct request from the idle action area. */
export async function retryStorageAction(ctx: StorageFlowContext): Promise<void> {
  const flow = ctx.getFlow()
  if (busy(ctx)) return
  if (flow.retryInspect) {
    await inspectStorageFolder(ctx, flow.retryInspect.target, flow.retryInspect.initiator)
    return
  }
  if (flow.retryRequest) {
    await inspectStorageFolder(ctx, flow.retryRequest.target, flow.retryRequest.initiator)
  }
}

/** Relaunch the app once to apply a pending move; failures stay near the pending details. */
export async function restartStorageApp(ctx: StorageFlowContext): Promise<void> {
  if (useAppStore.getState().storageOperation !== null) return
  ctx.patch({ pendingAlert: null, actionAlert: null })
  const result = await useAppStore.getState().restartApp()
  if (!ctx.alive()) return
  if (!result.ok) ctx.patch({ pendingAlert: readableStorageError(result.error) })
}

/** Clear a pending move; a rejected cancel keeps the pending view with its error. */
export async function cancelPendingStorageMove(ctx: StorageFlowContext): Promise<void> {
  if (useAppStore.getState().storageOperation !== null) return
  ctx.patch({ pendingAlert: null, actionAlert: null, choiceAlert: null })
  const result = await useAppStore.getState().cancelStorageMove()
  if (!ctx.alive()) return
  const info = useAppStore.getState().storageInfo
  if (result.ok) {
    if (info?.pendingMove) return
    resetFlow(ctx)
    ctx.announce(label('settings.storage.pendingMissing'))
    ctx.focus('choose')
    return
  }
  const error = readableStorageError(result.error)
  if (info?.pendingMove) {
    ctx.patch({ pendingAlert: error })
    return
  }
  resetFlow(ctx)
  ctx.patch({ actionAlert: error })
  ctx.announce(label('settings.storage.pendingMissing'))
  ctx.focus('choose')
}
