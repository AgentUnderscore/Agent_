import { LoaderCircleIcon, Minimize2Icon, TriangleAlertIcon } from 'lucide-react'
import type { ContextLoad, ContextUsage, LiveCompaction } from '../../../../shared/context-types'
import { label } from '../../../../shared/labels'
import { MetaText, Row, Stack } from '@/components/common'
import { ContextMetrics } from './context-breakdown'
import { ContextBudgetMeter } from './context-budget-meter'
import {
  compactionBudget,
  compactionStatus,
  contextLeftPercent,
  contextLeftTokens,
  contextModel,
  contextThreshold,
  exactCount,
  leftPercentText,
  validCount,
  type ContextAdmission
} from './context-format'

interface ContextPreviewProps {
  load?: ContextLoad
  live?: LiveCompaction
  outstanding?: ContextAdmission
  failed?: boolean
}

function PreviewSummary({
  usage,
  failed
}: {
  usage: ContextUsage
  failed?: boolean
}): React.JSX.Element {
  const budget = compactionBudget(usage)
  const percent = contextLeftPercent(usage)
  const counts = [
    ['usedLabel', usage.estimatedTotal],
    ['leftLabel', contextLeftTokens(usage)],
    ['budgetLabel', budget?.tokens]
  ] as const
  return (
    <>
      {budget ? (
        <MetaText as="p">
          {label(
            budget.compaction ? 'chat.context.previewCompaction' : 'chat.context.previewWindow'
          )}
        </MetaText>
      ) : null}
      {percent !== undefined ? (
        <p className="text-2xl font-medium tabular-nums">{leftPercentText(percent)}</p>
      ) : (
        <MetaText as="p">{label('chat.context.usageUnknown')}</MetaText>
      )}
      <ContextBudgetMeter usage={usage} failure={failed} className="mt-2" />
      {budget && percent !== undefined ? (
        <dl className="mt-3 grid grid-cols-3 gap-2">
          {counts.map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt>
                <MetaText>{label(`chat.context.${name}`)}</MetaText>
              </dt>
              <dd className="min-w-0 break-words text-sm tabular-nums">{exactCount(value)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <ContextMetrics
          variant="compact"
          rows={[[label('chat.context.estimatedTotal'), exactCount(usage.estimatedTotal)]]}
        />
      )}
    </>
  )
}

function PreviewLifecycle({
  load,
  live,
  outstanding,
  failed
}: ContextPreviewProps): React.JSX.Element {
  const threshold = contextThreshold(load?.usage)
  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-3 flex flex-col gap-1 empty:mb-0 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      {outstanding ? (
        <Row>
          <Minimize2Icon aria-hidden />
          {label(`chat.compaction.${outstanding.status}`)}
        </Row>
      ) : live?.status === 'running' ? (
        <Row>
          <LoaderCircleIcon aria-hidden className="animate-spin motion-reduce:animate-none" />
          {compactionStatus('running')}
        </Row>
      ) : null}
      {failed ? (
        <p role="alert" className="flex items-center gap-2 text-destructive">
          <TriangleAlertIcon aria-hidden />
          {compactionStatus('failed')}
        </p>
      ) : null}
      {threshold !== 'normal' ? (
        <p
          className={
            threshold === 'atTrigger' || threshold === 'atWindow'
              ? 'text-destructive'
              : 'text-warning'
          }
        >
          {label(`chat.context.${threshold}`)}
        </p>
      ) : null}
    </div>
  )
}

function PreviewMetrics({ usage }: { usage: ContextUsage }): React.JSX.Element {
  const budget = compactionBudget(usage)
  const window = usage.window
  const trigger =
    validCount(window.compactionTrigger) && window.compactionTrigger > 0
      ? window.compactionTrigger
      : undefined
  return (
    <div className="mb-3 border-t border-border/60 pt-3">
      <ContextMetrics
        variant="compact"
        rows={[
          [
            label(
              budget?.source === 'derived' ? 'chat.context.triggerDerived' : 'chat.context.trigger'
            ),
            exactCount(budget?.source === 'derived' ? budget.tokens : trigger)
          ],
          [
            label('chat.context.limit'),
            validCount(window.limit) && window.limit > 0
              ? exactCount(window.limit)
              : label('chat.context.limitUnavailable')
          ],
          [label('chat.context.reserve'), exactCount(window.reserve)],
          [label('chat.context.model'), contextModel(window.model)],
          [label('chat.context.compactionCount'), exactCount(usage.compactionCount)]
        ]}
      />
    </div>
  )
}

function PreviewLoadNote({ load }: { load?: ContextLoad }): React.JSX.Element | null {
  if (load?.status === 'ready') return null
  const error = load?.status === 'error'
  const loading = !load || load.status === 'loading'
  const message = loading
    ? label(load?.usage ? 'chat.context.refreshing' : 'chat.context.loading')
    : error
      ? load.error || label('chat.context.loadFailed')
      : label('chat.context.unavailable')
  return (
    <div className="mb-3" role={error ? 'alert' : loading ? 'status' : undefined}>
      <MetaText as="p">{message}</MetaText>
      {load?.usage && !loading ? (
        <MetaText as="p">{label('chat.context.lastAvailable')}</MetaText>
      ) : null}
    </div>
  )
}

/** When to use: peek at remaining session context, lifecycle and retained diagnostics without opening the drawer. */
export function ContextPreview(props: ContextPreviewProps): React.JSX.Element {
  const usage = props.load?.usage
  return (
    <Stack gap={0} className="min-w-0">
      {usage ? (
        <div className="mb-3 flex flex-col gap-3">
          <PreviewSummary usage={usage} failed={props.failed} />
        </div>
      ) : null}
      <PreviewLifecycle {...props} />
      {usage ? <PreviewMetrics usage={usage} /> : null}
      <PreviewLoadNote load={props.load} />
      <div className="border-t border-border/60 pt-3">
        <MetaText as="p">{label('chat.context.previewHint')}</MetaText>
      </div>
    </Stack>
  )
}
