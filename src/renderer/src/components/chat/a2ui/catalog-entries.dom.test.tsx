// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { testSurface } from '@/test/a2ui-surface'
import { A2uiRenderer } from './a2ui-renderer'

const SURFACE = testSurface(
  [
    {
      id: 'root',
      component: 'Column',
      children: ['date', 'time', 'tabs', 'dialog', 'table', 'area', 'pie', 'donut', 'scatter']
    },
    {
      id: 'date',
      component: 'DatePicker',
      label: 'Launch date',
      value: { '@path': '/extras/date' },
      min: '2026-01-01',
      description: 'Pick a launch date'
    },
    {
      id: 'time',
      component: 'TimeField',
      label: 'Kickoff time',
      value: { '@path': '/extras/time' },
      description: 'Pick a kickoff time'
    },
    {
      id: 'tabs',
      component: 'Tabs',
      label: 'Release details',
      tabs: [
        { value: 'overview', label: 'Overview' },
        { value: 'details', label: 'Details' }
      ],
      panels: ['panelOverview', 'panelDetails']
    },
    { id: 'panelOverview', component: 'Column', children: ['overviewText'] },
    { id: 'overviewText', component: 'Text', variant: 'caption', text: 'Overview panel content' },
    { id: 'panelDetails', component: 'Column', children: ['detailsText'] },
    { id: 'detailsText', component: 'Text', variant: 'caption', text: 'Details panel content' },
    {
      id: 'dialog',
      component: 'Dialog',
      triggerLabel: 'Open details dialog',
      title: 'Release checklist',
      description: 'Modal details',
      children: ['dialogText']
    },
    { id: 'dialogText', component: 'Text', text: 'Inside dialog body' },
    {
      id: 'table',
      component: 'DataTable',
      caption: 'Filtered rows',
      columns: [
        { key: 'channel', label: 'Channel' },
        { key: 'sessions', label: 'Sessions', align: 'end' },
        { key: 'conversion', label: 'Conversion %', align: 'end' }
      ],
      rows: { '@path': '/extras/rows' },
      filters: [{ column: 'conversion', op: 'greaterOrEqual', value: 4.5 }],
      sort: { column: 'conversion', direction: 'desc' },
      aggregates: [
        { column: 'sessions', op: 'sum', label: 'Total sessions' },
        { column: 'conversion', op: 'avg', label: 'Avg conversion' },
        { column: 'channel', op: 'count', label: 'Rows' }
      ]
    },
    {
      id: 'area',
      component: 'AreaChart',
      title: 'Area trend',
      data: [
        { label: 'Jan', value: 2 },
        { label: 'Feb', value: 4 }
      ],
      xLabel: 'Month',
      yLabel: 'Value'
    },
    {
      id: 'pie',
      component: 'PieChart',
      title: 'Pie mix',
      data: [
        { label: 'Email', value: 42 },
        { label: 'In-app', value: 28 }
      ]
    },
    {
      id: 'donut',
      component: 'DonutChart',
      title: 'Donut mix',
      data: [
        { label: 'Email', value: 42 },
        { label: 'In-app', value: 28 }
      ]
    },
    {
      id: 'scatter',
      component: 'ScatterChart',
      title: 'Scatter plot',
      data: [
        { x: 1, y: 2 },
        { x: 3, y: 4 }
      ],
      xLabel: 'Activation',
      yLabel: 'Retention'
    }
  ],
  {
    extras: {
      date: '2026-12-27',
      time: '09:30',
      rows: [
        { channel: 'Email', sessions: 12480, conversion: 4.8 },
        { channel: 'In-app', sessions: 8120, conversion: 6.1 },
        { channel: 'Push', sessions: 5340, conversion: 3.2 },
        { channel: 'SMS', sessions: 2980, conversion: 4.1 }
      ]
    }
  }
)

const sender = vi.fn(async () => {})

function renderSurface(): void {
  render(<A2uiRenderer messages={SURFACE} sessionID="ses_1" sendAction={sender} />)
}

afterEach(() => {
  cleanup()
  sender.mockClear()
})

