import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'
import { label } from '../../../../shared/labels'
import { MEMORY_CANDIDATE_LIMIT } from '../../../../shared/memory'
import {
  candidateLimitReached,
  candidateRow,
  type CandidateActionKind,
  type MemoryCandidateRow
} from './memory-candidates-model'

/** Load state of the proposed memories list. */
export type MemoryCandidatesStatus = 'loading' | 'ready' | 'error'

/** Controller for the proposed memory candidate list, row actions and focus. */
export interface MemoryCandidatesController {
  headingId: string
  status: MemoryCandidatesStatus
  rows: MemoryCandidateRow[]
  limitReached: boolean
  pending: Record<string, CandidateActionKind>
  errors: Record<string, string>
  announcement: string
  registerRow: (id: string, element: HTMLLIElement | null) => void
  retry: () => void
  refresh: () => void
  promote: (id: string) => Promise<void>
  archive: (id: string) => Promise<void>
}

interface CandidatesState {
  status: MemoryCandidatesStatus
  rows: MemoryCandidateRow[]
  limitReached: boolean
}

type FocusRequest =
  | { kind: 'removed'; nextId: string | undefined; prevId: string | undefined }
  | { kind: 'row'; id: string }
  | { kind: 'element'; element: HTMLElement | null }

const INITIAL_STATE: CandidatesState = { status: 'loading', rows: [], limitReached: false }

function firstEnabledButton(row: HTMLLIElement | null | undefined): HTMLButtonElement | null {
  if (!row) return null
  const buttons = Array.from(row.querySelectorAll('button'))
  return buttons.find((button) => !button.disabled) ?? null
}

function applyFocusRequest(
  request: FocusRequest,
  rows: Map<string, HTMLLIElement>,
  headingId: string
): void {
  if (request.kind === 'element') {
    if (request.element?.isConnected) request.element.focus({ preventScroll: true })
    return
  }
  if (request.kind === 'row') {
    firstEnabledButton(rows.get(request.id))?.focus({ preventScroll: true })
    return
  }
  const next = request.nextId ? firstEnabledButton(rows.get(request.nextId)) : null
  if (next) {
    next.focus({ preventScroll: true })
    return
  }
  const previous = request.prevId ? firstEnabledButton(rows.get(request.prevId)) : null
  if (previous) {
    previous.focus({ preventScroll: true })
    return
  }
  document.getElementById(headingId)?.focus({ preventScroll: true })
}

function useCandidateFocus(headingId: string): {
  registerRow: (id: string, element: HTMLLIElement | null) => void
  getRow: (id: string) => HTMLLIElement | null
  requestFocus: (request: FocusRequest) => void
} {
  const rows = useRef(new Map<string, HTMLLIElement>())
  const request = useRef<FocusRequest | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const pending = request.current
    if (!pending) return
    request.current = null
    applyFocusRequest(pending, rows.current, headingId)
  }, [tick, headingId])
  const registerRow = useCallback((id: string, element: HTMLLIElement | null): void => {
    if (element) rows.current.set(id, element)
    else rows.current.delete(id)
  }, [])
  const getRow = useCallback((id: string): HTMLLIElement | null => rows.current.get(id) ?? null, [])
  const requestFocus = useCallback((next: FocusRequest): void => {
    request.current = next
    setTick((value) => value + 1)
  }, [])
  return { registerRow, getRow, requestFocus }
}

function useCandidatesState(
  decidedRef: RefObject<Set<string>>,
  clearErrors: () => void
): {
  state: CandidatesState
  stateRef: RefObject<CandidatesState>
  updateState: (updater: (current: CandidatesState) => CandidatesState) => void
  mountedRef: RefObject<boolean>
  retry: () => void
  refresh: () => void
} {
  const [state, setState] = useState<CandidatesState>(INITIAL_STATE)
  const stateRef = useRef(INITIAL_STATE)
  const mountedRef = useRef(true)
  const generationRef = useRef(0)
  const updateState = useCallback(
    (updater: (current: CandidatesState) => CandidatesState): void => {
      const next = updater(stateRef.current)
      stateRef.current = next
      setState(next)
    },
    []
  )
  const load = useCallback(async (): Promise<void> => {
    const generation = ++generationRef.current
    try {
      const records = await window.api.memoryListCandidates({ limit: MEMORY_CANDIDATE_LIMIT.max })
      if (!mountedRef.current || generation !== generationRef.current) return
      const decided = decidedRef.current
      const rows = records
        .filter((record) => typeof record.id === 'string' && !decided.has(record.id))
        .map(candidateRow)
      clearErrors()
      updateState(() => ({ status: 'ready', rows, limitReached: candidateLimitReached(records) }))
    } catch {
      if (!mountedRef.current || generation !== generationRef.current) return
      updateState(() => ({ status: 'error', rows: [], limitReached: false }))
    }
  }, [clearErrors, decidedRef, updateState])
  useEffect(() => {
    mountedRef.current = true
    void load()
    return () => {
      mountedRef.current = false
      generationRef.current += 1
    }
  }, [load])
  const reload = (): void => {
    updateState(() => INITIAL_STATE)
    void load()
  }
  return { state, stateRef, updateState, mountedRef, retry: reload, refresh: reload }
}

