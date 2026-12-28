import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type FocusEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { GaugeIcon, LoaderCircleIcon, Minimize2Icon, TriangleAlertIcon } from 'lucide-react'
import { cn } from 'cn'
import { label } from '../../../../shared/labels'
import type { ContextLoad, LiveCompaction } from '../../../../shared/context-types'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { ContextPreview } from '@/components/chat/context-preview'
import { useActiveTurns } from '@/hooks/use-active-session'
import { useAppStore } from '@/stores/app-store'
import {
  compactionStatus,
  contextBudgetUsageText,
  contextLeftPercent,
  contextThreshold,
  outstandingAdmission,
  leftPercentText,
  type ContextAdmission
} from '@/components/chat/context-format'

function indicatorValue(load: ContextLoad | undefined): string {
  const usage = load?.usage
  const percent = contextLeftPercent(usage)
  if (percent !== undefined) return leftPercentText(percent)
  return label(
    !usage && (!load || load.status === 'loading')
      ? 'chat.context.loadingIndicator'
      : 'chat.context.unknown'
  )
}

interface IndicatorControlProps {
  sessionID: string
  open: boolean
  onToggle: () => void
  description: string
  load?: ContextLoad
  live?: LiveCompaction
  outstanding?: ContextAdmission
  failed: boolean
  className?: string
  children: ReactNode
}

type PreviewOpenDetails = Parameters<
  NonNullable<ComponentProps<typeof HoverCard>['onOpenChange']>
>[1]

function useContextHoverIntent(open: boolean): {
  clear: () => void
  defer: (details: PreviewOpenDetails) => boolean
  boost: (trigger: HTMLElement) => void
  focusBoost: RefObject<boolean>
} {
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const replaying = useRef(false)
  const focusBoost = useRef(false)
  const clear = (): void => {
    clearTimeout(pending.current)
    pending.current = undefined
  }
  useLayoutEffect(() => () => clearTimeout(pending.current), [open])
  const replay = (trigger: Element): void => {
    replaying.current = true
    try {
      trigger.dispatchEvent(new MouseEvent('mouseenter'))
    } finally {
      replaying.current = false
    }
  }
  return {
    clear,
    focusBoost,
    defer: (details) => {
      if (replaying.current || focusBoost.current) return false
      details.cancel?.()
      clear()
      const trigger = details.trigger
      if (trigger) pending.current = setTimeout(() => replay(trigger), 300)
      return true
    },
    boost: (trigger) => {
      clear()
      focusBoost.current = true
      try {
        replay(trigger)
      } finally {
        focusBoost.current = false
      }
    }
  }
}

interface PreviewInteraction {
  isOpen: boolean
  dismiss: () => void
  onOpenChange: (next: boolean, details: PreviewOpenDetails) => void
  onFocus: (event: FocusEvent<HTMLButtonElement>) => void
  onBlur: () => void
  onMouseEnter: () => void
  onMouseLeave: () => void
}

function useContextPreview(open: boolean): PreviewInteraction {
  const [preview, setPreview] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  const blocked = useRef({ focus: open, hover: open })
  const intent = useContextHoverIntent(open)
  useLayoutEffect(() => {
    if (open) blocked.current = { focus: true, hover: true }
  }, [open])
  if (open !== wasOpen) {
    setWasOpen(open)
    setPreview(false)
  }
  const dismiss = (): void => {
    intent.clear()
    blocked.current = { focus: true, hover: true }
    setPreview(false)
  }
  return {
    isOpen: !open && preview,
    dismiss,
    onOpenChange: (next, details): void => {
      if (!next) {
        intent.clear()
        if (details.reason === 'escape-key') dismiss()
        else setPreview(false)
        return
      }
      const suppressed =
        details.reason === 'trigger-focus' || intent.focusBoost.current
          ? blocked.current.focus
          : blocked.current.hover
      if (open || suppressed) {
        intent.clear()
        details.cancel?.()
        return
      }
      if (details.reason === 'trigger-hover' && intent.defer(details)) return
      intent.clear()
      setPreview(true)
    },
    onFocus: (event): void => {
      if (!open && !blocked.current.focus) intent.boost(event.currentTarget)
    },
    onBlur: (): void => {
      intent.clear()
      setPreview(false)
      if (!open) blocked.current.focus = false
    },
    onMouseEnter: (): void => {
      if (!open) blocked.current.hover = false
    },
    onMouseLeave: (): void => {
      intent.clear()
      if (!open) blocked.current.hover = false
    }
  }
}

