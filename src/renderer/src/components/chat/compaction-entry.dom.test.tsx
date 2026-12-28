// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { label } from '../../../../shared/labels'
import type { LiveCompaction } from '../../../../shared/context-types'
import { CompactionAnnouncer, CompactionEntry } from './compaction-entry'

afterEach(cleanup)

describe('compaction entries', () => {
  it('keeps a running disclosure collapsed across streamed deltas', () => {
    const info = { status: 'running' as const, reason: 'manual' as const, summary: 'First chunk' }
    const view = render(<CompactionEntry info={info} createdAt={1000} />)
    const trigger = screen.getByRole('button')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    view.rerender(
      <CompactionEntry info={{ ...info, summary: 'First chunk and more' }} createdAt={1000} />
    )
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('shows terminal summary previews and failures before expanding', () => {
    const view = render(
      <CompactionEntry
        info={{ status: 'completed', reason: 'auto', summary: 'A checkpoint' }}
        createdAt={1000}
      />
    )
    expect(screen.getByText('A checkpoint')).toBeTruthy()
    expect(screen.getByRole('button').getAttribute('aria-expanded')).toBe('false')
    view.rerender(
      <CompactionEntry
        info={{
          status: 'failed',
          reason: 'manual',
          error: { type: 'refused', message: '<plain error>' }
        }}
        createdAt={1000}
      />
    )
    expect(screen.getByText('<plain error>')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('compaction announcements', () => {
  it('does not announce history or deltas and announces each lifecycle transition once', () => {
    const view = render(<CompactionAnnouncer />)
    const live: LiveCompaction = { status: 'running', reason: 'auto', text: '', startedAt: 1000 }
    const region = screen.getByRole('status')
    expect(region.textContent).toBe('')
    view.rerender(<CompactionAnnouncer live={live} />)
    expect(region.textContent).toBe(label('chat.compaction.startedAnnouncement'))
    view.rerender(<CompactionAnnouncer live={{ ...live, id: 'new-id', text: 'delta' }} />)
    expect(region.textContent).toBe(label('chat.compaction.startedAnnouncement'))
    view.rerender(<CompactionAnnouncer live={{ ...live, status: 'completed' }} />)
    expect(region.textContent).toBe(label('chat.compaction.completedAnnouncement'))
    view.unmount()
    render(<CompactionAnnouncer live={{ ...live, status: 'completed' }} />)
    expect(screen.getByRole('status').textContent).toBe('')
  })
})
