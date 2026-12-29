/**
 * Presenting the embedded browser as the host's own Chrome.
 *
 * Why a module: the browser view, any popup or research surface and the session's
 * request headers must all agree on one host profile, so the detection and the
 * header projection live together instead of being copied per caller. The profile
 * detector comes from the Hypagon stealth SDK: it prefers the installed Chrome and
 * builds a UA and client hints from the runtime's own Chromium version, so the
 * claimed version matches Electron's TLS and HTTP/2 fingerprint.
 */
import type { Session, WebContents } from 'electron'
import {
  detectHostBrowserProfile,
  type HostBrowserProfile
} from '@hyperbolictonic/hypagon-stealth'

/** When to use: identify the host browser profile to present matching UA and client hints. */
export { detectHostBrowserProfile }
export type { HostBrowserProfile }

/** When to use: any request the embedded browser makes — the UA and client hints that go with it. */
export function stealthHeaders(
  profile: HostBrowserProfile,
  options: { mobile?: boolean } = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': profile.userAgent,
    'sec-ch-ua': profile.secChUa,
    'sec-ch-ua-platform': profile.secChUaPlatform
  }
  if (options.mobile !== false) headers['sec-ch-ua-mobile'] = '?0'
  return headers
}

/** When to use: the browser session — install the host-profile request headers once. */
export function applyStealthHeaders(
  session: Pick<Session, 'webRequest'>,
  profile: HostBrowserProfile,
  options: { mobile?: boolean } = {}
): void {
  session.webRequest.onBeforeSendHeaders((details, callback) => {
    Object.assign(details.requestHeaders, stealthHeaders(profile, options))
    callback({ requestHeaders: details.requestHeaders })
  })
}

/** When to use: a WebContents that must present as the host browser — UA plus client hints. */
export function applyHostProfile(
  wc: Pick<WebContents, 'setUserAgent' | 'session'>,
  profile: HostBrowserProfile
): void {
  wc.setUserAgent(profile.userAgent)
  applyStealthHeaders(wc.session, profile)
}
