// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpServerConfig, McpServerState } from '../../../../shared/mcp'
import { McpServerList } from './mcp-server-rows'

const SERVER: McpServerConfig = {
  name: 'files',
  title: 'Files',
  transport: 'local',
  command: 'npx files-mcp',
  environment: ['FILES_TOKEN'],
  enabled: true
}

const MISSING_SECRET = 'Missing stored secrets: environment FILES_TOKEN'

afterEach(() => {
  cleanup()
})

function renderList({
  rowErrors = {},
  statusErrors = {},
  statuses = { files: 'failed' }
}: {
  rowErrors?: Record<string, string>
  statusErrors?: Record<string, string>
  statuses?: Record<string, McpServerState>
} = {}): void {
  render(
    <McpServerList
      servers={[SERVER]}
      empty={false}
      noMatch={false}
      rowErrors={rowErrors}
      statusErrors={statusErrors}
      statuses={statuses}
      busy={false}
      onToggle={vi.fn()}
    />
  )
}

describe('McpServerList status errors', () => {
  it('shows the missing-secret reason main reports for an app-owned row', () => {
    renderList({ statusErrors: { files: MISSING_SECRET } })

    expect(screen.getByText(MISSING_SECRET)).toBeTruthy()
  })

  it('prefers the row write error over the status reason', () => {
    const writeError = 'Could not update Files. Try again.'
    renderList({
      rowErrors: { files: writeError },
      statusErrors: { files: MISSING_SECRET }
    })

    expect(screen.getByText(writeError)).toBeTruthy()
    expect(screen.queryByText(MISSING_SECRET)).toBeNull()
  })
})
