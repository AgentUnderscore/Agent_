// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ContextUsage } from '../../../../shared/context-types'
import { label, type LabelKey } from '../../../../shared/labels'
import { ContextPreview } from './context-preview'
import { ContextBreakdown } from './context-breakdown'
import { contextBudgetUsageText } from './context-format'

afterEach(cleanup)

function usage(
  window: Partial<ContextUsage['window']> = {},
  estimatedTotal = 67_865
): ContextUsage {
  return {
    sessionID: 'session',
    compacted: false,
    estimatedTotal,
    compactionCount: 2,
    window: {
      measured: 67_865,
      lastOutput: 100,
      lastReasoning: 0,
      limit: 1_000_000,
      compactionTrigger: 449_000,
      reserve: 551_000,
      model: { providerID: 'openai', id: 'gpt-test', variant: 'high' },
      ...window
    },
    buckets: [],
    steps: [],
    prompt: { source: 'live', system: [], tools: [] },
    cache: {
      last: { input: 0, cacheRead: 0, cacheWrite: 0 },
      session: { input: 0, cacheRead: 0, cacheWrite: 0 },
      misses: 0
    }
  }
}

function metric(name: string): string | null {
  return (
    screen.getByText(
      (_, element) =>
        element?.tagName === 'DT' &&
        element.textContent === label(`chat.context.${name}` as LabelKey)
    ).nextElementSibling?.textContent ?? null
  )
}

