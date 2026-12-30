import { describe, expect, it } from 'vitest'
import { browserSessionKey, resolveBrowserUrl } from './browser'
import {
  browserBoundsSchema,
  browserCommandSchema,
  browserNavigateSchema,
  browserReplyHumanSchema,
  browserSessionReplyHumanSchema,
  browserSetControlSchema,
  browserStateSchema
} from './browser-contracts'

describe('resolveBrowserUrl', () => {
  it('keeps http and https addresses intact', () => {
    expect(resolveBrowserUrl('https://example.com/a?b=1#c')).toBe('https://example.com/a?b=1#c')
    expect(resolveBrowserUrl('http://localhost:3000/')).toBe('http://localhost:3000/')
  })

  it('turns a bare host into an https address', () => {
    expect(resolveBrowserUrl('example.com')).toBe('https://example.com/')
    expect(resolveBrowserUrl('localhost:5173')).toBe('https://localhost:5173/')
  })

  it('runs plain words as a web search', () => {
    expect(resolveBrowserUrl('electron webcontents view')).toBe(
      'https://duckduckgo.com/?q=electron%20webcontents%20view'
    )
  })

  it('refuses non-http schemes and empty input', () => {
    expect(() => resolveBrowserUrl('file:///C:/secret.txt')).toThrow(/http and https/)
    expect(() => resolveBrowserUrl('javascript:alert(1)')).toThrow(/http and https/)
    expect(() => resolveBrowserUrl('   ')).toThrow(/Enter a URL/)
  })
})

describe('browserSessionKey', () => {
  it('keeps real session ids and falls back for absent or blank ids', () => {
    expect(browserSessionKey('ses_123')).toBe('ses_123')
    expect(browserSessionKey('  ses_123  ')).toBe('ses_123')
    expect(browserSessionKey(null)).toBe('default')
    expect(browserSessionKey(undefined)).toBe('default')
    expect(browserSessionKey('   ')).toBe('default')
  })
})

describe('browser IPC schemas', () => {
  it('accepts a valid navigation, command, bounds, state and control payload', () => {
    expect(
      browserNavigateSchema.parse({ sessionID: 'ses_1', url: ' https://example.com ' })
    ).toEqual({
      sessionID: 'ses_1',
      url: 'https://example.com'
    })
    expect(browserCommandSchema.parse({ sessionID: 'ses_1', action: 'reload' })).toEqual({
      sessionID: 'ses_1',
      action: 'reload'
    })
    expect(
      browserBoundsSchema.parse({
        sessionID: 'ses_1',
        bounds: { x: 0, y: 0, width: 10, height: 10 }
      })
    ).toEqual({
      sessionID: 'ses_1',
      bounds: { x: 0, y: 0, width: 10, height: 10 }
    })
    expect(browserBoundsSchema.parse({ sessionID: 'ses_1', bounds: null })).toEqual({
      sessionID: 'ses_1',
      bounds: null
    })
    expect(browserStateSchema.parse({ sessionID: 'ses_1' })).toEqual({ sessionID: 'ses_1' })
    expect(browserSetControlSchema.parse({ sessionID: 'ses_1', control: 'user' })).toEqual({
      sessionID: 'ses_1',
      control: 'user'
    })
    expect(browserSetControlSchema.parse({ sessionID: 'ses_1', control: 'agent' })).toEqual({
      sessionID: 'ses_1',
      control: 'agent'
    })
  })

  it('rejects unknown commands, missing session ids and malformed bounds', () => {
    expect(browserCommandSchema.safeParse({ sessionID: 'ses_1', action: 'print' }).success).toBe(
      false
    )
    expect(browserCommandSchema.safeParse({ action: 'reload' }).success).toBe(false)
    expect(browserCommandSchema.safeParse({ sessionID: '  ', action: 'reload' }).success).toBe(
      false
    )
    expect(
      browserBoundsSchema.safeParse({
        sessionID: 'ses_1',
        bounds: { x: 0, y: 0, width: -1, height: 5 }
      })
    ).toMatchObject({ success: false })
    expect(browserNavigateSchema.safeParse({ sessionID: 'ses_1', url: '' }).success).toBe(false)
    expect(browserSetControlSchema.safeParse({ sessionID: 'ses_1', control: 'none' }).success).toBe(
      false
    )
  })

  it('accepts a Done or Cancel answer to a human request and rejects unknown decisions', () => {
    expect(
      browserReplyHumanSchema.parse({ id: 'hil_1', decision: 'resolved', notes: '  done  ' })
    ).toEqual({ id: 'hil_1', decision: 'resolved', notes: 'done' })
    expect(browserReplyHumanSchema.parse({ id: 'hil_1', decision: 'cancelled' })).toEqual({
      id: 'hil_1',
      decision: 'cancelled'
    })
    expect(browserReplyHumanSchema.safeParse({ id: 'hil_1', decision: 'timeout' }).success).toBe(
      false
    )
    expect(browserReplyHumanSchema.safeParse({ id: '', decision: 'resolved' }).success).toBe(false)
    expect(
      browserSessionReplyHumanSchema.parse({
        sessionID: 'ses_1',
        id: 'hil_1',
        decision: 'resolved'
      })
    ).toEqual({ sessionID: 'ses_1', id: 'hil_1', decision: 'resolved' })
    expect(
      browserSessionReplyHumanSchema.safeParse({ id: 'hil_1', decision: 'resolved' }).success
    ).toBe(false)
  })
})
