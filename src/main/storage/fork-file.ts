import type { SessionFork, SessionForkMode } from '../../shared/fork-types'

/** Whether a stored value is one of the modes this app knows. */
export function isForkMode(value: unknown): value is SessionForkMode {
  return value === 'history' || value === 'briefing'
}

/**
 * When to use: reading one parsed legacy fork row from JSON or during the
 * one-time import; rows missing any required field are dropped.
 */
export function isFork(value: unknown): value is SessionFork {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return (
    typeof row.forkID === 'string' &&
    row.forkID.length > 0 &&
    typeof row.sourceID === 'string' &&
    row.sourceID.length > 0 &&
    isForkMode(row.mode) &&
    typeof row.createdAt === 'number' &&
    Number.isFinite(row.createdAt)
  )
}

/**
 * When to use: keeping the readable rows from a legacy fork file, so one
 * hand-edited entry cannot empty the list.
 */
export function readForks(value: unknown): SessionFork[] {
  if (typeof value !== 'object' || value === null) return []
  const forks = (value as { forks?: unknown }).forks
  return Array.isArray(forks) ? forks.filter(isFork) : []
}
