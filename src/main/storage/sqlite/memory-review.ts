import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord } from '../../../shared/memory'
import { jsonbText } from '../json-value'
import { toMemoryRecord } from '../memory-record-rows'
import { createMemoryReviewStore } from '../memory-review-base'
import type { MemoryReviewStore } from '../memory-store'
import { prepareFeedbackMetadata } from '../memory-store-base'
import { listMemoryRecords, selectMemoryRow, transitionMemoryStatus } from './memory-queries'
import { inTransaction } from './sql'

/**
 * When to use: desktop composition and tests need candidate review over the
 * SQLite memory tables with cross-scope listing and guarded transitions.
 */
export function createSqliteMemoryReviewStore(db: DatabaseSync): MemoryReviewStore {
  return createMemoryReviewStore(
    async (query, options) => listMemoryRecords(db, query, options),
    async (id, status, now, options) => transitionMemoryStatus(db, id, status, now, options),
    async (id, helpful, now): Promise<MemoryRecord | null> =>
      inTransaction(db, () => {
        const row = selectMemoryRow(db, id)
        if (!row) return null
        const metadata = prepareFeedbackMetadata(row, helpful, now)
        if (!metadata) return null
        db.prepare(
          'UPDATE memory_records SET metadata_json = jsonb(?), updated_at = ? WHERE id = ?'
        ).run(jsonbText(metadata), now, id)
        const updated = selectMemoryRow(db, id)
        return updated ? toMemoryRecord(updated) : null
      })
  )
}
