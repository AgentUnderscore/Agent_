import { cn } from 'cn'
import type { ContextUsage } from '../../../../shared/context-types'
import { label } from '../../../../shared/labels'
import {
  compactionBudget,
  contextBudgetUsageText,
  contextPercent,
  contextThreshold
} from './context-format'

/**
 * When to use: show used context against the effective compaction or window budget.
 * @primitive Shared accessible budget scale and threshold colors for preview and drawer.
 */
export function ContextBudgetMeter({
  usage,
  failure = false,
  className
}: {
  usage?: ContextUsage
  failure?: boolean
  className?: string
}): React.JSX.Element | null {
  const budget = compactionBudget(usage)
  const percent = contextPercent(usage?.estimatedTotal, budget?.tokens)
  if (!usage || !budget || percent === undefined) return null
  const threshold = contextThreshold(usage)
  const color =
    failure || threshold === 'atTrigger' || threshold === 'atWindow'
      ? 'bg-destructive'
      : threshold === 'nearTrigger' || threshold === 'nearWindow'
        ? 'bg-warning'
        : 'bg-primary'
  return (
    <div
      role="meter"
      aria-label={label(
        budget.compaction ? 'chat.context.compactionMeter' : 'chat.context.windowMeter'
      )}
      aria-valuemin={0}
      aria-valuemax={budget.tokens}
      aria-valuenow={Math.min(budget.tokens, usage.estimatedTotal)}
      aria-valuetext={contextBudgetUsageText(usage)}
      className={cn('h-1.5 overflow-hidden rounded-full bg-muted', className)}
    >
      <div
        className={cn('h-full rounded-full', color)}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  )
}
