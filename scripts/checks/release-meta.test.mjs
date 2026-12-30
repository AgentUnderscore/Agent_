import { describe, expect, it } from 'vitest'
import { releaseMeta } from './release-meta.mjs'

describe('releaseMeta', () => {
  it('maps a stable tag to the latest channel and a full release', () => {
    expect(releaseMeta('1.2.3', 'v1.2.3')).toEqual({
      version: '1.2.3',
      tag: 'v1.2.3',
      publish: true,
      channel: 'latest',
      releaseType: 'release',
      prerelease: false
    })
  })

  it('maps a beta version and tag to the beta channel and a prerelease', () => {
    expect(releaseMeta('1.2.3-beta.4', 'v1.2.3-beta.4')).toEqual({
      version: '1.2.3-beta.4',
      tag: 'v1.2.3-beta.4',
      publish: true,
      channel: 'beta',
      releaseType: 'prerelease',
      prerelease: true
    })
  })

  it('treats a missing tag as a manual build that does not publish', () => {
    expect(releaseMeta('0.2.0-beta.1', '')).toMatchObject({
      publish: false,
      channel: 'beta',
      releaseType: 'prerelease'
    })
  })

  it('rejects a tag that does not match package.json', () => {
    expect(() => releaseMeta('1.2.3', 'v1.2.4')).toThrow(/does not match/)
    expect(() => releaseMeta('1.2.3-beta.1', 'v1.2.3')).toThrow(/does not match/)
  })

  it('rejects prerelease identifiers other than beta and malformed versions', () => {
    expect(() => releaseMeta('1.2.3-alpha.1', 'v1.2.3-alpha.1')).toThrow(/Unsupported/)
    expect(() => releaseMeta('1.2.3-rc.1', 'v1.2.3-rc.1')).toThrow(/Unsupported/)
    expect(() => releaseMeta('1.2', 'v1.2')).toThrow(/Unsupported/)
  })
})
