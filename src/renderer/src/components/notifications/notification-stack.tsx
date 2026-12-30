import { useEffect, useRef } from 'react'

/**
 * Fixed bottom-right stack for app-wide notices; the wrapper ignores pointer
 * events while each notice stays interactive.
 * @primitive Shared bottom-right notification stack.
 */
export function NotificationStack({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-h-[calc(100svh-32px)] w-[min(360px,calc(100vw-32px))] flex-col gap-2 overflow-y-auto">
      {children}
    </div>
  )
}

/** Return focus to the app shell; notices restore it when their focused action leaves. */
function focusShell(): void {
  const shell = document.getElementById('app-shell')
  if (shell instanceof HTMLElement) shell.focus({ preventScroll: true })
}

/** A tracked action that has left the page or been disabled no longer holds focus. */
function isStaleAction(element: Element | null): boolean {
  if (element === null) return false
  if (!element.isConnected) return true
  return element instanceof HTMLButtonElement && element.disabled
}

/** True when focus has fallen back to the document rather than another control. */
function focusFellBack(): boolean {
  const active = document.activeElement
  return active === null || active === document.body
}

/**
 * Non-modal notice surface that returns focus to the app shell when it unmounts
 * or when the focused action inside it disappears or becomes disabled.
 * @primitive Shared non-modal notice surface with focus restoration.
 */
export function NoticeShell({
  labelText,
  focusRef,
  children
}: {
  labelText: string
  focusRef: React.RefObject<boolean>
  children: React.ReactNode
}): React.JSX.Element {
  const asideRef = useRef<HTMLElement>(null)
  const lastFocusedRef = useRef<Element | null>(null)

  useEffect(
    () => () => {
      if (!focusRef.current) return
      focusRef.current = false
      focusShell()
    },
    [focusRef]
  )

  useEffect(() => {
    if (!focusRef.current) return
    const aside = asideRef.current
    if (aside === null) return
    const active = document.activeElement
    if (active instanceof Node && aside.contains(active)) return
    if (!focusFellBack()) {
      focusRef.current = false
      return
    }
    const tracked = lastFocusedRef.current
    if (!isStaleAction(tracked)) {
      focusRef.current = false
      return
    }
    focusRef.current = false
    focusShell()
  })

  return (
    <aside
      ref={asideRef}
      aria-label={labelText}
      className="pointer-events-auto flex w-full min-w-0 shrink-0 flex-col gap-2 rounded-lg border border-border bg-popover p-3 text-sm text-popover-foreground shadow-lg"
      onFocus={(event) => {
        focusRef.current = true
        lastFocusedRef.current = event.target instanceof Element ? event.target : null
      }}
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next instanceof Node && event.currentTarget.contains(next)) return
        const tracked = lastFocusedRef.current
        if (next !== null || !isStaleAction(tracked)) {
          focusRef.current = false
          return
        }
        if (focusFellBack()) {
          focusRef.current = false
          focusShell()
        }
      }}
    >
      {children}
    </aside>
  )
}
