import { create } from 'zustand'
import { HARNESS_IDS, type HarnessId, type HarnessSnapshot } from '../../../shared/harness'
import { messageOf } from './store-utils'

/** One renderer-initiated harness probe, upgrade or path action. */
export type HarnessAction = 'refresh' | 'upgrade' | 'setPath'

/** Which harness operation produced a per-harness store error. */
export type HarnessErrorSource = HarnessAction

/** One per-harness operation failure recorded by the store. */
export interface HarnessError {
  message: string
  source: HarnessErrorSource
}

type HarnessActionMap = Record<HarnessId, HarnessAction | null>
type HarnessErrorMap = Record<HarnessId, HarnessError | null>

interface HarnessStore {
  snapshot: HarnessSnapshot | null
  loadError: string | null
  actions: HarnessActionMap
  errors: HarnessErrorMap
  started: boolean
  loading: boolean
  load(): Promise<void>
  retryLoad(): Promise<void>
  refresh(harness?: HarnessId): Promise<void>
  upgrade(harness?: HarnessId): Promise<void>
  setClaudePath(path: string | null): Promise<void>
}

let unsubscribe: (() => void) | null = null
let pushClock = 0
let stateClock = 0
let lastPushAt: Record<HarnessId, number> = harnessMap(0)

function harnessMap<T>(value: T): Record<HarnessId, T> {
  return Object.fromEntries(HARNESS_IDS.map((id) => [id, value])) as Record<HarnessId, T>
}

function emptyActions(): HarnessActionMap {
  return harnessMap(null)
}

function emptyErrors(): HarnessErrorMap {
  return harnessMap(null)
}

function harnessFree(state: HarnessStore, id: HarnessId): boolean {
  return state.actions[id] === null && state.snapshot?.[id]?.updating !== true
}

async function readInitialState(set: (partial: Partial<HarnessStore>) => void): Promise<void> {
  const startClock = stateClock
  try {
    const snapshot = await window.api.getHarnessState()
    if (stateClock !== startClock) return
    stateClock += 1
    set({ snapshot, loadError: null })
  } catch (error) {
    if (stateClock !== startClock) return
    stateClock += 1
    set({ loadError: messageOf(error) })
  } finally {
    set({ loading: false })
  }
}

async function runHarnessAction(
  set: (partial: Partial<HarnessStore> | ((state: HarnessStore) => Partial<HarnessStore>)) => void,
  get: () => HarnessStore,
  action: HarnessAction,
  targets: HarnessId[],
  invoke: () => Promise<HarnessSnapshot>
): Promise<void> {
  const state = get()
  if (targets.some((id) => !harnessFree(state, id))) return
  const startPush = pushClock
  set((current) => {
    const actions = { ...current.actions }
    const errors = { ...current.errors }
    for (const id of targets) {
      actions[id] = action
      errors[id] = null
    }
    return { actions, errors }
  })
  try {
    const result = await invoke()
    const affected = targets.filter((id) => lastPushAt[id] <= startPush)
    if (affected.length === 0) return
    stateClock += 1
    set((current) => {
      if (!current.snapshot) return { snapshot: result, loadError: null }
      let snapshot = current.snapshot
      for (const id of affected) snapshot = { ...snapshot, [id]: result[id] }
      return { snapshot }
    })
  } catch (error) {
    const recorded: HarnessError = { message: messageOf(error), source: action }
    set((current) => {
      const errors = { ...current.errors }
      for (const id of targets) errors[id] = recorded
      return { errors }
    })
  } finally {
    set((current) => {
      const actions = { ...current.actions }
      for (const id of targets) actions[id] = null
      return { actions }
    })
  }
}

/** Live harness version and update state shared by settings and the app notice. */
export const useHarnessStore = create<HarnessStore>()((set, get) => ({
  snapshot: null,
  loadError: null,
  actions: emptyActions(),
  errors: emptyErrors(),
  started: false,
  loading: false,

  async load() {
    if (get().started) return
    set({ started: true, loading: true })
    if (!unsubscribe) {
      unsubscribe = window.api.onHarnessState((snapshot) => {
        pushClock += 1
        lastPushAt = harnessMap(pushClock)
        stateClock += 1
        set({ snapshot, loadError: null })
      })
    }
    await readInitialState(set)
  },

  async retryLoad() {
    if (get().loading) return
    set({ loading: true, loadError: null })
    await readInitialState(set)
  },

  async refresh(harness) {
    if (harness !== undefined) {
      await runHarnessAction(set, get, 'refresh', [harness], () =>
        window.api.refreshHarness(harness)
      )
      return
    }
    await runHarnessAction(set, get, 'refresh', [...HARNESS_IDS], () => window.api.refreshHarness())
  },

  async upgrade(harness) {
    const target = harness ?? 'opencode'
    await runHarnessAction(set, get, 'upgrade', [target], () =>
      harness === undefined ? window.api.upgradeHarness() : window.api.upgradeHarness(harness)
    )
  },

  async setClaudePath(path) {
    await runHarnessAction(set, get, 'setPath', ['claude'], () =>
      window.api.setClaudePath({ path })
    )
  }
}))

/** Drop the state push subscription; used by tests that seed the store. */
export function stopHarnessStore(): void {
  unsubscribe?.()
  unsubscribe = null
}
