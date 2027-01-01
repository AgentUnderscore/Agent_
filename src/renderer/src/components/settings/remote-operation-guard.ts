import { useRef, useState } from 'react'

/** One mutually exclusive remote profile operation. */
export type RemoteOperation = 'refresh' | 'save' | 'set' | 'clear'

/** Shared mutual-exclusion guard for remote profile operations. */
export interface RemoteOperationGuard {
  /** Operation currently holding the guard, or null. */
  pending: RemoteOperation | null
  /** Claim the guard for one operation; null when another is pending. */
  begin: (operation: RemoteOperation) => number | null
  /** True when the token still owns the guard, so its result is not stale. */
  isCurrent: (token: number) => boolean
  /** True while any operation holds the guard. */
  isBusy: () => boolean
  /** Release the guard when the token still owns it. */
  end: (token: number) => void
}

/**
 * When to use: serializing remote participant refresh, save and credential
 * operations so a slow completion cannot apply over a newer baseline.
 */
export function useRemoteOperationGuard(): RemoteOperationGuard {
  const [pending, setPending] = useState<RemoteOperation | null>(null)
  const owner = useRef<number | null>(null)
  const counter = useRef(0)

  const begin = (operation: RemoteOperation): number | null => {
    if (owner.current !== null) return null
    counter.current += 1
    const token = counter.current
    owner.current = token
    setPending(operation)
    return token
  }

  const isCurrent = (token: number): boolean => owner.current === token

  const isBusy = (): boolean => owner.current !== null

  const end = (token: number): void => {
    if (owner.current !== token) return
    owner.current = null
    setPending(null)
  }

  return { pending, begin, isCurrent, isBusy, end }
}
