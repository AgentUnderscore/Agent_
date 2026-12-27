import { useEffect, useRef, useState } from 'react'
import { ArrowLeftIcon, ArrowRightIcon, GlobeIcon, RotateCwIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  EMPTY_BROWSER_STATE,
  type BrowserBounds,
  type BrowserState
} from '../../../../shared/browser'
import { label } from '../../../../shared/labels'
import { EmptyPane } from './empty-pane'

const OVERLAY_SELECTOR =
  '[data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"], [data-slot="context-menu-content"]'

/** Keep the native view aligned with its renderer-owned viewport. */
function useBrowserViewport(): React.RefObject<HTMLDivElement | null> {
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
      void window.api.browserSetBounds({ bounds }).catch(() => undefined)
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
      void window.api.browserSetBounds({ bounds: null }).catch(() => undefined)
    }
  }, [])

  return viewportRef
}

/** Address editing and history commands for the native browser. */
function BrowserToolbar({
  browser,
  onState
}: {
  browser: BrowserState
  onState: (state: BrowserState) => void
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const [previousUrl, setPreviousUrl] = useState(browser.url)
  if (previousUrl !== browser.url) {
    setPreviousUrl(browser.url)
    setDraft(browser.url)
  }
  const actions = [
    {
      action: 'back',
      icon: ArrowLeftIcon,
      disabled: !browser.canGoBack,
      name: label('browser.back')
    },
    {
      action: 'forward',
      icon: ArrowRightIcon,
      disabled: !browser.canGoForward,
      name: label('browser.forward')
    },
    {
      action: browser.loading ? 'stop' : 'reload',
      icon: browser.loading ? XIcon : RotateCwIcon,
      disabled: false,
      name: browser.loading ? label('browser.stop') : label('browser.reload')
    }
  ] as const

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (!draft.trim()) return
        void window.api
          .browserNavigate({ url: draft })
          .then(onState)
          .catch(() => undefined)
      }}
      className="flex h-10 shrink-0 items-center gap-1 border-b border-border/60 px-2"
    >
      {actions.map(({ action, icon: Icon, disabled, name }) => (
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
              .browserCommand({ action })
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
        autoComplete="off"
        spellCheck={false}
        className="h-7 min-w-0 flex-1 text-xs"
      />
      <span role="status" className="sr-only">
        {browser.loading ? label('browser.loading') : ''}
      </span>
    </form>
  )
}

/**
 * The built-in browser: a URL bar and history controls around a native view
 * the main process places over the viewport box.
 * @surface panel.browser - Built-in browser with an address bar the agent can drive.
 */
export function BrowserPane(): React.JSX.Element {
  const [browser, setBrowser] = useState<BrowserState>(EMPTY_BROWSER_STATE)
  const viewportRef = useBrowserViewport()

  useEffect(() => {
    const unsubscribe = window.api.onBrowserState(setBrowser)
    void window.api
      .browserState()
      .then(setBrowser)
      .catch(() => undefined)
    return unsubscribe
  }, [])

  return (
    <div className="panel-column">
      <BrowserToolbar browser={browser} onState={setBrowser} />
      {browser.error ? (
        <div
          role="alert"
          className="shrink-0 border-b border-border/60 bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
        >
          {label('browser.loadError', { message: browser.error })}
        </div>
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