describe('new A2UI catalog entries in the DOM', () => {
  it('marks Row containers and keeps eight pie legend colors distinct', () => {
    const messages = testSurface([
      { id: 'root', component: 'Row', children: ['line', 'pie'] },
      {
        id: 'line',
        component: 'LineChart',
        title: 'Row trend',
        data: [{ label: 'Jan', value: 1 }]
      },
      {
        id: 'pie',
        component: 'PieChart',
        title: 'Eight slices',
        data: Array.from({ length: 8 }, (_, index) => ({
          label: `Slice ${index + 1}`,
          value: index + 1
        }))
      }
    ])
    const { container } = render(
      <A2uiRenderer messages={messages} sessionID="ses_1" sendAction={sender} />
    )

    const row = container.querySelector('[data-a2ui-row]')
    expect(row?.getAttribute('data-a2ui-row')).toBe('')
    expect(row?.classList.contains('flex-wrap')).toBe(true)
    const charts = row?.querySelectorAll(':scope > [data-a2ui-id] > figure')
    expect(charts).toHaveLength(2)
    for (const chart of charts ?? []) {
      expect(chart.classList.contains('[[data-a2ui-row]>[data-a2ui-id]>&]:flex-[1_1_24rem]')).toBe(
        true
      )
    }

    const pie = screen.getByText('Eight slices').closest('figure') as HTMLElement
    const swatches = pie.querySelectorAll<HTMLSpanElement>('li > span[aria-hidden="true"]')
    const colors = [...swatches].map((swatch) => swatch.style.background)
    expect(colors).toHaveLength(8)
    expect(colors.every(Boolean)).toBe(true)
    expect(new Set(colors).size).toBe(8)
  })

  it('binds DatePicker and TimeField to the data model with labels and hints', () => {
    renderSurface()

    const date = screen.getByLabelText('Launch date') as HTMLInputElement
    expect(date.type).toBe('date')
    expect(date.value).toBe('2026-12-27')
    expect(date.min).toBe('2026-01-01')
    expect(date.getAttribute('aria-describedby')).toBeTruthy()
    fireEvent.change(date, { target: { value: '2027-01-05' } })
    expect(date.value).toBe('2027-01-05')

    const time = screen.getByLabelText('Kickoff time') as HTMLInputElement
    expect(time.type).toBe('time')
    expect(time.value).toBe('09:30')
    fireEvent.change(time, { target: { value: '10:15' } })
    expect(time.value).toBe('10:15')
  })

  it('switches tabs with the keyboard and exposes tab/tabpanel roles', async () => {
    const user = userEvent.setup()
    renderSurface()

    const tablist = screen.getByRole('tablist', { name: 'Release details' })
    const overview = within(tablist).getByRole('tab', { name: 'Overview' })
    const details = within(tablist).getByRole('tab', { name: 'Details' })
    expect(overview.getAttribute('aria-selected')).toBe('true')
    expect(details.getAttribute('aria-selected')).toBe('false')
    expect(screen.getByRole('tabpanel').textContent).toContain('Overview panel content')

    overview.focus()
    await user.keyboard('{ArrowRight}')
    await waitFor(() => expect(document.activeElement).toBe(details))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(details.getAttribute('aria-selected')).toBe('true'))
    expect(overview.getAttribute('aria-selected')).toBe('false')
    expect(screen.getByRole('tabpanel').textContent).toContain('Details panel content')
  })

  it('opens the dialog from the keyboard, moves focus inside and closes on Escape', async () => {
    const user = userEvent.setup()
    renderSurface()

    const trigger = screen.getByRole('button', { name: 'Open details dialog' })
    trigger.focus()
    await user.keyboard('{Enter}')

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Release checklist')).toBeTruthy()
    expect(within(dialog).getByText('Modal details')).toBeTruthy()
    expect(within(dialog).getByText('Inside dialog body')).toBeTruthy()
    expect(dialog.contains(document.activeElement)).toBe(true)

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })

  it('sorts, filters and aggregates DataTable rows declaratively', () => {
    renderSurface()

    const table = screen.getByRole('table')
    const rows = within(table).getAllByRole('row')
    // header + two rows passing conversion >= 4.5, sorted by conversion desc
    expect(rows).toHaveLength(3)
    expect(rows[1].textContent).toContain('In-app')
    expect(rows[1].textContent).toContain('6.1')
    expect(rows[2].textContent).toContain('Email')
    expect(rows[2].textContent).toContain('4.8')
    expect(table.textContent).not.toContain('Push')
    expect(table.textContent).not.toContain('SMS')
    const headers = within(table).getAllByRole('columnheader')
    expect(headers[2].getAttribute('aria-sort')).toBe('descending')
    expect(headers[0].getAttribute('aria-sort')).toBeNull()

    const summary = table.closest('[class*="overflow-hidden"]') as HTMLElement
    expect(within(summary).getByText('Total sessions')).toBeTruthy()
    expect(within(summary).getByText('20600')).toBeTruthy()
    expect(within(summary).getByText('Avg conversion')).toBeTruthy()
    expect(within(summary).getByText('5.45')).toBeTruthy()
    expect(within(summary).getByText('Rows')).toBeTruthy()
  })

  it('renders area, pie, donut and scatter charts with titles and a pie legend', () => {
    renderSurface()

    for (const title of ['Area trend', 'Pie mix', 'Donut mix', 'Scatter plot']) {
      expect(screen.getByText(title)).toBeTruthy()
    }
    const figures = document.querySelectorAll('figure')
    expect(figures).toHaveLength(4)
    for (const figure of figures) {
      expect(figure.querySelector('svg')).toBeTruthy()
    }
    const pieFigure = [...figures].find((figure) => figure.textContent?.includes('Pie mix'))
    expect(pieFigure).toBeTruthy()
    expect(within(pieFigure as HTMLElement).getByText('Email')).toBeTruthy()
    expect(within(pieFigure as HTMLElement).getByText('42')).toBeTruthy()
  })
})
