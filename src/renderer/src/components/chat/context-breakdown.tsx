import { useState, type ReactNode } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import type { ContextPromptPart, ContextStep, ContextUsage } from '../../../../shared/context-types'
import { label } from '../../../../shared/labels'
import { MetaText, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { cn } from 'cn'
import { ContextBudgetMeter } from './context-budget-meter'
import {
  compactionBudget,
  contextLeftDetail,
  contextLeftPercent,
  contextModel,
  contextPercent,
  exactCount,
  leftPercentText,
  percentText,
  validCount
} from './context-format'

/**
 * When to use: progressively disclose one divider-separated context diagnostics section.
 * @primitive Native disclosure shared by context breakdown and compaction history.
 */
export function ContextSection({
  title,
  children,
  open = false
}: {
  title: string
  children: ReactNode
  open?: boolean
}): React.JSX.Element {
  return (
    <details open={open} className="group/context border-b border-border/60 py-3 last:border-b-0">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 group-open/context:rotate-90" />
        <WrapText>{title}</WrapText>
      </summary>
      <div className="mt-3 min-w-0">{children}</div>
    </details>
  )
}

/** When to use: render wrapping read-only diagnostics without narrow-width label collisions. */
export function ContextMetrics({
  rows,
  variant = 'default'
}: {
  rows: readonly (readonly [string, ReactNode])[]
  variant?: 'default' | 'compact'
}): React.JSX.Element {
  const compact = variant === 'compact'
  return (
    <dl className={cn('flex flex-col text-sm', compact ? 'gap-1.5' : '@container/metrics gap-2')}>
      {rows.map(([name, value]) => (
        <div
          key={name}
          className={cn(
            'grid min-w-0 gap-1',
            compact
              ? 'grid-cols-[minmax(0,45fr)_minmax(0,55fr)]'
              : 'grid-cols-1 @min-[368px]/metrics:grid-cols-2'
          )}
        >
          <dt className="text-muted-foreground">{name}</dt>
          <dd
            className={cn(
              'min-w-0 whitespace-pre-wrap break-words tabular-nums',
              compact && 'text-right'
            )}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function ContextWindow({ usage }: { usage?: ContextUsage }): React.JSX.Element {
  const window = usage?.window
  const budget = compactionBudget(usage)
  const percent = contextLeftPercent(usage)
  const trigger =
    validCount(window?.compactionTrigger) && window.compactionTrigger > 0
      ? window.compactionTrigger
      : undefined
  const rows = [
    [
      label(budget?.compaction ? 'chat.context.leftBeforeCompaction' : 'chat.context.leftInWindow'),
      contextLeftDetail(usage)
    ],
    [
      label('chat.context.limit'),
      window && validCount(window.limit) && window.limit > 0
        ? exactCount(window.limit)
        : label('chat.context.limitUnavailable')
    ],
    [
      label(budget?.source === 'derived' ? 'chat.context.triggerDerived' : 'chat.context.trigger'),
      exactCount(budget?.source === 'derived' ? budget.tokens : trigger)
    ],
    [label('chat.context.reserve'), exactCount(window?.reserve)],
    [label('chat.context.measured'), exactCount(window?.measured)],
    [label('chat.context.lastOutput'), exactCount(window?.lastOutput)],
    [label('chat.context.lastReasoning'), exactCount(window?.lastReasoning)],
    [label('chat.context.model'), contextModel(window?.model)],
    [label('chat.context.compactionCount'), exactCount(usage?.compactionCount)]
  ] as const
  return (
    <section className="border-b border-border/60 pb-4">
      <h3 className="font-medium">{label('chat.context.window')}</h3>
      <p className="mt-3 text-xs text-muted-foreground">{label('chat.context.estimatedTotal')}</p>
      <p className="mb-3 flex flex-wrap items-baseline gap-2 tabular-nums">
        <span className="text-2xl font-medium">{exactCount(usage?.estimatedTotal)}</span>
        {percent !== undefined ? (
          <span className="text-muted-foreground">{leftPercentText(percent)}</span>
        ) : null}
      </p>
      {budget ? (
        <MetaText as="p" className="mb-2">
          {label(
            budget.compaction ? 'chat.context.previewCompaction' : 'chat.context.previewWindow'
          )}
        </MetaText>
      ) : null}
      <ContextBudgetMeter usage={usage} className="mb-4" />
      <ContextMetrics rows={rows} />
    </section>
  )
}

function PromptGroup({
  title,
  parts
}: {
  title: string
  parts: ContextPromptPart[]
}): React.JSX.Element {
  return (
    <div className="mt-3">
      <h4>
        <MetaText className="font-medium text-foreground leading-4">{title}</MetaText>
      </h4>
      {parts.length === 0 ? (
        <p className="py-2 text-muted-foreground">{label('chat.context.promptEmpty')}</p>
      ) : null}
      {parts.map((part, index) => (
        <ContextSection
          key={`${part.source}:${index}`}
          title={`${part.label} · ${label('chat.context.tokens', { count: exactCount(part.tokens) })}`}
        >
          <ContextMetrics
            rows={[
              [label('chat.context.source'), part.source],
              [label('chat.context.characters', { count: exactCount(part.chars) }), null]
            ]}
          />
        </ContextSection>
      ))}
    </div>
  )
}

function PromptBreakdown({ usage }: { usage?: ContextUsage }): React.JSX.Element {
  const prompt = usage?.prompt
  const parts = prompt ? [...prompt.system, ...prompt.tools] : []
  const total =
    prompt && parts.every((part) => validCount(part.tokens))
      ? parts.reduce((sum, part) => sum + part.tokens, 0)
      : undefined
  const title = `${label('chat.context.prompt')} · ${label('chat.context.tokens', { count: exactCount(total) })}`
  return (
    <ContextSection title={title}>
      {prompt ? (
        <>
          <MetaText as="p">
            {label(
              prompt.source === 'live' ? 'chat.context.sourceLive' : 'chat.context.sourceEstimated'
            )}
          </MetaText>
          <PromptGroup title={label('chat.context.system')} parts={prompt.system} />
          <PromptGroup title={label('chat.context.tools')} parts={prompt.tools} />
        </>
      ) : (
        <p className="text-muted-foreground">{label('chat.context.promptEmpty')}</p>
      )}
    </ContextSection>
  )
}

function ContextBuckets({ usage }: { usage?: ContextUsage }): React.JSX.Element {
  const buckets = [...(usage?.buckets ?? [])].sort(
    (a, b) =>
      (validCount(b.tokens) ? b.tokens : -1) - (validCount(a.tokens) ? a.tokens : -1) ||
      a.id.localeCompare(b.id)
  )
  return (
    <ContextSection title={label('chat.context.buckets')} open>
      {buckets.length === 0 ? (
        <p className="text-muted-foreground">{label('chat.context.bucketsEmpty')}</p>
      ) : null}
      {buckets.map((bucket) => {
        const percent = contextPercent(bucket.tokens, usage?.estimatedTotal)
        return (
          <div key={bucket.id}>
            <ContextSection
              title={`${bucket.id} · ${exactCount(bucket.tokens)} · ${label('chat.context.items', { count: exactCount(bucket.count) })}`}
            >
              {bucket.items.length === 0 ? (
                <p className="text-muted-foreground">{label('chat.context.itemsEmpty')}</p>
              ) : null}
              {bucket.items.map((item) => (
                <div key={item.id} className="border-b border-border/60 py-2 last:border-b-0">
                  <p className="break-words">
                    {item.label} ·{' '}
                    {label('chat.context.tokens', { count: exactCount(item.tokens) })}
                  </p>
                  <p className="break-words text-xs text-muted-foreground">
                    {item.id} ·{' '}
                    {label('chat.context.characters', { count: exactCount(item.chars) })}
                  </p>
                </div>
              ))}
            </ContextSection>
            {percent !== undefined ? (
              <>
                <p className="mt-1 text-xs text-muted-foreground">
                  {label('chat.context.bucketShare', { percent: percentText(percent) })}
                </p>
                <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary/60"
                    style={{ width: `${Math.min(100, percent)}%` }}
                  />
                </div>
              </>
            ) : null}
          </div>
        )
      })}
    </ContextSection>
  )
}

function CacheStatistics({ usage }: { usage?: ContextUsage }): React.JSX.Element {
  const keys = ['input', 'cacheRead', 'cacheWrite'] as const
  return (
    <ContextSection title={label('chat.context.cache')}>
      <div className="@container/cache">
        <div className="grid grid-cols-1 gap-3 @min-[368px]/cache:grid-cols-2">
          {(['last', 'session'] as const).map((scope) => (
            <div key={scope}>
              <h4 className="mb-2 text-xs font-medium">
                {label(scope === 'last' ? 'chat.context.lastStep' : 'chat.context.session')}
              </h4>
              <ContextMetrics
                rows={keys.map((key) => [
                  label(`chat.context.${key}`),
                  exactCount(usage?.cache[scope][key])
                ])}
              />
            </div>
          ))}
        </div>
        <div className="mt-3">
          <ContextMetrics
            rows={[[label('chat.context.misses'), exactCount(usage?.cache.misses)]]}
          />
        </div>
      </div>
    </ContextSection>
  )
}

function StepDetails({ step }: { step: ContextStep }): React.JSX.Element {
  const keys = ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite'] as const
  const delta = Number.isFinite(step.delta)
    ? new Intl.NumberFormat(undefined, { signDisplay: 'always' }).format(step.delta)
    : label('chat.context.unknown')
  return (
    <ContextMetrics
      rows={[
        [label('chat.context.message'), step.messageID],
        [label('chat.context.promptTokens'), exactCount(step.prompt)],
        ...keys.map((key) => [label(`chat.context.${key}`), exactCount(step[key])] as const),
        [label('chat.context.delta'), delta]
      ]}
    />
  )
}

function RecentSteps({ usage }: { usage?: ContextUsage }): React.JSX.Element {
  const [showAll, setShowAll] = useState(false)
  const steps = [...(usage?.steps ?? [])].sort((a, b) => b.seq - a.seq)
  const shown = showAll ? steps : steps.slice(0, 10)
  return (
    <ContextSection
      title={label('chat.context.stepsShown', { shown: shown.length, total: steps.length })}
    >
      {steps.length === 0 ? (
        <p className="text-muted-foreground">{label('chat.context.stepsEmpty')}</p>
      ) : null}
      {shown.map((step) => (
        <ContextSection
          key={`${step.seq}:${step.messageID}`}
          title={`${step.label} · ${label('chat.context.step', { seq: exactCount(step.seq) })}`}
        >
          <StepDetails step={step} />
        </ContextSection>
      ))}
      {!showAll && steps.length > 10 ? (
        <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
          {label('chat.context.showAllSteps')}
        </Button>
      ) : null}
    </ContextSection>
  )
}

/** When to use: inspect the window, prompt, buckets, cache and measured steps for a session. */
export function ContextBreakdown({ usage }: { usage?: ContextUsage }): React.JSX.Element {
  return (
    <>
      <ContextWindow usage={usage} />
      <PromptBreakdown usage={usage} />
      <ContextBuckets usage={usage} />
      <CacheStatistics usage={usage} />
      <RecentSteps usage={usage} />
    </>
  )
}
