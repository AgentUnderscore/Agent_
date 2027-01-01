import type { MemoryRecord, MemoryStatus } from '../../shared/memory'
import type { MemoryReviewStore, MemoryStatusListOptions } from './memory-store'
import type { MemoryListQuery, MemoryStatusTransitionOptions } from './memory-store-base'

/** Dialect operations supplied to the shared candidate review store factory. */
export interface MemoryReviewBackend {
  listRecords(query: MemoryListQuery, options: MemoryStatusListOptions): Promise<MemoryRecord[]>
  transitionStatus(
    id: string,
    status: 'active' | 'archived',
    now: number,
    options: MemoryStatusTransitionOptions
  ): Promise<MemoryRecord | null>
  feedback(id: string, helpful: boolean, now: number): Promise<MemoryRecord | null>
}

/**
 * When to use: SQLite and Postgres candidate review stores share status
 * listing and guarded transition semantics while each adapter supplies SQL.
 */
export function createMemoryReviewStore(
  listRecords: MemoryReviewBackend['listRecords'],
  transitionStatus: MemoryReviewBackend['transitionStatus'],
  feedback: MemoryReviewBackend['feedback']
): MemoryReviewStore {
  return {
    listByStatus: (status: MemoryStatus, options: MemoryStatusListOptions = {}) =>
      listRecords({ statuses: [status] }, options),
    transitionProposed: (id, status, now) =>
      transitionStatus(id, status, now, {
        fromStatus: 'proposed',
        requireUnexpired: true
      }),
    recordFeedback: (id, helpful, now) => feedback(id, helpful, now)
  }
}
