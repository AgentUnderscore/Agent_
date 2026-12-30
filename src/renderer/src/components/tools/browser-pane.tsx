import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  GlobeIcon,
  RotateCwIcon,
  TriangleAlertIcon,
  XIcon,
  type LucideIcon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAppStore } from '@/stores/app-store'
import {
  EMPTY_BROWSER_STATE,
  browserSessionKey,
  type BrowserAction,
  type BrowserBounds,
  type BrowserControl,
  type BrowserHumanReplyInput,
  type BrowserHumanRequest,
  type BrowserState
} from '../../../../shared/browser'
import { label } from '../../../../shared/labels'
import { EmptyPane } from './empty-pane'

const OVERLAY_SELECTOR =
  '[data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"], [data-slot="context-menu-content"]'

/** Keep one session's native view aligned with its renderer-owned viewport. */
function useBrowserViewport(sessionID: string): React.RefObject<HTMLDivElement | null> {
  const viewportRef = useRef<HTMLDivElement>(null)
  const lastBounds = useRef<string | undefined>(undefined)

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    let frame: number | undefined
    lastBounds.current = undefined
    const measure = (): void => {
      frame = undefined
      const rect = viewport.getBoundingClientRect()
      const covered = document.querySelector(OVERLAY_SELECTOR) !== null
      const bounds: BrowserBounds | null =
        covered || rect.width < 1 || rect.height < 1
          ? null
          : {
              x: Math.round(rect.left),
              y: Math.round(rect.top),
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            }
      const serialized = JSON.stringify(bounds)
      if (serialized === lastBounds.current) return
      lastBounds.current = serialized
      void window.api.browserSetBounds({ sessionID, bounds }).catch(() => undefined)
    }
    const schedule = (): void => {
      if (frame === undefined) frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(viewport)
    const overlayObserver = new MutationObserver(schedule)
    overlayObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-open', 'data-closed', 'hidden']
    })
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      observer.disconnect()
      overlayObserver.disconnect()
      window.removeEventListener('resize', schedule)
      void window.api.browserSetBounds({ sessionID, bounds: null }).catch(() => undefined)
    }
  }, [sessionID])

  return viewportRef
}

/** History and loading commands, disabled while the agent drives the page. */
function browserHistoryActions(
  browser: BrowserState,
  locked: boolean
): Array<{ action: BrowserAction; icon: LucideIcon; disabled: boolean; name: string }> {
  return [
    {
      action: 'back',
      icon: ArrowLeftIcon,
      disabled: locked || !browser.canGoBack,
      name: label('browser.back')
    },
    {
      action: 'forward',
      icon: ArrowRightIcon,
      disabled: locked || !browser.canGoForward,
      name: label('browser.forward')
    },
    {
      action: browser.loading ? 'stop' : 'reload',
      icon: browser.loading ? XIcon : RotateCwIcon,
      disabled: locked,
      name: browser.loading ? label('browser.stop') : label('browser.reload')
    }
  ]
}

/** Explicit handoff between the agent's tools and the person at the panel. */
function BrowserControlButton({
  sessionID,
  control,
  onState
}: {
  sessionID: string
  control: BrowserControl
  onState: (state: BrowserState) => void
}): React.JSX.Element {
  const [pending, setPending] = useState(false)
  return (
    <Button
      type="button"
      variant={control === 'agent' ? 'outline' : 'secondary'}
      size="sm"
      className="h-7 shrink-0"
      disabled={pending}
      aria-busy={pending}
      onClick={() => {
        if (pending) return
        setPending(true)
        void window.api
          .browserSetControl({ sessionID, control: control === 'agent' ? 'user' : 'agent' })
          .then(onState)
          .catch(() => undefined)
          .finally(() => setPending(false))
      }}
    >
      {control === 'agent' ? label('browser.takeOver') : label('browser.handBack')}
    </Button>
  )
}

/** Address editing, history commands and control handoff for the native browser. */
function BrowserToolbar({
  sessionID,
  browser,
  onState
}: {
  sessionID: string
  browser: BrowserState
  onState: (state: BrowserState) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const [previousUrl, setPreviousUrl] = useState(browser.url)
  if (previousUrl !== browser.url) {
    setPreviousUrl(browser.url)
    setDraft(browser.url)
  }
  const locked = browser.control === 'agent'

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (locked || !draft.trim()) return
        void window.api
          .browserNavigate({ sessionID, url: draft })
          .then(onState)
          .catch(() => undefined)
      }}
      className="flex h-10 shrink-0 items-center gap-1 border-b border-border/60 px-2"
    >
      {browserHistoryActions(browser, locked).map(({ action, icon: Icon, disabled, name }) => (
        <Button
          key={action}
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 shrink-0"
          aria-label={name}
          title={name}
          disabled={disabled}
          onClick={() => {
            void window.api
              .browserCommand({ sessionID, action })
              .then(onState)
              .catch(() => undefined)
          }}
        >
          <Icon className="size-3.5" />
        </Button>
      ))}
      <Input
        aria-label={label('browser.address')}
        placeholder={label('browser.addressPlaceholder')}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        disabled={locked}
        autoComplete="off"
        spellCheck={false}
        className="h-7 min-w-0 flex-1 text-xs"
      />
      <BrowserControlButton sessionID={sessionID} control={browser.control} onState={onState} />
      <span role="status" className="sr-only">
        {browser.loading ? label('browser.loading') : ''}
      </span>
    </form>
  )
}

