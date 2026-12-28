import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ContextLoad, ContextUsage, LiveCompaction } from '../../../shared/context-types'
import type { ChatTurn } from '../../../shared/types'
import type { AppState } from './app-state'
import {
  contextUsagePatch,
  createContextActions,
  dropContextSession,
  settledCompactionPatch
} from './context-actions'

function usage(sessionID = 'ses_1'): ContextUsage {
  return {
    sessionID,
    compacted: false,
    compactionCount: 0,
    estimatedTotal: 1200,
    window: { measured: 1100, limit: 100_000, lastOutput: 0, lastReasoning: 0 },
    cache: {
      last: { input: 0, cacheRead: 0, cacheWrite: 0 },
      session: { input: 0, cacheRead: 0, cacheWrite: 0 },
      misses: 0
    },
    prompt: { source: 'live', system: [], tools: [] },
    buckets: [],
    steps: []
  }
}

interface HarnessState {
  contextUsage: Record<string, ContextLoad | undefined>
  compaction: Record<string, LiveCompaction>
  activeSessionID: string | null
}

/** Drive the real actions over a plain object holding only the slices they touch. */
function harness(initial: Partial<HarnessState> = {}): {
  read: () => HarnessState
  actions: ReturnType<typeof createContextActions>
} {
  let state: HarnessState = {
    contextUsage: {},
    compaction: {},
    activeSessionID: 'ses_1',
    ...initial
  }
  const set = (partial: unknown): void => {
    const next =
      typeof partial === 'function'
        ? (partial as (current: HarnessState) => Partial<HarnessState>)(state)
        : (partial as Partial<HarnessState>)
    state = { ...state, ...next }
  }
  const get = (): AppState => state as unknown as AppState
  return { read: () => state, actions: createContextActions(set, get) }
}

function stubApi(api: { sessionContextUsage?: unknown; compactSession?: unknown }): void {
  ;(globalThis as unknown as { window: { api: unknown } }).window = { api }
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window
})

describe('createContextActions', () => {
  it('records ready, unavailable and failed context reads', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(usage())
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('service down'))
    stubApi({ sessionContextUsage: read })
    const { read: current, actions } = harness()

    await actions.loadContextUsage('ses_1')
    expect(current().contextUsage.ses_1).toEqual({ status: 'ready', usage: usage() })

    await actions.loadContextUsage('ses_1')
    expect(current().contextUsage.ses_1).toEqual({ status: 'unavailable' })

    await actions.loadContextUsage('ses_1')
    expect(current().contextUsage.ses_1).toMatchObject({
      status: 'error',
      error: 'service down'
    })
  })

  it('keeps the last good usage visible while refreshing', async () => {
    let release: (value: ContextUsage | null) => void = () => {}
    const read = vi.fn(() => new Promise<ContextUsage | null>((resolve) => (release = resolve)))
    stubApi({ sessionContextUsage: read })
    const { read: current, actions } = harness({
      contextUsage: { ses_1: { status: 'ready', usage: usage() } }
    })

    const pending = actions.loadContextUsage('ses_1')
    expect(current().contextUsage.ses_1).toEqual({ status: 'loading', usage: usage() })
    release(usage())
    await pending
    expect(current().contextUsage.ses_1).toEqual({ status: 'ready', usage: usage() })
  })

  it('forwards manual compaction admission', async () => {
    const compact = vi.fn().mockResolvedValueOnce({ id: 'msg_c' })
    stubApi({ compactSession: compact })
    const { actions } = harness()

    await expect(actions.compactSession('ses_1')).resolves.toEqual({ id: 'msg_c' })
    expect(compact).toHaveBeenCalledWith('ses_1')
  })
})

describe('context state patches', () => {
  it('replaces one session usage without touching others', () => {
    const state = { contextUsage: { ses_2: { status: 'ready' as const } }, compaction: {} }
    expect(contextUsagePatch(state, 'ses_1', { status: 'loading' })).toEqual({
      contextUsage: { ses_2: { status: 'ready' }, ses_1: { status: 'loading' } }
    })
  })

  it('drops a finished live compaction once its persisted turn exists', () => {
    const live: LiveCompaction = {
      status: 'completed',
      reason: 'manual',
      id: 'msg_c',
      text: 'summary',
      startedAt: 1000,
      endedAt: 2000
    }
    const turns: ChatTurn[] = [
      {
        id: 'msg_c',
        role: 'compaction',
        createdAt: 1000,
        parts: [],
        compaction: { status: 'completed', reason: 'manual', summary: 'summary' }
      }
    ]
    const state = { contextUsage: {}, compaction: { ses_1: live }, turns: { ses_1: turns } }
    expect(settledCompactionPatch(state, 'ses_1', turns)).toEqual({ compaction: {} })

    const running = { ...live, status: 'running' as const }
    const liveRunning = {
      contextUsage: {},
      compaction: { ses_1: running },
      turns: { ses_1: turns }
    }
    expect(settledCompactionPatch(liveRunning, 'ses_1', turns)).toEqual({})
    expect(settledCompactionPatch(state, 'ses_1', [])).toEqual({})
  })

  it('removes context and compaction slices with a removed session', () => {
    const state = {
      contextUsage: { ses_1: { status: 'ready' as const } },
      compaction: {
        ses_1: { status: 'running' as const, reason: 'auto' as const, text: '', startedAt: 1 }
      }
    }
    expect(dropContextSession(state, 'ses_1')).toEqual({ contextUsage: {}, compaction: {} })
  })
})