function focusWasInRow(hadFocus: boolean, row: HTMLLIElement | null): boolean {
  if (!hadFocus || !row) return false
  const active = document.activeElement
  if (active === null || active === document.body) return true
  return row.contains(active)
}

interface CandidateActionContext {
  stateRef: RefObject<CandidatesState>
  updateState: (updater: (current: CandidatesState) => CandidatesState) => void
  mountedRef: RefObject<boolean>
  decidedRef: RefObject<Set<string>>
  setErrors: Dispatch<SetStateAction<Record<string, string>>>
  getRow: (id: string) => HTMLLIElement | null
  requestFocus: (request: FocusRequest) => void
}

function useCandidateActions(context: CandidateActionContext): {
  pending: Record<string, CandidateActionKind>
  announcement: string
  promote: (id: string) => Promise<void>
  archive: (id: string) => Promise<void>
} {
  const { stateRef, updateState, mountedRef, decidedRef, setErrors, getRow, requestFocus } = context
  const [pending, setPending] = useState<Record<string, CandidateActionKind>>({})
  const [announcement, setAnnouncement] = useState('')
  const pendingRef = useRef(new Set<string>())

  const clearError = (id: string): void => {
    setErrors((current) => {
      if (!Object.hasOwn(current, id)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
  }

  const finishPending = (id: string): void => {
    pendingRef.current.delete(id)
    setPending((current) => {
      if (!Object.hasOwn(current, id)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
  }

  const runAction = async (kind: CandidateActionKind, id: string): Promise<void> => {
    if (pendingRef.current.has(id)) return
    const row = getRow(id)
    const active = document.activeElement
    const hadFocus = row !== null && active !== null && row.contains(active)
    const activeButton = hadFocus && active instanceof HTMLButtonElement ? active : null
    const rowContext = stateRef.current.rows.find((item) => item.id === id)?.context ?? id
    pendingRef.current.add(id)
    setPending((current) => ({ ...current, [id]: kind }))
    clearError(id)
    setAnnouncement('')
    let ok = true
    try {
      if (kind === 'promote') await window.api.memoryPromote({ id })
      else await window.api.memoryArchive({ id })
    } catch {
      ok = false
    }
    if (!mountedRef.current) return
    finishPending(id)
    if (!ok) {
      setErrors((current) => ({ ...current, [id]: label('settings.memory.candidateActionError') }))
      if (focusWasInRow(hadFocus, getRow(id))) {
        requestFocus(
          activeButton ? { kind: 'element', element: activeButton } : { kind: 'row', id }
        )
      }
      return
    }
    const currentRows = stateRef.current.rows
    const index = currentRows.findIndex((item) => item.id === id)
    const nextId = index >= 0 ? currentRows[index + 1]?.id : undefined
    const prevId = index > 0 ? currentRows[index - 1]?.id : undefined
    const moveFocus = focusWasInRow(hadFocus, getRow(id))
    decidedRef.current.add(id)
    updateState((current) => ({
      ...current,
      rows: current.rows.filter((item) => item.id !== id)
    }))
    const message = label(
      kind === 'promote'
        ? 'settings.memory.candidatePromoted'
        : 'settings.memory.candidateArchived',
      { context: rowContext }
    )
    setAnnouncement((current) => (current.length > 0 ? `${current} ${message}` : message))
    if (moveFocus) requestFocus({ kind: 'removed', nextId, prevId })
  }

  return {
    pending,
    announcement,
    promote: (id) => runAction('promote', id),
    archive: (id) => runAction('archive', id)
  }
}

/**
 * When to use: loading proposed memory candidates, reviewing promote and
 * archive actions, tracking per-row progress and errors, and managing focus.
 */
export function useMemoryCandidates(): MemoryCandidatesController {
  const headingId = useId()
  const decidedRef = useRef(new Set<string>())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const clearErrors = useCallback((): void => {
    setErrors((current) => (Object.keys(current).length === 0 ? current : {}))
  }, [])
  const loader = useCandidatesState(decidedRef, clearErrors)
  const focus = useCandidateFocus(headingId)
  const actions = useCandidateActions({
    stateRef: loader.stateRef,
    updateState: loader.updateState,
    mountedRef: loader.mountedRef,
    decidedRef,
    setErrors,
    getRow: focus.getRow,
    requestFocus: focus.requestFocus
  })
  return {
    headingId,
    status: loader.state.status,
    rows: loader.state.rows,
    limitReached: loader.state.limitReached,
    pending: actions.pending,
    errors,
    announcement: actions.announcement,
    registerRow: focus.registerRow,
    retry: loader.retry,
    refresh: loader.refresh,
    promote: actions.promote,
    archive: actions.archive
  }
}