/** Submit one request's answer without optimistically clearing authoritative state. */
function useBrowserHumanReply(
  sessionID: string,
  request: BrowserHumanRequest,
  onState: (state: BrowserState) => void
): {
  pending: BrowserHumanReplyInput['decision'] | null
  error: boolean
  reply: (decision: BrowserHumanReplyInput['decision']) => Promise<void>
} {
  const submitting = useRef(false)
  const [pending, setPending] = useState<BrowserHumanReplyInput['decision'] | null>(null)
  const [error, setError] = useState(false)

  const reply = async (decision: BrowserHumanReplyInput['decision']): Promise<void> => {
    if (submitting.current) return
    submitting.current = true
    setPending(decision)
    setError(false)
    try {
      const accepted = await window.api.browserReplyHuman({ sessionID, id: request.id, decision })
      if (!accepted) setError(true)
      onState(await window.api.browserState(sessionID))
    } catch {
      setError(true)
      try {
        onState(await window.api.browserState(sessionID))
      } catch {
        // Keep the request visible; the user can retry.
      }
    } finally {
      submitting.current = false
      setPending(null)
    }
  }

  return { pending, error, reply }
}

/** Keep help-request controls in layout above, rather than over, the native page. */
function BrowserHumanBanner({
  sessionID,
  request,
  onState
}: {
  sessionID: string
  request: BrowserHumanRequest
  onState: (state: BrowserState) => void
}): React.JSX.Element {
  const remaining = (): number => Math.max(0, Math.ceil((request.expiresAt - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(remaining)
  const { pending, error, reply } = useBrowserHumanReply(sessionID, request, onState)

  useEffect(() => {
    const interval = window.setInterval(() => {
      setSeconds(Math.max(0, Math.ceil((request.expiresAt - Date.now()) / 1000)))
    }, 1000)
    return () => window.clearInterval(interval)
  }, [request.expiresAt])

  return (
    <div className="flex shrink-0 flex-col gap-2 border-b border-border/60 bg-warning/10 px-3 py-2 text-xs text-foreground">
      <div role="alert" className="flex min-w-0 flex-col gap-1 leading-snug">
        <div className="flex items-start gap-2 font-semibold">
          <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-warning" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{label('browser.human.title')}</span>
        </div>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{request.reason}</p>
        <p className="text-muted-foreground [overflow-wrap:anywhere]">
          {label('browser.human.hint')}
        </p>
      </div>
      <div aria-busy={pending !== null} className="flex w-full flex-wrap items-center gap-2">
        <Button size="sm" disabled={pending !== null} onClick={() => void reply('resolved')}>
          {pending === 'resolved' ? label('browser.human.resolving') : label('browser.human.done')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={pending !== null}
          onClick={() => void reply('cancelled')}
        >
          {pending === 'cancelled'
            ? label('browser.human.cancelling')
            : label('browser.human.cancel')}
        </Button>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {label('browser.human.remaining', { seconds })}
        </span>
        <span role="status" className="sr-only">
          {pending ? label('browser.human.pending') : ''}
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {label('settings.general.error')}
        </p>
      ) : null}
    </div>
  )
}

/** Subscribe to one session's browser state and drop late results from other sessions. */
function useBrowserSession(): {
  sessionID: string
  browser: BrowserState
  applyState: (update: BrowserState | ((current: BrowserState) => BrowserState)) => void
} {
  const activeSessionID = useAppStore((state) => state.activeSessionID)
  const sessionID = browserSessionKey(activeSessionID)
  const [shownSession, setShownSession] = useState(sessionID)
  const [browser, setBrowser] = useState<BrowserState>(EMPTY_BROWSER_STATE)
  if (shownSession !== sessionID) {
    setShownSession(sessionID)
    setBrowser(EMPTY_BROWSER_STATE)
  }

  useEffect(() => {
    let alive = true
    const unsubscribe = window.api.onBrowserState((update) => {
      if (update.sessionID === sessionID) setBrowser(update.state)
    })
    void window.api
      .browserState(sessionID)
      .then((state) => {
        if (alive) setBrowser(state)
      })
      .catch(() => undefined)
    return () => {
      alive = false
      unsubscribe()
    }
  }, [sessionID])

  const applyState = (update: BrowserState | ((current: BrowserState) => BrowserState)): void => {
    if (browserSessionKey(useAppStore.getState().activeSessionID) !== sessionID) return
    setBrowser(update)
  }

  return { sessionID, browser, applyState }
}

/**
 * The built-in browser: a URL bar and history controls around a native view
 * the main process places over the viewport box.
 * @surface panel.browser - Built-in browser with an address bar the agent can drive.
 */
export function BrowserPane(): React.JSX.Element {
  const { sessionID, browser, applyState } = useBrowserSession()
  const viewportRef = useBrowserViewport(sessionID)

  return (
    <div className="panel-column">
      <BrowserToolbar
        key={sessionID}
        sessionID={sessionID}
        browser={browser}
        onState={applyState}
      />
      {browser.control === 'user' ? (
        <div
          role="status"
          className="shrink-0 border-b border-border/60 bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground"
        >
          {label('browser.takenOver')}
        </div>
      ) : null}
      {browser.error ? (
        <div
          role="alert"
          className="shrink-0 border-b border-border/60 bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
        >
          {label('browser.loadError', { message: browser.error })}
        </div>
      ) : null}
      {browser.human ? (
        <BrowserHumanBanner
          key={browser.human.id}
          sessionID={sessionID}
          request={browser.human}
          onState={(state) =>
            applyState((current) => (current.human?.id === browser.human?.id ? state : current))
          }
        />
      ) : null}
      <div
        ref={viewportRef}
        data-slot="browser-viewport"
        className="relative min-h-0 flex-1 overflow-hidden"
      >
        {!browser.url ? (
          <EmptyPane
            icon={<GlobeIcon />}
            title={label('module.browser.name')}
            description={label('browser.empty')}
          />
        ) : null}
      </div>
    </div>
  )
}
