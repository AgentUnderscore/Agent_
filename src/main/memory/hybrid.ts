import type { MemoryRecord, RecallHit } from '../../shared/memory'
import type { MemoryLexicalHit } from '../storage/memory-store'

const RRF_K = 60

/**
 * When to use: hybrid recall combines lexical and vector ranked lists with
 * reciprocal-rank fusion, then applies the documented recency/seq tie-break.
 */
export function fuseRecall(
  lexicalHits: MemoryLexicalHit[],
  vectorRecords: MemoryRecord[],
  limit: number
): RecallHit[] {
  const bySeq = new Map<number, { record: MemoryRecord; score: number }>()
  const add = (record: MemoryRecord, contribution: number): void => {
    const existing = bySeq.get(record.seq)
    if (existing) existing.score += contribution
    else bySeq.set(record.seq, { record, score: contribution })
  }
  lexicalHits.forEach((hit, index) => add(hit.record, 1 / (RRF_K + index + 1)))
  vectorRecords.forEach((record, index) => add(record, 1 / (RRF_K + index + 1)))
  return [...bySeq.values()]
    .sort(
      (left, right) =>
        right.score - left.score ||
        right.record.updatedAt - left.record.updatedAt ||
        right.record.seq - left.record.seq
    )
    .slice(0, limit)
    .map(({ record, score }) => ({ record, rank: score }))
}
