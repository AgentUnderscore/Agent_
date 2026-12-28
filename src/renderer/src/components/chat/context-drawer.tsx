import { useEffect, useRef, useState, type RefObject } from 'react'
import { XIcon } from 'lucide-react'
import type { CompactionInfo, LiveCompaction } from '../../../../shared/context-types'
import type { ChatTurn } from '../../../../shared/types'
import { label } from '../../../../shared/labels'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { shadowedCompaction, visibleLiveCompaction } from '@/lib/compaction'
import { useAppStore } from '@/stores/app-store'
import { CompactionEntry } from './compaction-entry'
import { ContextBreakdown, ContextSection } from './context-breakdown'
import { exactCount, outstandingAdmission, type ContextAdmission } from './context-format'

const NO_TURNS: ChatTurn[] = []

interface CompactionAdmissionState {
  admitPending: boolean
  outstanding?: ContextAdmission
  running: boolean
  action: 'requesting' | 'queued' | 'running' | 'compact'
  disabled: boolean
  reason?: string
  error?: string
  request: () => Promise<void>
}

function CompactionHistory({
  turns,
  live
}: {
  turns: ChatTurn[]
  live?: LiveCompaction
}): React.JSX.Element {
  const visible = visibleLiveCompaction(turns, live)
  const shadowed = shadowedCompaction(turns, live)
  const persisted = turns
    .filter((turn) => turn.role === 'compaction' && turn.compaction && turn.id !== shadowed?.id)
    .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
  const count = persisted.length + (visible ? 1 : 0)
  return (
    <ContextSection title={`${label('chat.compaction.history')} (${exactCount(count)})`} open>
      {count === 0 ? (
        <p className="text-muted-foreground">{label('chat.compaction.historyEmpty')}</p>
      ) : null}
      <div className="divide-y divide-border/60 text-sm">
        {visible ? (
          <CompactionEntry
            key={`live:${visible.startedAt}`}
            info={{ ...visible, summary: visible.text }}
            createdAt={visible.startedAt}
            compact
          />
        ) : null}
        {persisted.map((turn) => (
          <CompactionEntry
            key={turn.id}
            info={turn.compaction as CompactionInfo}
            createdAt={turn.createdAt}
            compact
          />
        ))}
      </div>
    </ContextSection>
  )
}

function ContextLoadStatus({ sessionID }: { sessionID: string }): React.JSX.Element | null {
  const load = useAppStore((state) => state.contextUsage[sessionID])
  const refresh = useAppStore((state) => state.loadContextUsage)
  if (load?.status === 'ready') return null
  if (!load || load.status === 'loading')
    return (
      <p role="status" className="mb-3 text-muted-foreground">
        {label(load?.usage ? 'chat.context.refreshing' : 'chat.context.loading')}
      </p>
    )
  return (
    <div className="mb-3 flex flex-col items-start gap-2">
      <p
        role={load.status === 'error' ? 'alert' : undefined}
        className="break-words text-muted-foreground"
      >
        {load.status === 'error'
          ? load.error || label('chat.context.loadFailed')
          : label('chat.context.unavailable')}
      </p>
      <Button variant="outline" size="sm" onClick={() => void refresh(sessionID)}>
        {label('chat.context.refresh')}
      </Button>
    </div>
  )
}

function useCompactionAdmission({
  sessionID,
  hasSession,
  turns,
  live,
  onAdmissionChange
}: {
  sessionID: string
  hasSession: boolean
  turns: ChatTurn[]
  live?: LiveCompaction
  onAdmissionChange: (admission: ContextAdmission | undefined) => void
}): CompactionAdmissionState {
  const connected = useAppStore((state) => state.status.status === 'connected')
  const compact = useAppStore((state) => state.compactSession)
  const [admission, setAdmission] = useState<ContextAdmission>()
  const [error, setError] = useState<string>()
  const outstanding = outstandingAdmission(
    admission,
    live,
    turns.map((turn) => turn.id)
  )
  if (admission?.status === 'queued' && !outstanding) setAdmission(undefined)
  const admitPending = outstanding?.status === 'requesting'
  const running = live?.status === 'running'
  const action = admitPending
    ? 'requesting'
    : outstanding
      ? 'queued'
      : running
        ? 'running'
        : 'compact'
  const disabled = !!outstanding || running || !connected || !hasSession || turns.length === 0
  const reason = !hasSession
    ? label('chat.context.sessionMissing')
    : !connected
      ? label('chat.compaction.disconnected')
      : turns.length === 0
        ? label('chat.compaction.empty')
        : undefined
  const request = async (): Promise<void> => {
    if (disabled) return
    const pending: ContextAdmission = { status: 'requesting', baseline: live }
    setError(undefined)
    setAdmission(pending)
    onAdmissionChange(pending)
    try {
      const { id } = await compact(sessionID)
      const queued: ContextAdmission = { ...pending, status: 'queued', id }
      setAdmission(queued)
      onAdmissionChange(queued)
    } catch (failure) {
      setAdmission(undefined)
      onAdmissionChange(undefined)
      setError(
        failure instanceof Error && failure.message
          ? failure.message
          : label('chat.compaction.requestFailed')
      )
    }
  }
  return { admitPending, outstanding, running, action, disabled, reason, error, request } as const
}

