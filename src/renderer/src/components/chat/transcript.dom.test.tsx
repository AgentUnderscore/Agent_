// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ChatTurn } from '../../../../shared/types'
import { Transcript } from './transcript'

const { renders } = vi.hoisted(() => ({ renders: [] as string[] }))

vi.mock('./reply-markdown', () => ({
  ReplyMarkdown: ({ text }: { text: string }) => {
    renders.push(text)
    return <div data-testid="reply-markdown">{text}</div>
  }
}))

const scrollToDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTo')
beforeAll(() => {
  if (!Element.prototype.scrollTo) {
    Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
  }
})
afterAll(() => {
  if (scrollToDescriptor) Object.defineProperty(Element.prototype, 'scrollTo', scrollToDescriptor)
  else Reflect.deleteProperty(Element.prototype, 'scrollTo')
})
afterEach(() => {
  cleanup()
  renders.length = 0
})

function textTurn(id: string, role: ChatTurn['role'], text: string): ChatTurn {
  return {
    id,
    role,
    createdAt: 1000,
    parts: [{ id: `${id}:text`, type: 'text', text, streaming: id === 'tail' }]
  }
}

function fixture(): ChatTurn[] {
  return [
    textTurn('request-1', 'user', 'First request'),
    textTurn('history-1', 'assistant', 'First historical reply'),
    textTurn('request-2', 'user', 'Second request'),
    textTurn('history-2', 'assistant', 'Second historical reply'),
    textTurn('request-3', 'user', 'Current request'),
    textTurn('completed', 'assistant', 'Completed segment'),
    textTurn('tail', 'assistant', 'Streaming reply')
  ]
}

const props = {
  sessionID: 'session',
  bots: [],
  agents: [],
  anchor: null,
  pending: [],
  running: false,
  onSteer: vi.fn()
}

function renderCount(text: string): number {
  return renders.filter((rendered) => rendered === text).length
}

describe('transcript streaming memoization', () => {
  it('skips historical markdown and keeps its DOM mounted when only the tail changes', () => {
    const turns = fixture()
    const view = render(<Transcript {...props} turns={turns} />)
    const historical = screen.getByText('First historical reply')
    const otherHistorical = screen.getByText('Second historical reply')
    const historicalCount = renderCount('First historical reply')
    const otherHistoricalCount = renderCount('Second historical reply')
    const previousRenderCount = renders.length

    view.rerender(
      <Transcript
        {...props}
        turns={[...turns.slice(0, -1), textTurn('tail', 'assistant', 'Streaming reply continued')]}
      />
    )

    expect(historicalCount).toBeGreaterThan(0)
    expect(renderCount('First historical reply')).toBe(historicalCount)
    expect(renderCount('Second historical reply')).toBe(otherHistoricalCount)
    expect(screen.getByText('First historical reply')).toBe(historical)
    expect(screen.getByText('Second historical reply')).toBe(otherHistorical)
    expect(historical.isConnected).toBe(true)
    expect(renders.length).toBeGreaterThan(previousRenderCount)
    expect(renderCount('Streaming reply continued')).toBeGreaterThan(0)
    expect(screen.getByText('Streaming reply continued')).toBeTruthy()
  })

  it('renders changed historical content without replacing its mounted markdown node', () => {
    const turns = fixture()
    const view = render(<Transcript {...props} turns={turns} />)
    const historical = screen.getByText('First historical reply')
    const previousRenderCount = renders.length
    const updated = turns.map((turn) =>
      turn.id === 'history-1' ? textTurn(turn.id, turn.role, 'Revised historical reply') : turn
    )

    view.rerender(<Transcript {...props} turns={updated} />)

    expect(renders.length).toBeGreaterThan(previousRenderCount)
    expect(renderCount('Revised historical reply')).toBeGreaterThan(0)
    expect(screen.getByText('Revised historical reply')).toBe(historical)
    expect(screen.queryByText('First historical reply')).toBeNull()
  })

  it('skips completed turns and parts inside the active assistant group', () => {
    const turns = fixture()
    const tail = turns[turns.length - 1]
    const completedPart = {
      id: 'tail:completed',
      type: 'text' as const,
      text: 'Completed part',
      streaming: false
    }
    const initial = [...turns.slice(0, -1), { ...tail, parts: [completedPart, ...tail.parts] }]
    const view = render(<Transcript {...props} turns={initial} />)
    const completed = screen.getByText('Completed segment')
    const part = screen.getByText('Completed part')
    const segmentCount = renderCount('Completed segment')
    const partCount = renderCount('Completed part')
    const nextTail = textTurn('tail', 'assistant', 'Streaming reply continued')

    view.rerender(
      <Transcript
        {...props}
        turns={[
          ...initial.slice(0, -1),
          { ...nextTail, parts: [completedPart, ...nextTail.parts] }
        ]}
      />
    )

    expect(renderCount('Completed segment')).toBe(segmentCount)
    expect(renderCount('Completed part')).toBe(partCount)
    expect(screen.getByText('Completed segment')).toBe(completed)
    expect(screen.getByText('Completed part')).toBe(part)
    expect(screen.getByText('Streaming reply continued')).toBeTruthy()
  })
})
