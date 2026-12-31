import { label } from '../../../shared/labels'
import type { RuntimeResponse } from '../../../shared/harness/runtime'
import type { RoomSnapshot } from '../../../shared/harness/room'
import { pendingRoomPrompts, type PendingPrompt } from '../components/rooms/room-interactions-model'
import { useAppStore } from './app-store'
import { messageOf } from './store-utils'
import type { RoomsState } from './rooms-state'

type RoomsSet = (
  partial: Partial<RoomsState> | ((state: RoomsState) => Partial<RoomsState>)
) => void
type RoomsGet = () => RoomsState

function findPrompt(
  snapshot: RoomSnapshot,
  handle: string,
  response: RuntimeResponse
): PendingPrompt | undefined {
  return pendingRoomPrompts(snapshot).find((prompt) => {
    if (prompt.handle !== handle) return false
    if (response.kind === 'approval') {
      return prompt.kind === 'approval' && prompt.approvalId === response.approvalId
    }
    return prompt.kind === 'question' && prompt.questionId === response.questionId
  })
}

function failureResult(
  receipt: Awaited<ReturnType<typeof window.api.respondRoom>>
): { message: string } | null {
  if (receipt === null) {
    return { message: label('rooms.interaction.unavailable') }
  }
  if (receipt.status === 'rejected') {
    const reason = receipt.reason?.trim() ?? ''
    const message = reason
      ? label('rooms.interaction.rejected', { error: reason })
      : label('rooms.interaction.rejectedDefault')
    return { message }
  }
  return null
}

function announce(current: RoomsState, liveMessage: string): Partial<RoomsState> {
  return { liveMessage, liveRevision: current.liveRevision + 1 }
}

/** Send one approval or question response, then refresh the selected snapshot. */
export async function respondRoomAction(
  set: RoomsSet,
  get: RoomsGet,
  roomId: string,
  handle: string,
  response: RuntimeResponse,
  waitForRefresh: () => Promise<void> | null
): Promise<boolean> {
  if (!useAppStore.getState().harnessOrchestrator) return false
  const state = get()
  if (state.selectedRoomId !== roomId) return false
  const snapshot = state.snapshot
  if (!snapshot || snapshot.room.id !== roomId) return false
  const prompt = findPrompt(snapshot, handle, response)
  if (!prompt) return false
  const key = prompt.key
  if (state.responsePending[key]) return false
  set((current) => ({
    responsePending: { ...current.responsePending, [key]: true },
    responseErrors: { ...current.responseErrors, [key]: null }
  }))

  let ok = false
  try {
    const receipt = await window.api.respondRoom({ roomId, handle, response })
    const failure = failureResult(receipt)
    if (failure) {
      set((current) => ({
        responseErrors: { ...current.responseErrors, [key]: failure.message },
        ...announce(current, failure.message)
      }))
    } else {
      ok = true
      set((current) => ({
        responseErrors: { ...current.responseErrors, [key]: null },
        ...announce(current, label('rooms.interaction.submitted'))
      }))
    }
  } catch (error) {
    const message = label('rooms.interaction.error', { error: messageOf(error) })
    set((current) => ({
      responseErrors: { ...current.responseErrors, [key]: message },
      ...announce(current, message)
    }))
  }

  try {
    if (useAppStore.getState().harnessOrchestrator && get().selectedRoomId === roomId) {
      await get().refreshSnapshot()
      while (useAppStore.getState().harnessOrchestrator && get().selectedRoomId === roomId) {
        const pendingRefresh = waitForRefresh()
        if (!pendingRefresh) break
        await pendingRefresh
      }
    }
  } catch {
    // Snapshot failures are recorded in snapshotError; the response state still settles.
  } finally {
    set((current) => ({
      responsePending: { ...current.responsePending, [key]: false }
    }))
  }
  return ok
}
