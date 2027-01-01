import type { MemoryRecord } from '../../shared/memory'
import { jsonbText } from '../../main/storage/json-value'
import { toMemoryRecord } from '../../main/storage/memory-record-rows'
import { createMemoryReviewStore } from '../../main/storage/memory-review-base'
import type { MemoryReviewStore } from '../../main/storage/memory-store'
import { prepareFeedbackMetadata } from '../../main/storage/memory-store-base'
import type { PostgresDatabase } from './database'
import { listMemoryRecords, selectMemoryRow, transitionMemoryStatus } from './memory-queries'

/**
 * When to use: headless composition needs candidate review over the Postgres
 * memory tables with cross-scope listing and guarded transitions.
 */
export function createPgMemoryReviewStore(db: PostgresDatabase): MemoryReviewStore {
  return createMemoryReviewStore(
    listMemoryRecords.bind(null, db),
    transitionMemoryStatus.bind(null, db),
    async (id, helpful, now): Promise<MemoryRecord | null> =>
      db.transaction(async (tx) => {
        const row = await selectMemoryRow(tx, id, { forUpdate: true })
        if (!row) return null
        const metadata = prepareFeedbackMetadata(row, helpful, now)
        if (!metadata) return null
        await tx.query(
          'UPDATE memory_records SET metadata_json = $1::jsonb, updated_at = $2 WHERE id = $3',
          [jsonbText(metadata), now, id]
        )
        const updated = await selectMemoryRow(tx, id)
        return updated ? toMemoryRecord(updated) : null
      })
  )
}
