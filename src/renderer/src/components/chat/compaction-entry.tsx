import { CheckIcon, LoaderCircleIcon, TriangleAlertIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { CompactionInfo, LiveCompaction } from '../../../../shared/context-types'
import { label } from '../../../../shared/labels'
import { MetaText } from '@/components/common'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle
} from '@/components/ui/trace'
import { relativeTime, useNow } from '@/lib/time'
import {
  compactionStatus,
  contextModel,
  exactCount,
  formatCost,
  validCount
} from './context-format'

function CompactionDetails({ info }: { info: CompactionInfo }): React.JSX.Element {
  const counts = ['input', 'output', 'reasoning', 'cacheRead', 'cacheWrite'] as const
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div>
        <MetaText as="p" className="font-medium">
          {label('chat.compaction.summary')}
        </MetaText>
        <p className="whitespace-pre-wrap break-words">
          {info.summary || label('chat.compaction.summaryEmpty')}
        </p>
      </div>
      <dl className="flex flex-col gap-1 text-xs">
        {info.model ? (
          <Detail name={label('chat.context.model')} value={contextModel(info.model)} />
        ) : null}
        {info.tokens
          ? counts.map((key) => (
              <Detail
                key={key}
                name={label(`chat.context.${key}`)}
                value={exactCount(info.tokens?.[key])}
              />
            ))
          : null}
        {validCount(info.cost) ? (
          <Detail name={label('chat.compaction.cost')} value={formatCost(info.cost)} />
        ) : null}
        {info.error ? (
          <Detail name={label('chat.compaction.errorType')} value={info.error.type} />
        ) : null}
      </dl>
    </div>
  )
}

function Detail({ name, value }: { name: string; value: string }): React.JSX.Element {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
      <dt>{name}</dt>
      <dd className="min-w-0 break-words tabular-nums">{value}</dd>
    </div>
  )
}

/**
 * When to use: show a quiet compaction lifecycle entry in a transcript or context history.
 * @primitive Shared plain-text compaction disclosure with status and provider diagnostics.
 */
export function CompactionEntry({
  info,
  createdAt,
  compact = false
}: {
  info: CompactionInfo
  createdAt: number
  compact?: boolean
}): React.JSX.Element {
  const now = useNow()
  const status = compactionStatus(info.status)
  const reason = label(`chat.compaction.${info.reason}`)
  const time = relativeTime(createdAt, now)
  const exactTime = new Date(createdAt).toLocaleString()
  const Icon =
    info.status === 'running'
      ? LoaderCircleIcon
      : info.status === 'failed'
        ? TriangleAlertIcon
        : CheckIcon
  return (
    <Trace className={compact ? 'py-2 text-xs' : 'px-1 py-2'}>
      <TraceCollapsible defaultOpen={info.status === 'running'}>
        <TraceCollapsibleTrigger
          aria-label={label('chat.compaction.details', { status, reason, time: exactTime })}
        >
          <TraceLine className="flex-wrap" status={info.status === 'failed' ? 'error' : undefined}>
            <TraceIcon>
              <Icon
                className={
                  info.status === 'running' ? 'animate-spin motion-reduce:animate-none' : undefined
                }
              />
            </TraceIcon>
            <TraceTitle>{status}</TraceTitle>
            <TraceDescription className="whitespace-normal">{reason}</TraceDescription>
            <time dateTime={new Date(createdAt).toISOString()} title={exactTime}>
              <MetaText>{time}</MetaText>
            </time>
          </TraceLine>
        </TraceCollapsibleTrigger>
        {info.status === 'completed' && info.summary ? (
          <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-muted-foreground">
            {info.summary}
          </p>
        ) : null}
        {info.status === 'failed' ? (
          <p className="mt-1 whitespace-pre-wrap break-words text-destructive">
            {info.error?.message || label('chat.compaction.errorUnknown')}
          </p>
        ) : null}
        <TraceCollapsibleContent>
          <CompactionDetails info={info} />
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}

/** When to use: announce live lifecycle transitions once, without announcing history or deltas. */
export function CompactionAnnouncer({ live }: { live?: LiveCompaction }): React.JSX.Element {
  const region = useRef<HTMLParagraphElement>(null)
  const lifecycle = live ? `${live.startedAt}:${live.status}` : ''
  const previous = useRef(live?.status === 'running' ? '' : lifecycle)
  useEffect(() => {
    if (previous.current === lifecycle) return
    previous.current = lifecycle
    if (!region.current || !live) return
    region.current.textContent =
      live.status === 'running'
        ? label('chat.compaction.startedAnnouncement')
        : live.status === 'completed'
          ? label('chat.compaction.completedAnnouncement')
          : label('chat.compaction.failedAnnouncement', {
              error: live.error?.message || label('chat.compaction.errorUnknown')
            })
  }, [lifecycle, live])
  return <p ref={region} className="sr-only" role="status" aria-live="polite" aria-atomic="true" />
}