function DrawerFocus({ id }: { id: string }): null {
  useEffect(() => {
    document.getElementById(id)?.focus()
  }, [id])
  return null
}

function ContextDrawerHeader({
  sessionID,
  title,
  titleRef,
  admitPending,
  onClose
}: {
  sessionID: string
  title?: string
  titleRef: RefObject<HTMLHeadingElement | null>
  admitPending: boolean
  onClose: () => void
}): React.JSX.Element {
  return (
    <header className="relative shrink-0 px-4 pt-4 pb-2 pe-12">
      <SheetTitle id={`context-drawer-title-${sessionID}`} ref={titleRef} tabIndex={-1}>
        {label('chat.context.title')}
      </SheetTitle>
      <SheetDescription className="truncate">
        {title ?? label('chat.context.sessionMissing')}
      </SheetDescription>
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-3 right-3"
        disabled={admitPending}
        aria-label={label('common.close')}
        onClick={onClose}
      >
        <XIcon />
      </Button>
    </header>
  )
}

/**
 * When to use: inspect session context usage and request compaction without leaving the conversation.
 * @surface session.context - Inspect session context usage and compaction history.
 * @chrome detail - Right-side Sheet with fixed chrome and one scrolling diagnostics body.
 */
export function ContextDrawer({
  sessionID,
  open,
  onOpenChange,
  onAdmissionChange
}: {
  sessionID: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdmissionChange: (admission: ContextAdmission | undefined) => void
}): React.JSX.Element {
  const session = useAppStore((state) => state.sessions.find((item) => item.id === sessionID))
  const turns = useAppStore((state) => state.turns[sessionID] ?? NO_TURNS)
  const live = useAppStore((state) => state.compaction[sessionID])
  const usage = useAppStore((state) => state.contextUsage[sessionID]?.usage)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const { admitPending, outstanding, running, action, disabled, reason, error, request } =
    useCompactionAdmission({ sessionID, hasSession: !!session, turns, live, onAdmissionChange })
  const previousOpen = useRef(open)
  useEffect(() => {
    if (previousOpen.current && !open) {
      document.getElementById(`context-indicator-${sessionID}`)?.focus()
    }
    previousOpen.current = open
  }, [open, sessionID])
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!admitPending) onOpenChange(next)
      }}
    >
      {open ? (
        <SheetContent
          id={`context-drawer-${sessionID}`}
          side="right"
          showCloseButton={false}
          initialFocus={titleRef}
          finalFocus={false}
          className="gap-0 overflow-hidden p-0 motion-reduce:transition-none data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
        >
          <DrawerFocus id={`context-drawer-title-${sessionID}`} />
          <ContextDrawerHeader
            sessionID={sessionID}
            title={session?.title}
            titleRef={titleRef}
            admitPending={admitPending}
            onClose={() => onOpenChange(false)}
          />
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {session ? <ContextLoadStatus sessionID={sessionID} /> : null}
            <ContextBreakdown usage={usage} />
            <CompactionHistory turns={turns} live={live} />
          </div>
          <footer className="shrink-0 border-t bg-muted px-4 py-3">
            {error ? (
              <p role="alert" className="mb-2 whitespace-pre-wrap break-words text-destructive">
                {error}
              </p>
            ) : null}
            {reason ? <p className="mb-2 text-sm text-muted-foreground">{reason}</p> : null}
            {outstanding || running ? (
              <p role="status" className="mb-2 text-sm text-muted-foreground">
                {label(`chat.compaction.${action}`)}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={admitPending} onClick={() => onOpenChange(false)}>
                {label('common.close')}
              </Button>
              <Button disabled={disabled} onClick={() => void request()}>
                {label(`chat.compaction.${action}`)}
              </Button>
            </div>
          </footer>
        </SheetContent>
      ) : null}
    </Sheet>
  )
}
