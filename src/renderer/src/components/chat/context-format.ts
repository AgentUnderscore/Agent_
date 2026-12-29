import type {
  CompactionStatus,
  ContextUsage,
  LiveCompaction
} from '../../../../shared/context-types'
import type { ModelRef } from '../../../../shared/types'
import { label } from '../../../../shared/labels'
/** When to use: format model cost and token counts consistently in context and schedule views. */
export { formatCost, formatTokens } from '../schedules/schedule-format'

/** A manual admission, retained until its live operation or persisted turn arrives. */
export interface ContextAdmission {
  status: 'requesting' | 'queued'
  id?: string
  baseline?: LiveCompaction
}

/** Where a context budget came from: explicit trigger, limit minus reserve, or the window. */
export interface ContextBudget {
  tokens: number
  source: 'trigger' | 'derived' | 'window'
  /** True when the budget represents a compaction threshold rather than the window. */
  compaction: boolean
}

/** How close context occupancy sits to its effective budget. */
export type ContextThreshold =
  | 'normal'
  | 'nearTrigger'
  | 'atTrigger'
  | 'nearWindow'
  | 'atWindow'

/** When to use: accept a finite nonnegative context measurement, including zero. */
export function validCount(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0
}

/** When to use: display an exact context count without inventing unavailable zeroes. */
export function exactCount(value: number | undefined): string {
  return validCount(value) ? new Intl.NumberFormat().format(value) : label('chat.context.unknown')
}

/** When to use: choose the configured compaction trigger, else limit minus reserve, else the window limit. */
export function compactionBudget(usage: ContextUsage | undefined): ContextBudget | undefined {
  if (!usage) return undefined
  const { compactionTrigger: trigger, limit, reserve } = usage.window
  if (validCount(trigger) && trigger > 0) {
    return { tokens: trigger, source: 'trigger', compaction: true }
  }
  if (!validCount(limit) || limit <= 0) return undefined
  if (validCount(reserve) && reserve < limit) {
    return { tokens: limit - reserve, source: 'derived', compaction: true }
  }
  return { tokens: limit, source: 'window', compaction: false }
}

/** When to use: calculate an unclamped context percentage against a positive limit. */
export function contextPercent(
  used: number | undefined,
  limit: number | undefined
): number | undefined {
  return validCount(used) && validCount(limit) && limit > 0 ? (used / limit) * 100 : undefined
}

/** When to use: show context percentages without rounding small positive usage to zero. */
export function percentText(value: number | undefined): string {
  if (!validCount(value)) return label('chat.context.unknown')
  if (value > 0 && value < 1) return label('chat.context.percentSmall')
  return label('chat.context.percent', { value: exactCount(Math.round(value)) })
}

/** When to use: calculate unclamped percentage left before the effective context budget. */
export function contextLeftPercent(usage: ContextUsage | undefined): number | undefined {
  const budget = compactionBudget(usage)
  if (!usage || !budget || !validCount(usage.estimatedTotal)) return undefined
  return ((budget.tokens - usage.estimatedTotal) / budget.tokens) * 100
}

/** When to use: show percentage left, clamping zero and negative results to 0% and keeping tiny positives visible. */
export function leftPercentText(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return label('chat.context.unknown')
  return label('chat.context.leftPercent', { percent: percentText(Math.max(0, value)) })
}

/** When to use: count tokens free before the effective context budget, never below zero. */
export function contextLeftTokens(usage: ContextUsage | undefined): number | undefined {
  const budget = compactionBudget(usage)
  if (!usage || !budget || !validCount(usage.estimatedTotal)) return undefined
  return Math.max(0, budget.tokens - usage.estimatedTotal)
}

/** When to use: combine percentage left and free tokens for the drawer's remaining-budget row. */
export function contextLeftDetail(usage: ContextUsage | undefined): string {
  const percent = contextLeftPercent(usage)
  const tokens = contextLeftTokens(usage)
  if (percent === undefined || tokens === undefined) return label('chat.context.unknown')
  return label('chat.context.leftDetail', {
    percent: leftPercentText(percent),
    tokens: exactCount(tokens)
  })
}

/** When to use: identify the provider, model and optional variant in context diagnostics. */
export function contextModel(model: ModelRef | undefined): string {
  if (!model) return label('chat.context.unknown')
  const vars = { provider: model.providerID, model: model.id, variant: model.variant ?? '' }
  return label(model.variant ? 'chat.context.modelVariant' : 'chat.context.modelValue', vars)
}

/** When to use: describe context occupancy against the window limit, including unknown limits. */
export function contextUsageText(usage: ContextUsage | undefined): string {
  if (!usage || !validCount(usage.estimatedTotal)) return label('chat.context.usageUnknown')
  const percent = contextPercent(usage.estimatedTotal, usage.window.limit)
  const used = exactCount(usage.estimatedTotal)
  return percent === undefined
    ? label('chat.context.usageUnknownLimit', { used })
    : label('chat.context.usage', {
        used,
        limit: exactCount(usage.window.limit),
        percent: percentText(percent)
      })
}

/** When to use: describe budget occupancy accessibly, using compaction wording only for trigger budgets. */
export function contextBudgetUsageText(usage: ContextUsage | undefined): string {
  const budget = compactionBudget(usage)
  const percent = contextLeftPercent(usage)
  const left = contextLeftTokens(usage)
  if (!usage || !budget || percent === undefined || left === undefined) {
    return contextUsageText(usage)
  }
  return label(
    budget.compaction ? 'chat.context.budgetUsage' : 'chat.context.windowBudgetUsage',
    {
      percent: leftPercentText(percent),
      used: exactCount(usage.estimatedTotal),
      left: exactCount(left),
      budget: exactCount(budget.tokens)
    }
  )
}

/** When to use: flag context near or at its effective budget, using window wording when no compaction budget exists. */
export function contextThreshold(usage: ContextUsage | undefined): ContextThreshold {
  const budget = compactionBudget(usage)
  const percent = contextPercent(usage?.estimatedTotal, budget?.tokens)
  if (!budget || percent === undefined || percent < 90) return 'normal'
  if (percent >= 100) return budget.compaction ? 'atTrigger' : 'atWindow'
  return budget.compaction ? 'nearTrigger' : 'nearWindow'
}

/** When to use: translate a compaction lifecycle status consistently in both entry points. */
export function compactionStatus(status: CompactionStatus): string {
  return label(`chat.compaction.${status}`)
}

/** When to use: retire an admitted request once its lifecycle becomes observable. */
export function outstandingAdmission(
  admission: ContextAdmission | undefined,
  live: LiveCompaction | undefined,
  persistedIDs: readonly string[]
): ContextAdmission | undefined {
  if (!admission || admission.status === 'requesting') return admission
  if (live && live !== admission.baseline) return undefined
  if (admission.id && (live?.id === admission.id || persistedIDs.includes(admission.id)))
    return undefined
  return admission
}
