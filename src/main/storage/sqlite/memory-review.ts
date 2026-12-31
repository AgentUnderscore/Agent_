import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MemoryStatus } from '../../../shared/memory'
import type { MemoryReviewStore, MemoryStatusListOptions } from '../memory-store'
import { jsonbText } from './jsonb'
import { listMemoryRecords, selectMemoryRow, transitionMemoryStatus } from './memory-queries'
import { toMemoryRecord } from './memory-rows'
import { inTransaction } from './sql'

interface FeedbackCounts {
  helpful: number
  unhelpful: number
}

function feedbackCounts(metadata: Record<string, unknown> | undefined): FeedbackCounts {
  const raw = metadata?.feedback
  if (!raw || typeof raw !== 'object') return { helpful: 0, unhelpful: 0 }
  const value = raw as { helpful?: unknown; unhelpful?: unknown }
  return {
    helpful: typeof value.helpful === 'number' ? value.helpful : 0,
    unhelpful: typeof value.unhelpful === 'number' ? value.unhelpful : 0
  }
}

/**
 * When to use: candidate review needs cross-scope status listing and metadata
 * updates (usage feedback) without growing the core scoped memory adapter.
 */
export class SqliteMemoryReviewStore implements MemoryReviewStore {
  constructor(private readonly db: DatabaseSync) {}

  async listByStatus(
    status: MemoryStatus,
    options: MemoryStatusListOptions = {}
  ): Promise<MemoryRecord[]> {
    return listMemoryRecords(this.db, { statuses: [status] }, options)
  }

  async transitionProposed(
    id: string,
    status: 'active' | 'archived',
    now: number
  ): Promise<MemoryRecord | null> {
    return transitionMemoryStatus(this.db, id, status, now, {
      fromStatus: 'proposed',
      requireUnexpired: true
    })
  }

  async recordFeedback(
    id: string,
    helpful: boolean,
    now: number
  ): Promise<MemoryRecord | null> {
    return inTransaction(this.db, () => {
      const row = selectMemoryRow(this.db, id)
      if (!row) return null
      if (row.status !== 'active') return null
      if (row.expires_at !== null && row.expires_at <= now) return null
      const record = toMemoryRecord(row)
      const prior = feedbackCounts(record.metadata)
      const metadata = {
        ...(record.metadata ?? {}),
        feedback: {
          helpful: prior.helpful + (helpful ? 1 : 0),
          unhelpful: prior.unhelpful + (helpful ? 0 : 1),
          lastAt: now
        }
      }
      this.db
        .prepare('UPDATE memory_records SET metadata_json = jsonb(?), updated_at = ? WHERE id = ?')
        .run(jsonbText(metadata), now, id)
      const updated = selectMemoryRow(this.db, id)
      return updated ? toMemoryRecord(updated) : null
    })
  }
}
