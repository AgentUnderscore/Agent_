import { describe, expect, it } from 'vitest'
import {
  browserBoundsSchema,
  browserCommandSchema,
  browserNavigateSchema,
  browserReplyHumanSchema,
  resolveBrowserUrl
} from './browser'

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

describe('browser IPC schemas', () => {
  it('accepts a valid navigation, command and bounds payload', () => {
    expect(browserNavigateSchema.parse({ url: ' https://example.com ' })).toEqual({
      url: 'https://example.com'
    })
    expect(browserCommandSchema.parse({ action: 'reload' })).toEqual({ action: 'reload' })
    expect(browserBoundsSchema.parse({ bounds: { x: 0, y: 0, width: 10, height: 10 } })).toEqual({
      bounds: { x: 0, y: 0, width: 10, height: 10 }
    })
    expect(browserBoundsSchema.parse({ bounds: null })).toEqual({ bounds: null })
  })

  it('rejects unknown commands and malformed bounds', () => {
    expect(browserCommandSchema.safeParse({ action: 'print' }).success).toBe(false)
    expect(browserBoundsSchema.safeParse({ bounds: { x: 0, y: 0, width: -1, height: 5 } })).toMatchObject({
      success: false
    })
    expect(browserNavigateSchema.safeParse({ url: '' }).success).toBe(false)
  })

  it('accepts a Done or Cancel answer to a human request and rejects unknown decisions', () => {
    expect(
      browserReplyHumanSchema.parse({ id: 'hil_1', decision: 'resolved', notes: '  done  ' })
    ).toEqual({ id: 'hil_1', decision: 'resolved', notes: 'done' })
    expect(browserReplyHumanSchema.parse({ id: 'hil_1', decision: 'cancelled' })).toEqual({
      id: 'hil_1',
      decision: 'cancelled'
    })
    expect(browserReplyHumanSchema.safeParse({ id: 'hil_1', decision: 'timeout' }).success).toBe(false)
    expect(browserReplyHumanSchema.safeParse({ id: '', decision: 'resolved' }).success).toBe(false)
  })
})
