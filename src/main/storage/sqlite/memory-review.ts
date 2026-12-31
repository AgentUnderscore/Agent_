import type { DatabaseSync } from 'node:sqlite'
import type { MemoryRecord, MemoryStatus } from '../../../shared/memory'
import type { MemoryReviewStore, MemoryStatusListOptions } from '../memory-store'
import { jsonbText } from './jsonb'
import { listMemoryRecords, transitionMemoryStatus } from './memory-queries'
import { MEMORY_RECORD_COLUMNS, toMemoryRecord, type MemoryRecordRow } from './memory-rows'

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

  async updateMetadata(
    id: string,
    metadata: Record<string, unknown>,
    now: number
  ): Promise<MemoryRecord | null> {
    const result = this.db
      .prepare('UPDATE memory_records SET metadata_json = jsonb(?), updated_at = ? WHERE id = ?')
      .run(jsonbText(metadata), now, id)
    if (Number(result.changes) === 0) return null
    const row = this.db
      .prepare(`SELECT ${MEMORY_RECORD_COLUMNS} FROM memory_records WHERE id = ?`)
      .get(id) as unknown as MemoryRecordRow | undefined
    return row ? toMemoryRecord(row) : null
  }
}
