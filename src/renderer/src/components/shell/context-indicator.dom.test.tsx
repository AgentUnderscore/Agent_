// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContextUsage } from '../../../../shared/context-types'
import { label } from '../../../../shared/labels'
import { useAppStore } from '@/stores/app-store'
import { ContextIndicator } from './context-indicator'

function usage(estimatedTotal = 67_865, limit = 1_000_000): ContextUsage {
  return {
    estimatedTotal,
    compactionCount: 0,
    window: { limit, compactionTrigger: limit ? 449_000 : undefined }
  } as ContextUsage
}

beforeEach(() => {
  useAppStore.setState({
    activeSessionID: 'session',
    turns: { session: [] },
    contextUsage: { session: { status: 'ready', usage: usage() } },
    compaction: {}
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const preview = (): Element | null => document.querySelector('[data-slot="hover-card-content"]')
const trigger = (): HTMLElement => screen.getByRole('button')

describe('context indicator values and semantics', () => {
  it('shows left percentage and preserves drawer ARIA while preview is open', () => {
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    expect(screen.getByText('85% left')).toBeTruthy()
    expect(trigger().getAttribute('aria-label')).toContain('381,135 left of 449,000 tokens')
    fireEvent.focus(trigger())
    expect(preview()).not.toBeNull()
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog')
    expect(trigger().getAttribute('aria-controls')).toBe('context-drawer-session')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
  })

  it.each([
    [0, 1_000_000, 'ready', '100% left'],
    [67_865, 0, 'ready', '—'],
    [67_865, 0, 'error', '—'],
    [undefined, undefined, 'loading', '…']
  ] as const)('formats %s tokens with %s limit while %s as %s', (used, limit, status, text) => {
    useAppStore.setState({
      contextUsage: {
        session: { status, usage: used === undefined ? undefined : usage(used, limit) }
      }
    })
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    expect(trigger().textContent).toBe(text)
  })

  it('includes lifecycle, threshold and retained load failure together', () => {
    useAppStore.setState({ contextUsage: { session: { status: 'error', usage: usage(440_000) } } })
    render(<ContextIndicator open={false} onToggle={() => {}} admission={{ status: 'queued' }} />)
    const name = trigger().getAttribute('aria-label')
    for (const key of [
      'chat.compaction.queued',
      'chat.context.nearTrigger',
      'chat.context.loadFailed'
    ] as const) {
      expect(name).toContain(label(key))
    }
  })
})

describe('context indicator preview interactions', () => {
  it('positions programmatic focus immediately without advancing the hover timer', async () => {
    vi.useFakeTimers()
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    const button = trigger()
    // Force the fallback used when the browser does not report focus-visible.
    const matches = button.matches.bind(button)
    vi.spyOn(button, 'matches').mockImplementation((selector) =>
      selector === ':focus-visible' ? false : matches(selector)
    )
    await act(async () => button.focus())
    expect(preview()).not.toBeNull()
    expect((preview()!.parentElement as HTMLElement).style.opacity).not.toBe('0')
    fireEvent.keyDown(trigger(), { key: 'Escape' })
    expect(preview()).toBeNull()
    fireEvent.blur(trigger())
    await act(async () => fireEvent.focus(trigger()))
    expect(preview()).not.toBeNull()
    expect((preview()!.parentElement as HTMLElement).style.opacity).not.toBe('0')
    vi.restoreAllMocks()
  })

  it('opens immediately on focus, dismisses with Escape until fresh focus, and closes on blur', () => {
    vi.useFakeTimers()
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    fireEvent.focus(trigger())
    expect(preview()).not.toBeNull()
    fireEvent.keyDown(trigger(), { key: 'Escape' })
    expect(preview()).toBeNull()
    act(() => vi.advanceTimersByTime(500))
    expect(preview()).toBeNull()
    fireEvent.focus(trigger())
    expect(preview()).toBeNull()
    fireEvent.blur(trigger())
    fireEvent.focus(trigger())
    expect(preview()).not.toBeNull()
    fireEvent.blur(trigger())
    expect(preview()).toBeNull()
  })

  it('closes synchronously on click, suppresses the drawer and ignores restored focus', () => {
    const toggle = vi.fn()
    const view = render(<ContextIndicator open={false} onToggle={toggle} />)
    fireEvent.focus(trigger())
    fireEvent.click(trigger())
    expect(toggle).toHaveBeenCalledOnce()
    expect(preview()).toBeNull()
    view.rerender(<ContextIndicator open onToggle={toggle} />)
    fireEvent.blur(trigger())
    fireEvent.focus(trigger())
    expect(preview()).toBeNull()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    view.rerender(<ContextIndicator open={false} onToggle={toggle} />)
    fireEvent.focus(trigger())
    expect(preview()).toBeNull()
    fireEvent.blur(trigger())
    fireEvent.focus(trigger())
    expect(preview()).not.toBeNull()
  })

  it('resets preview state when the active session changes', () => {
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    fireEvent.focus(trigger())
    expect(preview()).not.toBeNull()
    act(() =>
      useAppStore.setState({
        activeSessionID: 'other',
        turns: { other: [] },
        contextUsage: { other: { status: 'ready', usage: usage() } }
      })
    )
    expect(preview()).toBeNull()
    expect(trigger().id).toBe('context-indicator-other')
    fireEvent.focus(trigger())
    expect(preview()).not.toBeNull()
  })
})

describe('context indicator hover preview', () => {
  it.each(['leave', 'blur', 'click', 'escape', 'drawer', 'session', 'unmount'] as const)(
    'cancels pending hover intent on %s',
    (action) => {
      vi.useFakeTimers()
      const view = render(<ContextIndicator open={false} onToggle={() => {}} />)
      fireEvent.mouseEnter(trigger())
      act(() => vi.advanceTimersByTime(200))
      if (action === 'leave') fireEvent.mouseLeave(trigger())
      if (action === 'blur') fireEvent.blur(trigger())
      if (action === 'click') fireEvent.click(trigger())
      if (action === 'escape') fireEvent.keyDown(trigger(), { key: 'Escape' })
      if (action === 'drawer') view.rerender(<ContextIndicator open onToggle={() => {}} />)
      if (action === 'session') {
        act(() =>
          useAppStore.setState({
            activeSessionID: 'other',
            contextUsage: { other: { status: 'ready', usage: usage() } }
          })
        )
      }
      if (action === 'unmount') view.unmount()
      act(() => vi.advanceTimersByTime(500))
      expect(preview()).toBeNull()
    }
  )

  it('replays hover after 300ms and dismisses after 150ms leave grace', () => {
    vi.useFakeTimers()
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    const entered = vi.fn()
    trigger().addEventListener('mouseenter', entered)
    fireEvent.mouseEnter(trigger())
    expect(entered).toHaveBeenCalledTimes(1)
    act(() => vi.advanceTimersByTime(299))
    expect(preview()).toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(entered).toHaveBeenCalledTimes(2)
    expect(preview()).not.toBeNull()
    fireEvent.mouseLeave(trigger(), { relatedTarget: document.body })
    fireEvent.mouseMove(document.body, { clientX: 1000, clientY: 1000 })
    act(() => vi.advanceTimersByTime(149))
    expect(preview()).not.toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(preview()).toBeNull()
  })

  it('allows pointer transfer into the card and closes after leaving the card', () => {
    vi.useFakeTimers()
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    fireEvent.mouseEnter(trigger())
    act(() => vi.advanceTimersByTime(300))
    const card = preview()!
    fireEvent.mouseLeave(trigger(), { relatedTarget: card })
    fireEvent.mouseEnter(card, { relatedTarget: trigger() })
    act(() => vi.advanceTimersByTime(500))
    expect(preview()).not.toBeNull()
    fireEvent.mouseLeave(card, { relatedTarget: document.body })
    fireEvent.mouseMove(document.body, { clientX: 1000, clientY: 1000 })
    act(() => vi.advanceTimersByTime(150))
    expect(preview()).toBeNull()
  })

  it('keeps a lingering hover suppressed after drawer close until fresh hover entry', () => {
    vi.useFakeTimers()
    const view = render(<ContextIndicator open={false} onToggle={() => {}} />)
    fireEvent.mouseEnter(trigger())
    act(() => vi.advanceTimersByTime(300))
    expect(preview()).not.toBeNull()
    view.rerender(<ContextIndicator open onToggle={() => {}} />)
    expect(preview()).toBeNull()
    view.rerender(<ContextIndicator open={false} onToggle={() => {}} />)
    act(() => vi.advanceTimersByTime(1000))
    expect(preview()).toBeNull()
    fireEvent.mouseLeave(trigger())
    fireEvent.mouseEnter(trigger())
    act(() => vi.advanceTimersByTime(300))
    expect(preview()).not.toBeNull()
  })

  it('lets Base UI dismiss a hovered card with Escape until a fresh hover entry', () => {
    vi.useFakeTimers()
    render(<ContextIndicator open={false} onToggle={() => {}} />)
    fireEvent.mouseEnter(trigger())
    act(() => vi.advanceTimersByTime(300))
    expect(preview()).not.toBeNull()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(preview()).toBeNull()
    act(() => vi.advanceTimersByTime(500))
    expect(preview()).toBeNull()
    fireEvent.mouseLeave(trigger())
    fireEvent.mouseEnter(trigger())
    act(() => vi.advanceTimersByTime(300))
    expect(preview()).not.toBeNull()
  })
})
