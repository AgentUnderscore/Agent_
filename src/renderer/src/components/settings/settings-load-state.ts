import { useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import { useRetryFocus } from './retry-focus'

/**
 * When to use: mounting a settings loader that needs pending state, Retry and focus handoff to Retry.
 */
export function useSettingsLoadState(
  options: {
    showRetryExtra?: boolean
    onRetry?: () => void
  } = {}
): {
  loading: boolean
  loadError: string | null
  attempt: number
  setLoading: Dispatch<SetStateAction<boolean>>
  setLoadError: Dispatch<SetStateAction<string | null>>
  retry: () => void
  statusRef: RefObject<HTMLDivElement | null>
  retryRef: RefObject<HTMLButtonElement | null>
  activateRetry: () => void
} {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const retry = (): void => {
    if (loading) return
    setLoading(true)
    setLoadError(null)
    options.onRetry?.()
    setAttempt((value) => value + 1)
  }

  const showRetry = !loading && (loadError !== null || options.showRetryExtra === true)
  const { statusRef, retryRef, activateRetry } = useRetryFocus(loading, showRetry, retry)
  return {
    loading,
    loadError,
    attempt,
    setLoading,
    setLoadError,
    retry,
    statusRef,
    retryRef,
    activateRetry
  }
}
