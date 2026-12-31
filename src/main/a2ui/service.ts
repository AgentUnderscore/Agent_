import { randomUUID } from 'node:crypto'
import { checkA2uiRenderBudget, type A2uiRenderInput } from '../../shared/a2ui'
import {
  A2UI_MAX_ACTIONS_PER_SESSION,
  A2UI_MAX_SURFACES_PER_SESSION,
  formatA2uiActionPrompt,
  type A2uiActionRecord,
  type A2uiActionSubmission,
  type A2uiSurfaceRecord
} from '../../shared/a2ui-channel'
import type { AppEvent } from '../../shared/events'
import type { PromptOptions } from '../../shared/prompt-types'
import type { A2uiFeedRepository, A2uiFeedSnapshot } from '../storage/domain-ports'
import { JsonA2uiFeedRepository } from '../storage/json-domain-adapters'

/** Sends one prompt to the session that owns an A2UI surface. */
export type A2uiPromptSender = (
  sessionID: string,
  text: string,
  options?: PromptOptions
) => Promise<void>

/** Pushes an A2UI feed change to the renderer. */
export type A2uiNotifier = (event: AppEvent) => void

interface FeedState {
  surfaces: A2uiSurfaceRecord[]
  actions: A2uiActionRecord[]
}

interface ServiceInternals {
  state: FeedState
  store: A2uiFeedRepository
  loaded: Promise<void> | null
  writes: Promise<void>
  notifier: A2uiNotifier | null
  busy: Set<string>
  tails: Map<string, Promise<void>>
  send: A2uiPromptSender
  now: () => number
  makeID: () => string
}

const GLOBAL_SURFACE_LIMIT = 200
const GLOBAL_ACTION_LIMIT = 1000

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Keep the newest `limit` records for each session, preserving order. */
function capPerSession<T>(items: T[], sessionOf: (item: T) => string, limit: number): T[] {
  const counts = new Map<string, number>()
  const keep = new Array<boolean>(items.length).fill(false)
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const key = sessionOf(items[index])
    const seen = counts.get(key) ?? 0
    if (seen < limit) {
      keep[index] = true
      counts.set(key, seen + 1)
    }
  }
  return items.filter((_, index) => keep[index])
}

function prune(state: FeedState): void {
  state.surfaces = capPerSession(
    state.surfaces,
    (item) => item.sessionID,
    A2UI_MAX_SURFACES_PER_SESSION
  ).slice(-GLOBAL_SURFACE_LIMIT)
  state.actions = capPerSession(
    state.actions,
    (item) => item.sessionID,
    A2UI_MAX_ACTIONS_PER_SESSION
  ).slice(-GLOBAL_ACTION_LIMIT)
}

async function ensureLoaded(s: ServiceInternals): Promise<void> {
  if (s.loaded) return s.loaded
  const load = s.store.load().then((data) => {
    s.state.surfaces = Array.isArray(data.surfaces) ? data.surfaces : []
    s.state.actions = Array.isArray(data.actions) ? data.actions : []
  })
  s.loaded = load
  try {
    await load
  } catch (error) {
    // A failed load must not poison every later call until restart.
    if (s.loaded === load) s.loaded = null
    throw error
  }
}

/** Write the feed atomically, chaining writes and never failing the caller on disk errors. */
function persist(s: ServiceInternals): Promise<void> {
  const snapshot: A2uiFeedSnapshot = {
    surfaces: s.state.surfaces,
    actions: s.state.actions
  }
  const next = s.writes
    .catch(() => undefined)
    .then(() => s.store.save(snapshot))
    .catch((error) => {
      console.warn(`[a2ui] could not persist feed: ${messageOf(error)}`)
    })
  s.writes = next
  return next
}

function notify(s: ServiceInternals, event: AppEvent): void {
  try {
    s.notifier?.(event)
  } catch (error) {
    console.warn(`[a2ui] could not broadcast feed event: ${messageOf(error)}`)
  }
}

type ActionPatch = Partial<Omit<A2uiActionRecord, 'error'>> & { error?: string | null }

async function updateAction(
  s: ServiceInternals,
  id: string,
  patch: ActionPatch
): Promise<A2uiActionRecord> {
  let updated: A2uiActionRecord | null = null
  const { error, ...rest } = patch
  s.state.actions = s.state.actions.map((item) => {
    if (item.id !== id) return item
    const next: A2uiActionRecord = { ...item, ...rest }
    if (typeof error === 'string') next.error = error
    else delete next.error
    updated = next
    return next
  })
  if (!updated) throw new Error('That A2UI action no longer exists.')
  const record: A2uiActionRecord = updated
  await persist(s)
  notify(s, { type: 'a2ui.action', sessionID: record.sessionID, action: record })
  return record
}

/** Run one task after earlier tasks for the same session, regardless of their outcome. */
function enqueue<T>(s: ServiceInternals, sessionID: string, task: () => Promise<T>): Promise<T> {
  const previous = s.tails.get(sessionID) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(task)
  const tail = run.then(
    () => undefined,
    () => undefined
  )
  s.tails.set(sessionID, tail)
  void tail.finally(() => {
    if (s.tails.get(sessionID) === tail) s.tails.delete(sessionID)
  })
  return run
}

/**
 * Deliver one action to its session as a typed prompt. The record moves
 * pending → sent or failed and every transition is persisted and broadcast, so
 * the transcript and a retry see the same state.
 */
