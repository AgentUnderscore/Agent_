import { describe, expect, it } from 'vitest'
import {
  applyHostProfile,
  detectHostBrowserProfile,
  stealthHeaders,
  type HostBrowserProfile
} from './host-profile'

const PROFILE: HostBrowserProfile = {
  name: 'Google Chrome',
  version: '146.0.7000.10',
  majorVersion: '146',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.7000.10 Safari/537.36',
  secChUa: '"Google Chrome";v="146", "Chromium";v="146", "Not_A Brand";v="24"',
  secChUaPlatform: '"Windows"',
  platformName: 'Windows'
}

function fakeSession(): {
  webRequest: { onBeforeSendHeaders: (callback: unknown) => void }
  send: (headers: Record<string, string>) => Record<string, string>
} {
  let listener:
    | ((details: { requestHeaders: Record<string, string> }, callback: (next: unknown) => void) => void)
    | null = null
  return {
    webRequest: {
      onBeforeSendHeaders: (callback: unknown) => {
        listener = callback as typeof listener
      }
    },
    send: (headers) => {
      let out: Record<string, string> = {}
      listener?.({ requestHeaders: { ...headers } }, (next) => {
        const response = next as { requestHeaders: Record<string, string> }
        out = response.requestHeaders
      })
      return out
    }
  }
}

describe('host browser profile presentation', () => {
  it('projects the UA and matching client hints, with the mobile hint on by default', () => {
    expect(stealthHeaders(PROFILE)).toEqual({
      'User-Agent': PROFILE.userAgent,
      'sec-ch-ua': PROFILE.secChUa,
      'sec-ch-ua-platform': PROFILE.secChUaPlatform,
      'sec-ch-ua-mobile': '?0'
    })
    expect(stealthHeaders(PROFILE, { mobile: false })).not.toHaveProperty('sec-ch-ua-mobile')
  })

  it('applies the UA to the WebContents and the client hints to its session', () => {
    const session = fakeSession()
    const agents: string[] = []
    const wc = {
      setUserAgent: (agent: string) => {
        agents.push(agent)
      },
      session
    }
    applyHostProfile(wc as never, PROFILE)

    expect(agents).toEqual([PROFILE.userAgent])
    expect(session.send({ Accept: 'text/html' })).toEqual({
      Accept: 'text/html',
      'User-Agent': PROFILE.userAgent,
      'sec-ch-ua': PROFILE.secChUa,
      'sec-ch-ua-platform': PROFILE.secChUaPlatform,
      'sec-ch-ua-mobile': '?0'
    })
  })

  it('detects a coherent Chrome profile for the runtime', () => {
    const profile = detectHostBrowserProfile()
    expect(['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium']).toContain(profile.name)
    expect(profile.userAgent).toContain(`Chrome/${profile.version}`)
    expect(profile.secChUa).toContain(`v="${profile.majorVersion}"`)
    expect(profile.secChUaPlatform).toMatch(/^".+"$/)
  })
})