describe('context preview budget', () => {
  it('shows exact trigger-budget counts, model variant and accessible meter', () => {
    const current = usage()
    render(<ContextPreview load={{ status: 'ready', usage: current }} />)
    expect(screen.getByText(label('chat.context.previewCompaction'))).toBeTruthy()
    expect(screen.getByText('85% left')).toBeTruthy()
    expect(metric('usedLabel')).toBe('67,865')
    expect(metric('leftLabel')).toBe('381,135')
    expect(metric('budgetLabel')).toBe('449,000')
    expect(metric('trigger')).toBe('449,000')
    expect(metric('model')).toBe('openai / gpt-test · high')
    const meter = screen.getByRole('meter', { name: label('chat.context.compactionMeter') })
    expect(meter.getAttribute('aria-valuemax')).toBe('449000')
    expect(meter.getAttribute('aria-valuenow')).toBe('67865')
    expect(meter.getAttribute('aria-valuetext')).toBe(contextBudgetUsageText(current))
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('identifies a derived trigger', () => {
    render(
      <ContextPreview load={{ status: 'ready', usage: usage({ compactionTrigger: undefined }) }} />
    )
    expect(metric('triggerDerived')).toBe('449,000')
    expect(screen.getByText(label('chat.context.previewCompaction'))).toBeTruthy()
  })

  it('uses window wording and warns at the window without a trigger or reserve', () => {
    render(
      <ContextPreview
        load={{
          status: 'ready',
          usage: usage({
            compactionTrigger: undefined,
            reserve: undefined,
            limit: 70_000
          })
        }}
      />
    )
    expect(screen.getByText(label('chat.context.previewWindow'))).toBeTruthy()
    expect(screen.getByText(label('chat.context.nearWindow'))).toBeTruthy()
    expect(metric('trigger')).toBe(label('chat.context.unknown'))
    expect(screen.getByRole('meter', { name: label('chat.context.windowMeter') })).toBeTruthy()
  })

  it('keeps lifecycle and threshold visible together and clamps over-budget meters', () => {
    render(
      <ContextPreview
        load={{ status: 'ready', usage: usage({}, 500_000) }}
        live={{ status: 'running', reason: 'auto', startedAt: 1, text: '' }}
      />
    )
    expect(screen.getByText(label('chat.compaction.running'))).toBeTruthy()
    expect(screen.getByText(label('chat.context.atTrigger'))).toBeTruthy()
    expect(screen.getByText('0% left')).toBeTruthy()
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('449000')
    expect((screen.getByRole('meter').firstElementChild as HTMLElement).style.width).toBe('100%')
  })
})

describe('context preview availability', () => {
  it.each(['loading', 'error', 'unavailable'] as const)('retains metrics while %s', (status) => {
    render(<ContextPreview load={{ status, usage: usage() }} />)
    expect(screen.getByText('85% left')).toBeTruthy()
    expect(metric('budgetLabel')).toBe('449,000')
    if (status === 'loading') {
      expect(
        screen.getByText(label('chat.context.refreshing')).closest('[role="status"]')
      ).toBeTruthy()
    } else {
      expect(screen.getByText(label('chat.context.lastAvailable'))).toBeTruthy()
      if (status === 'error')
        expect(screen.getByRole('alert').textContent).toContain(label('chat.context.loadFailed'))
    }
  })

  it.each(['loading', 'error', 'unavailable'] as const)(
    'does not invent metrics without usage while %s',
    (status) => {
      render(<ContextPreview load={{ status }} outstanding={{ status: 'queued' }} failed />)
      expect(screen.queryByRole('meter')).toBeNull()
      expect(screen.queryByText(/% left/)).toBeNull()
      expect(screen.getByText(label('chat.compaction.queued'))).toBeTruthy()
      expect(screen.getByText(label('chat.compaction.failed'))).toBeTruthy()
      if (status === 'loading')
        expect(
          screen.getByText(label('chat.context.loading')).closest('[role="status"]')
        ).toBeTruthy()
      if (status === 'error')
        expect(
          screen.getByText(label('chat.context.loadFailed')).closest('[role="alert"]')
        ).toBeTruthy()
    }
  )

  it('keeps known counts and rows when the budget is invalid', () => {
    render(
      <ContextPreview
        load={{
          status: 'ready',
          usage: usage({
            limit: 0,
            reserve: undefined,
            compactionTrigger: undefined
          })
        }}
      />
    )
    expect(screen.queryByRole('meter')).toBeNull()
    expect(screen.getByText(label('chat.context.usageUnknown'))).toBeTruthy()
    expect(metric('estimatedTotal')).toBe('67,865')
    expect(metric('limit')).toBe(label('chat.context.limitUnavailable'))
    expect(metric('trigger')).toBe(label('chat.context.unknown'))
  })
})

describe('context preview lifecycle announcements', () => {
  it('keeps a polite region mounted through queued, running, failed and cleared states', () => {
    const load = { status: 'ready', usage: usage() } as const
    const { rerender } = render(<ContextPreview load={load} />)
    const region = screen.getByRole('status')
    expect(region.getAttribute('aria-live')).toBe('polite')
    expect(region.textContent).toBe('')
    expect(region.classList.contains('empty:mb-0')).toBe(true)
    expect(region.contains(screen.getByRole('meter'))).toBe(false)

    rerender(<ContextPreview load={load} outstanding={{ status: 'queued' }} />)
    expect(screen.getByRole('status')).toBe(region)
    expect(within(region).getByText(label('chat.compaction.queued'))).toBeTruthy()

    rerender(
      <ContextPreview
        load={load}
        live={{ status: 'running', reason: 'auto', startedAt: 1, text: '' }}
      />
    )
    expect(screen.getByRole('status')).toBe(region)
    expect(within(region).getByText(label('chat.compaction.running'))).toBeTruthy()

    rerender(<ContextPreview load={load} failed />)
    expect(screen.getByRole('status')).toBe(region)
    expect(screen.getByRole('alert').textContent).toBe(label('chat.compaction.failed'))
    expect(screen.getByRole('alert').classList.contains('text-destructive')).toBe(true)

    rerender(<ContextPreview load={load} />)
    expect(screen.getByRole('status')).toBe(region)
    expect(region.textContent).toBe('')
  })
})

describe('context window breakdown budget', () => {
  it('shows remaining budget before all existing measurements and sections', () => {
    render(<ContextBreakdown usage={usage()} />)
    expect(screen.getByRole('meter').getAttribute('aria-valuemax')).toBe('449000')
    expect(metric('leftBeforeCompaction')).toBe('85% left · 381,135 tokens')
    for (const key of [
      'limit',
      'trigger',
      'reserve',
      'measured',
      'lastOutput',
      'lastReasoning',
      'model',
      'compactionCount'
    ] as const) {
      expect(screen.getByText(label(`chat.context.${key}`), { selector: 'dt' })).toBeTruthy()
    }
    const windowSection = screen.getByText(label('chat.context.window')).closest('section')!
    expect(within(windowSection).getByText('85% left')).toBeTruthy()
    expect(screen.getAllByText(label('chat.context.promptEmpty'))).toHaveLength(2)
    expect(screen.getByText(label('chat.context.bucketsEmpty'))).toBeTruthy()
  })
})