function deliverAction(s: ServiceInternals, record: A2uiActionRecord): Promise<A2uiActionRecord> {
  return enqueue(s, record.sessionID, async () => {
    if (record.status !== 'pending' || record.error) {
      await updateAction(s, record.id, { status: 'pending', error: null, updatedAt: s.now() })
    }
    const options: PromptOptions = {
      id: record.messageID,
      ...(s.busy.has(record.sessionID) ? { delivery: 'queue' as const } : {})
    }
    try {
      await s.send(record.sessionID, record.promptText, options)
      s.busy.add(record.sessionID)
      const sent = await updateAction(s, record.id, { status: 'sent', updatedAt: s.now() })
      return sent
    } catch (error) {
      const message = messageOf(error)
      await updateAction(s, record.id, {
        status: 'failed',
        error: message,
        updatedAt: s.now()
      })
      throw new Error(message, { cause: error })
    }
  })
}

function buildActionRecord(
  s: ServiceInternals,
  input: A2uiActionSubmission,
  id: string
): A2uiActionRecord {
  const createdAt = s.now()
  const payload = {
    surfaceId: input.surfaceId,
    action: input.action,
    context: input.context,
    ...(input.sourceComponentId ? { sourceComponentId: input.sourceComponentId } : {}),
    ...(input.timestamp ? { timestamp: input.timestamp } : {}),
    ...(input.userMessage ? { userMessage: input.userMessage } : {})
  }
  return {
    id,
    sessionID: input.sessionID,
    ...payload,
    status: 'pending',
    promptText: formatA2uiActionPrompt(payload),
    messageID: `msg_${s.makeID().replace(/-/g, '')}`,
    createdAt,
    updatedAt: createdAt
  }
}

/**
 * Main-process feed for A2UI surfaces and actions. The bridge records every
 * validated render call against the session that issued it, and every user
 * action is serialized per session, persisted and broadcast to the renderer.
 */
export class A2uiService {
  state: FeedState = { surfaces: [], actions: [] }
  store: A2uiFeedRepository
  loaded: Promise<void> | null = null
  writes: Promise<void> = Promise.resolve()
  notifier: A2uiNotifier | null = null
  busy = new Set<string>()
  tails = new Map<string, Promise<void>>()
  send: A2uiPromptSender
  now: () => number
  makeID: () => string

  constructor(
    file: string,
    send: A2uiPromptSender,
    now: () => number = () => Date.now(),
    makeID: () => string = randomUUID,
    repository?: A2uiFeedRepository
  ) {
    this.store = repository ?? new JsonA2uiFeedRepository(file)
    this.send = send
    this.now = now
    this.makeID = makeID
  }

  /** Install the renderer broadcaster; called once the window exists. */
  setNotifier(notifier: A2uiNotifier): void {
    this.notifier = notifier
  }

  /** Track run state so an action submitted while a turn runs queues behind it. */
  observe(event: AppEvent): void {
    if (event.type !== 'run.status') return
    if (event.status === 'running') this.busy.add(event.sessionID)
    else this.busy.delete(event.sessionID)
  }

  /** Persist and broadcast one validated render call for its owning session. */
  async recordSurface(sessionID: string, input: A2uiRenderInput): Promise<A2uiSurfaceRecord> {
    await ensureLoaded(this)
    const budget = checkA2uiRenderBudget(input)
    if (!budget.ok) throw new Error(budget.error)
    const record: A2uiSurfaceRecord = {
      id: `a2s_${this.makeID()}`,
      sessionID,
      ...(input.title ? { title: input.title } : {}),
      messages: input.messages as Record<string, unknown>[],
      surfaceIds: budget.surfaceIds,
      componentCount: budget.componentCount,
      createdAt: this.now()
    }
    this.state.surfaces = [...this.state.surfaces, record]
    prune(this.state)
    await persist(this)
    notify(this, { type: 'a2ui.surface', sessionID, surface: record })
    return record
  }

  /** Surfaces recorded for one session, oldest first. */
  async listSurfaces(sessionID: string): Promise<A2uiSurfaceRecord[]> {
    await ensureLoaded(this)
    return this.state.surfaces.filter((item) => item.sessionID === sessionID)
  }

  /** Actions submitted for one session, oldest first. */
  async listActions(sessionID: string): Promise<A2uiActionRecord[]> {
    await ensureLoaded(this)
    return this.state.actions.filter((item) => item.sessionID === sessionID)
  }

  /** Accept one structured action and deliver it to its session in order. */
  async submitAction(input: A2uiActionSubmission): Promise<A2uiActionRecord> {
    await ensureLoaded(this)
    const id = input.id ?? `a2a_${this.makeID()}`
    const existing = this.state.actions.find((item) => item.id === id)
    if (existing) {
      if (existing.sessionID !== input.sessionID) {
        throw new Error('That A2UI action belongs to another session.')
      }
      if (existing.status !== 'failed') return existing
      return deliverAction(this, existing)
    }
    const record = buildActionRecord(this, input, id)
    this.state.actions = [...this.state.actions, record]
    prune(this.state)
    await persist(this)
    notify(this, { type: 'a2ui.action', sessionID: record.sessionID, action: record })
    return deliverAction(this, record)
  }

  /** Re-deliver one failed action with its original message id. */
  async retryAction(sessionID: string, actionID: string): Promise<A2uiActionRecord> {
    await ensureLoaded(this)
    const record = this.state.actions.find((item) => item.id === actionID)
    if (!record || record.sessionID !== sessionID) {
      throw new Error('That A2UI action no longer exists.')
    }
    if (record.status === 'pending') return record
    if (record.status === 'sent') return record
    return deliverAction(this, record)
  }

  /** Drop a removed session's surfaces and actions so the file stays bounded. */
  async forgetSession(sessionID: string): Promise<void> {
    await ensureLoaded(this)
    this.state.surfaces = this.state.surfaces.filter((item) => item.sessionID !== sessionID)
    this.state.actions = this.state.actions.filter((item) => item.sessionID !== sessionID)
    this.busy.delete(sessionID)
    await persist(this)
  }
}
