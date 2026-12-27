import { useId } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, MousePointerClick, RotateCcw } from 'lucide-react'
import { cn } from 'cn'
import type { A2uiActionRecord, A2uiActionStatus } from '../../../../../shared/a2ui-channel'
import { label } from '../../../../../shared/labels'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import { ACTION_CARD_CLASS, ACTION_CONTEXT_CLASS, ACTION_HEADER_CLASS } from './catalog-styles'

const ACTION_ICON_CLASS = 'size-3.5 shrink-0'

function statusLabel(status: A2uiActionStatus): string {
  if (status === 'pending') return label('chat.a2ui.action.status.pending')
  if (status === 'sent') return label('chat.a2ui.action.status.sent')
  return label('chat.a2ui.action.status.failed')
}

function ActionStatusIcon({ status }: { status: A2uiActionStatus }): React.JSX.Element {
  if (status === 'pending') {
    return (
      <Loader2
        aria-hidden="true"
        className={cn(ACTION_ICON_CLASS, 'animate-spin motion-reduce:animate-none')}
      />
    )
  }
  if (status === 'sent') {
    return <CheckCircle2 aria-hidden="true" className={cn(ACTION_ICON_CLASS, 'text-primary')} />
  }
  return <AlertTriangle aria-hidden="true" className={cn(ACTION_ICON_CLASS, 'text-destructive')} />
}

function contextText(context: Record<string, unknown>): string {
  try {
    const text = JSON.stringify(context)
    if (!text || text === '{}') return ''
    return text.length > 600 ? `${text.slice(0, 597)}...` : text
  } catch {
    return ''
  }
}

/**
 * When to use: show one structured A2UI action in the transcript in place of
 * its typed user turn, with its context, delivery state and a retry for failures.
 * @primitive Structured A2UI action row in the chat transcript.
 */
export function A2uiActionCard({
  action,
  sessionID
}: {
  action: A2uiActionRecord
  sessionID?: string
}): React.JSX.Element {
  const retry = useAppStore((state) => state.retryA2uiAction)
  const errorID = useId()
  const title = label('chat.a2ui.action.title', { action: action.action })
  const context = contextText(action.context)
  const failed = action.status === 'failed'
  return (
    <article
      aria-label={title}
      className={ACTION_CARD_CLASS}
      data-a2ui-action={action.id}
      data-a2ui-action-status={action.status}
    >
      <div className={ACTION_HEADER_CLASS}>
        <MousePointerClick aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{title}</span>
        <span
          role={failed ? 'alert' : 'status'}
          aria-live={failed ? 'assertive' : 'polite'}
          aria-describedby={failed && action.error ? errorID : undefined}
          className={cn(
            'flex shrink-0 items-center gap-1 text-[11px]',
            failed ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          <ActionStatusIcon status={action.status} />
          {statusLabel(action.status)}
        </span>
      </div>
      {context ? (
        <code
          tabIndex={0}
          aria-label={label('chat.a2ui.action.context')}
          className={ACTION_CONTEXT_CLASS}
        >
          {context}
        </code>
      ) : null}
      {action.error ? (
        <p id={errorID} className="text-[11px] text-destructive">
          {action.error}
        </p>
      ) : null}
      {action.status === 'failed' && sessionID ? (
        <div className="flex">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void retry(sessionID, action.id)}
          >
            <RotateCcw aria-hidden="true" />
            {label('chat.a2ui.action.retry')}
          </Button>
        </div>
      ) : null}
    </article>
  )
}
