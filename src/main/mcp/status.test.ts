import { describe, expect, it } from 'vitest'
import { withMaterializationIssues } from './status'

describe('withMaterializationIssues', () => {
  it('adds failed rows for skipped servers and overrides their stale status', () => {
    const merged = withMaterializationIssues(
      [
        { name: 'docs', status: 'connected' },
        { name: 'files', status: 'connected', title: 'Files' }
      ],
      { files: 'Missing stored secret: environment FILES_TOKEN' }
    )

    expect(merged).toEqual([
      { name: 'docs', status: 'connected' },
      {
        name: 'files',
        status: 'failed',
        title: 'Files',
        error: 'Missing stored secret: environment FILES_TOKEN'
      }
    ])
  })

  it('appends a failed row for a skipped server OpenCode does not list', () => {
    expect(
      withMaterializationIssues(
        [{ name: 'docs', status: 'connected' }],
        { api: 'Missing stored secret: header X-API-Key' }
      )
    ).toEqual([
      { name: 'docs', status: 'connected' },
      { name: 'api', status: 'failed', error: 'Missing stored secret: header X-API-Key' }
    ])
  })
})
