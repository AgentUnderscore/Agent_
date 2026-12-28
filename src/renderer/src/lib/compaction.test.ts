import { describe, expect, it } from 'vitest'
import type { LiveCompaction } from '../../../shared/context-types'
import type { ChatTurn } from '../../../shared/types'
import {
  matchPersistedCompaction,
  shadowedCompaction,
  visibleLiveCompaction
} from './compaction'

function compactionTurn(id: string, createdAt: number, status: 'running' | 'completed' = 'completed'): ChatTurn {
  return {
    id,
    role: 'compaction',
    createdAt,
    parts: [],
    compaction: { status, reason: 'manual', summary: 'summary' }
  }
}

function live(extra: Partial<LiveCompaction> = {}): LiveCompaction {
  return { status: 'running', reason: 'manual', text: 'partial', startedAt: 1000, ...extra }
}

describe('compaction reconciliation', () => {
  it('matches a manual live compaction by its admitted message id', () => {
    const turns = [compactionTurn('msg_c', 900)]
    expect(matchPersistedCompaction(turns, live({ id: 'msg_c', startedAt: 1500 }))?.id).toBe('msg_c')
  })

  it('falls back to the newest matching reason near the live start', () => {
    const turns = [compactionTurn('msg_old', 100), compactionTurn('msg_new', 1050)]
    expect(matchPersistedCompaction(turns, live({ startedAt: 1000 }))?.id).toBe('msg_new')
    const auto = live({ startedAt: 1000, reason: 'auto' })
    expect(matchPersistedCompaction(turns, auto)).toBeUndefined()
  })

  it('keeps a running live compaction visible but hides it once persisted', () => {
    const runningTurn = [compactionTurn('msg_c', 1000, 'running')]
    const running = live({ id: 'msg_c', startedAt: 1000 })
    expect(visibleLiveCompaction([], running)).toBe(running)
    expect(visibleLiveCompaction(runningTurn, running)).toBe(running)
    const completedTurn = [compactionTurn('msg_c', 1000, 'completed')]
    const completed = live({ id: 'msg_c', status: 'completed', text: 'done', startedAt: 1000 })
    expect(visibleLiveCompaction(completedTurn, completed)).toBeUndefined()
  })

  it('identifies a persisted running compaction the live row shadows', () => {
    const turns = [compactionTurn('msg_c', 1000, 'running')]
    expect(shadowedCompaction(turns, live({ id: 'msg_c', startedAt: 1000 }))?.id).toBe('msg_c')
    expect(
      shadowedCompaction([compactionTurn('msg_c', 1000, 'completed')], live({ startedAt: 1000 }))
    ).toBeUndefined()
  })

  it('keeps a terminal live entry when the persisted turn still says running', () => {
    const stale = [compactionTurn('msg_c', 1000, 'running')]
    const failed = live({
      id: 'msg_c',
      status: 'failed',
      text: 'partial',
      startedAt: 1000,
      endedAt: 2000,
      error: { type: 'ProviderError', message: 'Too large' }
    })
    expect(visibleLiveCompaction(stale, failed)).toBe(failed)
    expect(shadowedCompaction(stale, failed)?.id).toBe('msg_c')

    const completed = live({ id: 'msg_c', status: 'completed', text: 'done', startedAt: 1000, endedAt: 2000 })
    expect(visibleLiveCompaction(stale, completed)).toBe(completed)
    expect(shadowedCompaction(stale, completed)?.id).toBe('msg_c')
  })

  it('hides the terminal live entry once persistence reports that terminal status', () => {
    const persisted = [compactionTurn('msg_c', 1000, 'completed')]
    const failed = live({
      id: 'msg_c',
      status: 'failed',
      text: 'partial',
      startedAt: 1000,
      endedAt: 2000
    })
    // Persisted completed does not represent a failed live operation.
    expect(visibleLiveCompaction(persisted, failed)).toBe(failed)
    const completed = live({ id: 'msg_c', status: 'completed', text: 'done', startedAt: 1000, endedAt: 2000 })
    expect(visibleLiveCompaction(persisted, completed)).toBeUndefined()
  })
})
