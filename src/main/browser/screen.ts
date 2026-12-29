/**
 * Browser-side adapter for the main-process screen service.
 *
 * Content-returning browser tools attach the compact report under a top-level
 * `screen` field of their JSON payload. The report is trusted boilerplate and
 * structured findings; page text stays in the payload's own text fields.
 */

import type { ScreenRequest, ScreenVerdict } from '../screen/contracts'
import { SCREEN_UNSCREENED_NOTE, toScreenReport, type ScreenReport } from '../screen/report'

/** When to use: the browser bridge's view of the screen service, injected so browser tests fake it. */
export type BrowserScreen = (request: ScreenRequest) => Promise<ScreenVerdict>

/** When to use: the minimal browser shape needed to read the current URL for screen provenance. */
export interface ScreenableBrowser {
  screen: BrowserScreen
  state(): { url: string }
}

function unscreenedReport(): ScreenReport {
  return { decision: 'unscreened', screened: false, note: SCREEN_UNSCREENED_NOTE }
}

/**
 * When to use: screening text a browser tool is about to return and getting the
 * compact report, or null when screening is not configured, is disabled in
 * settings or there is no text. A screening failure never breaks the tool
 * reply; it returns an unscreened report.
 */
export async function screenBrowserContent(
  source: ScreenableBrowser,
  text: string
): Promise<ScreenReport | null> {
  if (!text.trim()) return null
  if (typeof source.screen !== 'function') return unscreenedReport()
  try {
    const verdict = await source.screen({
      surface: 'browser_page',
      source: source.state().url,
      text
    })
    return toScreenReport(verdict)
  } catch {
    return unscreenedReport()
  }
}

/** When to use: joining untrusted text fields (title and body) into the one string a browser tool screens. */
export function screenText(...parts: unknown[]): string {
  return parts
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join('\n')
}

/** When to use: attaching a screen report to a browser tool payload without changing it when screening is off. */
export async function withScreenReport<T extends Record<string, unknown>>(
  source: ScreenableBrowser,
  payload: T,
  text: string
): Promise<T & { screen?: ScreenReport }> {
  const report = await screenBrowserContent(source, text)
  return report ? { ...payload, screen: report } : payload
}
