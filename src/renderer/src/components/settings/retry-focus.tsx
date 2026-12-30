import { useEffect, useRef } from 'react'

/** Focus handoff for a Retry button that disappears while its load is pending. */
export function useRetryFocus(
  loading: boolean,
  showRetry: boolean,
  retry: () => void
): {
  statusRef: React.RefObject<HTMLDivElement | null>
  retryRef: React.RefObject<HTMLButtonElement | null>
  activateRetry: () => void
} {
  const statusRef = useRef<HTMLDivElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const intent = useRef(false)

  useEffect(() => {
    if (!intent.current) return
    if (loading) {
      statusRef.current?.focus({ preventScroll: true })
      return
    }
    if (document.activeElement !== statusRef.current) {
      intent.current = false
      return
    }
    const target = showRetry ? retryRef.current : statusRef.current
    target?.focus({ preventScroll: true })
    intent.current = false
  }, [loading, showRetry])

  const activateRetry = (): void => {
    intent.current = true
    retry()
  }

  return { statusRef, retryRef, activateRetry }
}
