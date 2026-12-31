import { label } from '../../../shared/labels'
import { useAppStore } from './app-store'
import type { RoomsState } from './rooms-state'

type RoomsSet = (
  partial: Partial<RoomsState> | ((state: RoomsState) => Partial<RoomsState>)
) => void

let adaptersSeq = 0
let adaptersInFlight: Promise<void> | null = null
let adaptersGateWatch: (() => void) | null = null

function enabled(): boolean {
  return useAppStore.getState().harnessOrchestrator
}

function clearAdapters(set: RoomsSet): void {
  adaptersSeq += 1
  adaptersInFlight = null
  set({ adapters: null, adaptersLoading: false, adaptersError: null })
}

function watchAdaptersGate(set: RoomsSet): void {
  if (adaptersGateWatch) return
  adaptersGateWatch = useAppStore.subscribe((state, previous) => {
    if (previous.harnessOrchestrator && !state.harnessOrchestrator) clearAdapters(set)
  })
}

async function runAdaptersRequest(set: RoomsSet, seq: number): Promise<void> {
  try {
    const list = await window.api.listRoomAdapters()
    if (seq !== adaptersSeq || !enabled()) return
    set({ adapters: list, adaptersLoading: false, adaptersError: null })
  } catch {
    if (seq !== adaptersSeq || !enabled()) return
    set({ adaptersLoading: false, adaptersError: label('rooms.create.adaptersError') })
  } finally {
    if (seq === adaptersSeq) adaptersInFlight = null
  }
}

/** Fetch the room adapter catalog once per in-flight request while the rooms flag is on. */
export async function loadRoomAdapters(set: RoomsSet): Promise<void> {
  if (!enabled()) {
    clearAdapters(set)
    return
  }
  watchAdaptersGate(set)
  if (adaptersInFlight) return adaptersInFlight
  const seq = ++adaptersSeq
  set({ adaptersLoading: true, adaptersError: null })
  const request = runAdaptersRequest(set, seq)
  adaptersInFlight = request
  return request
}

/** Invalidate an in-flight catalog request and stop watching the rooms flag. */
export function teardownRoomAdapters(): void {
  adaptersSeq += 1
  adaptersInFlight = null
  adaptersGateWatch?.()
  adaptersGateWatch = null
}
