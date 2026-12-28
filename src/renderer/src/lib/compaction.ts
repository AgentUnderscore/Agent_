import type { LiveCompaction } from '../../../shared/context-types'
import type { ChatTurn } from '../../../shared/types'

/** Clock skew allowed when matching a live compaction event to its persisted turn. */
const MATCH_SKEW_MS = 5_000

/**
 * When to use: find the persisted compaction turn a live operation stands for.
 * A manual admission carries its message id; automatic ones fall back to the
 * newest persisted compaction created around the live start with the same reason.
 */
export function matchPersistedCompaction(
  turns: readonly ChatTurn[],
  live: LiveCompaction | undefined
): ChatTurn | undefined {
  if (!live) return undefined
  const compactions = turns.filter((turn) => turn.role === 'compaction')
  if (live.id) {
    const byID = compactions.find((turn) => turn.id === live.id)
    if (byID) return byID
  }
  const start = live.startedAt - MATCH_SKEW_MS
  const end = (live.endedAt ?? Date.now()) + MATCH_SKEW_MS
  return compactions.findLast(
    (turn) =>
      turn.createdAt >= start &&
      turn.createdAt <= end &&
      turn.compaction?.reason === live.reason
  )
}

/**
 * When to use: pick the live compaction row the transcript should draw. A
 * running live compaction stays visible so its streamed summary keeps updating.
 * A finished one hides only once its persisted turn reports the same terminal
 * status; a persisted turn still marked running must not hide the final
 * summary or error the live event already delivered.
 */
export function visibleLiveCompaction(
  turns: readonly ChatTurn[],
  live: LiveCompaction | undefined
): LiveCompaction | undefined {
  if (!live) return undefined
  if (live.status === 'running') return live
  const match = matchPersistedCompaction(turns, live)
  if (match?.compaction?.status === live.status) return undefined
  return live
}

/**
 * When to use: find the persisted running turn a live compaction supersedes,
 * so a reload mid-compaction or a stale persisted row after the live terminal
 * event does not draw it alongside the live entry.
 */
export function shadowedCompaction(
  turns: readonly ChatTurn[],
  live: LiveCompaction | undefined
): ChatTurn | undefined {
  if (!live) return undefined
  const match = matchPersistedCompaction(turns, live)
  return match?.compaction?.status === 'running' ? match : undefined
}
