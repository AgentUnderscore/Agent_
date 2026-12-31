/** Tunable retention limits for app database logs and task rows. */
export interface RetentionPolicy {
  /** Keep events newer than this many days. */
  eventKeepDays: number
  /** Always keep at least this many newest events per room or session. */
  eventMinPerOwner: number
  /** Hard cap on kept events per room or session, unless protected events exceed it. */
  eventMaxPerOwner: number
  /** Keep terminal A2A tasks updated within this many days. */
  a2aTaskKeepDays: number
  /** Maximum A2A task rows kept per exposure, including non-terminal rows. */
  a2aTaskMaxPerExposure: number
  /** Days local memory tombstones stay before local pruning. */
  memoryTombstoneDays: number
}

/**
 * When to use: startup pruning and tests; the single source of the documented
 * retention defaults (30 days / 5k-20k events per owner, 90 days / 10k A2A
 * tasks per exposure, 180-day local memory tombstones).
 */
export const RETENTION_DEFAULTS: RetentionPolicy = {
  eventKeepDays: 30,
  eventMinPerOwner: 5_000,
  eventMaxPerOwner: 20_000,
  a2aTaskKeepDays: 90,
  a2aTaskMaxPerExposure: 10_000,
  memoryTombstoneDays: 180
}
