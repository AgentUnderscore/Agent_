import type { ContextUsage } from '../../../shared/context-types'
import { toContextUsage } from '../normalize/context-usage'
import type { OpenCodeConnection } from './connection'

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

/** How long the context read may wait before the indicator treats it as unavailable. */
const TIMEOUT_MS = 15_000

/**
 * When to use: read the active epoch's context occupancy and breakdown from
 * OpenCode's experimental context-usage endpoint. A failure or missing session
 * yields null, because the indicator is optional and must not break selection.
 */
export async function contextUsage(
  connection: OpenCodeConnection,
  sessionID: string,
  fetcher: Fetcher = fetch
): Promise<ContextUsage | null> {
  const { url, headers } = await connection.endpoint()
  const response = await fetcher(
    `${url}/api/experimental/session/${encodeURIComponent(sessionID)}/context/usage`,
    { headers, signal: AbortSignal.timeout(TIMEOUT_MS) }
  )
  if (response.status === 404) return null
  if (!response.ok) {
    throw new Error(`Context usage request failed (${response.status})`)
  }
  const body = (await response.json()) as { data?: unknown }
  return toContextUsage(body?.data)
}