function IndicatorControl({
  sessionID,
  open,
  onToggle,
  description,
  load,
  live,
  outstanding,
  failed,
  className,
  children
}: IndicatorControlProps): React.JSX.Element {
  const preview = useContextPreview(open)
  return (
    <HoverCard
      open={preview.isOpen}
      triggerId={`context-indicator-${sessionID}`}
      onOpenChange={preview.onOpenChange}
    >
      <HoverCardTrigger
        delay={0}
        closeDelay={150}
        render={
          <Button
            id={`context-indicator-${sessionID}`}
            variant="ghost"
            size="sm"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={`context-drawer-${sessionID}`}
            aria-label={description}
            onFocus={preview.onFocus}
            onBlur={preview.onBlur}
            onMouseEnter={preview.onMouseEnter}
            onMouseLeave={preview.onMouseLeave}
            onKeyDown={(event) => {
              if (event.key === 'Escape') preview.dismiss()
            }}
            onClick={() => {
              preview.dismiss()
              onToggle()
            }}
            className={cn(
              'h-7 w-28 shrink-0 gap-1.5 whitespace-nowrap tabular-nums [&_svg]:size-4 @max-[480px]/chat-header:w-7 @max-[480px]/chat-header:px-0',
              className
            )}
          >
            {children}
          </Button>
        }
      />
      <HoverCardContent>
        <ContextPreview load={load} live={live} outstanding={outstanding} failed={failed} />
      </HoverCardContent>
    </HoverCard>
  )
}

/** When to use: open context diagnostics from a fixed-width session occupancy indicator. */
export function ContextIndicator({
  open,
  onToggle,
  admission
}: {
  open: boolean
  onToggle: () => void
  admission?: ContextAdmission
}): React.JSX.Element | null {
  const sessionID = useAppStore((state) => state.activeSessionID)
  const load = useAppStore((state) => (sessionID ? state.contextUsage[sessionID] : undefined))
  const live = useAppStore((state) => (sessionID ? state.compaction[sessionID] : undefined))
  const refresh = useAppStore((state) => state.loadContextUsage)
  const turns = useActiveTurns()
  useEffect(() => {
    if (sessionID && !useAppStore.getState().contextUsage[sessionID]) void refresh(sessionID)
  }, [sessionID, refresh])
  if (!sessionID) return null
  const usage = load?.usage
  const value = indicatorValue(load)
  const outstanding = outstandingAdmission(
    admission,
    live,
    turns.map((turn) => turn.id)
  )
  const latest = [...turns].reverse().find((turn) => turn.role === 'compaction')?.compaction
  const failed = (live ?? latest)?.status === 'failed'
  const threshold = contextThreshold(usage)
  const Icon = outstanding
    ? Minimize2Icon
    : live?.status === 'running'
      ? LoaderCircleIcon
      : failed
        ? TriangleAlertIcon
        : GaugeIcon
  const statuses: string[] = []
  if (outstanding) statuses.push(label(`chat.compaction.${outstanding.status}`))
  else if (live?.status === 'running') statuses.push(compactionStatus('running'))
  if (failed) statuses.push(compactionStatus('failed'))
  if (threshold !== 'normal') statuses.push(label(`chat.context.${threshold}`))
  if (!load || load.status === 'loading')
    statuses.push(label(usage ? 'chat.context.refreshing' : 'chat.context.loading'))
  else if (load.status === 'error') statuses.push(label('chat.context.loadFailed'))
  else if (load.status === 'unavailable') statuses.push(label('chat.context.unavailable'))
  const status = statuses.length ? statuses.join(' · ') : label('chat.context.normal')
  const description = label('chat.context.indicator', {
    usage: contextBudgetUsageText(usage),
    status
  })
  return (
    <IndicatorControl
      key={sessionID}
      sessionID={sessionID}
      open={open}
      onToggle={onToggle}
      description={description}
      load={load}
      live={live}
      outstanding={outstanding}
      failed={failed}
      className={failed ? 'text-destructive' : threshold !== 'normal' ? 'text-warning' : undefined}
    >
      <Icon
        aria-hidden
        className={
          live?.status === 'running' && !outstanding
            ? 'animate-spin motion-reduce:animate-none'
            : undefined
        }
      />
      <span className="@max-[480px]/chat-header:hidden">{value}</span>
    </IndicatorControl>
  )
}
