// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import { useAppStore } from '@/stores/app-store'
import { ContextDrawer } from './context-drawer'

beforeEach(() => {
  useAppStore.setState({
    activeSessionID: 'session',
    sessions: [{ id: 'session', botID: 'bot', title: 'Context test', createdAt: 1, updatedAt: 1 }],
    turns: { session: [{ id: 'user', role: 'user', createdAt: 1, parts: [] }] },
    status: { status: 'connected' },
    contextUsage: { session: { status: 'unavailable' } },
    compaction: {}
  })
})
afterEach(cleanup)

describe('context drawer dismissal', () => {
  it('unmounts the popup and overlay, releases the app, restores focus, and reopens', async () => {
    const onOpenChange = vi.fn()
    const drawer = (open: boolean): React.JSX.Element => (
      <>
        <button id="context-indicator-session">{label('chat.context.open')}</button>
        <ContextDrawer
          sessionID="session"
          open={open}
          onOpenChange={onOpenChange}
          onAdmissionChange={() => {}}
        />
      </>
    )
    const view = render(drawer(true))
    expect(screen.getByRole('dialog')).toBeTruthy()
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText(label('chat.context.title')))
    )
    fireEvent.click(screen.getAllByRole('button', { name: label('common.close') })[0])
    expect(onOpenChange).toHaveBeenCalledWith(false)
    view.rerender(drawer(false))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.querySelector('[data-slot="sheet-overlay"]')).toBeNull()
    const trigger = screen.getByRole('button', { name: label('chat.context.open') })
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(trigger.closest('[aria-hidden="true"], [inert]')).toBeNull()
    view.rerender(drawer(true))
    expect(screen.getByRole('dialog')).toBeTruthy()
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByText(label('chat.context.title')))
    )
  })
})

describe('context drawer admission', () => {
  it('blocks dismissal during admission, restores it when queued, and retires queued on live state', async () => {
    let resolve: (value: { id: string }) => void = () => {}
    const compact = vi.fn(
      () =>
        new Promise<{ id: string }>((done) => {
          resolve = done
        })
    )
    useAppStore.setState({ compactSession: compact })
    const close = vi.fn()
    render(
      <ContextDrawer sessionID="session" open onOpenChange={close} onAdmissionChange={() => {}} />
    )
    fireEvent.click(screen.getByRole('button', { name: label('chat.compaction.compact') }))
    expect(compact).toHaveBeenCalledWith('session')
    expect(
      (
        screen.getByRole('button', {
          name: label('chat.compaction.requesting')
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true)
    for (const button of screen.getAllByRole('button', { name: label('common.close') })) {
      expect((button as HTMLButtonElement).disabled).toBe(true)
    }
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    expect(close).not.toHaveBeenCalled()
    await act(async () => {
      resolve({ id: 'accepted' })
    })
    expect(
      (screen.getByRole('button', { name: label('chat.compaction.queued') }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
    fireEvent.click(screen.getAllByRole('button', { name: label('common.close') })[0])
    expect(close).toHaveBeenCalledWith(false)
    act(() =>
      useAppStore.setState({
        compaction: {
          session: {
            id: 'accepted',
            status: 'running',
            reason: 'manual',
            startedAt: 2,
            text: 'Streaming'
          }
        }
      })
    )
    expect(
      (screen.getByRole('button', { name: label('chat.compaction.running') }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
    act(() => useAppStore.setState({ compaction: {} }))
    expect(
      (screen.getByRole('button', { name: label('chat.compaction.compact') }) as HTMLButtonElement)
        .disabled
    ).toBe(false)
  })
})

describe('context drawer availability', () => {
  it('shows a local refusal and permits retry even when context usage is unavailable', async () => {
    useAppStore.setState({
      compactSession: vi.fn().mockRejectedValue(new Error('Admission refused'))
    })
    render(
      <ContextDrawer
        sessionID="session"
        open
        onOpenChange={() => {}}
        onAdmissionChange={() => {}}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: label('chat.compaction.compact') }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Admission refused'))
    expect(
      (screen.getByRole('button', { name: label('chat.compaction.compact') }) as HTMLButtonElement)
        .disabled
    ).toBe(false)
  })

  it('disables compaction for empty or disconnected sessions without hiding history', () => {
    useAppStore.setState({ turns: { session: [] } })
    render(
      <ContextDrawer
        sessionID="session"
        open
        onOpenChange={() => {}}
        onAdmissionChange={() => {}}
      />
    )
    expect(screen.getByText(label('chat.compaction.empty'))).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: label('chat.compaction.compact') }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
    expect(screen.getByText(label('chat.compaction.historyEmpty'))).toBeTruthy()
    act(() => useAppStore.setState({ status: { status: 'starting' } }))
    expect(screen.getByText(label('chat.compaction.disconnected'))).toBeTruthy()
  })
})

describe('context drawer history', () => {
  it('shows streamed summary once instead of its shadowed running persisted entry', () => {
    useAppStore.setState({
      turns: {
        session: [
          {
            id: 'compacting',
            role: 'compaction',
            createdAt: 2,
            parts: [],
            compaction: { status: 'running', reason: 'manual', summary: '' }
          }
        ]
      },
      compaction: {
        session: {
          id: 'compacting',
          status: 'running',
          reason: 'manual',
          startedAt: 2,
          text: 'Streamed summary'
        }
      }
    })
    render(
      <ContextDrawer
        sessionID="session"
        open
        onOpenChange={() => {}}
        onAdmissionChange={() => {}}
      />
    )
    expect(screen.getByText('Streamed summary')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Compaction details:/ })).toHaveLength(1)
  })

  it('uses the persisted terminal entry once it represents a completed live operation', () => {
    useAppStore.setState({
      turns: {
        session: [
          {
            id: 'compacted',
            role: 'compaction',
            createdAt: 2,
            parts: [],
            compaction: { status: 'completed', reason: 'manual', summary: 'Persisted summary' }
          }
        ]
      },
      compaction: {
        session: {
          id: 'compacted',
          status: 'completed',
          reason: 'manual',
          startedAt: 2,
          text: 'Live summary'
        }
      }
    })
    render(
      <ContextDrawer
        sessionID="session"
        open
        onOpenChange={() => {}}
        onAdmissionChange={() => {}}
      />
    )
    expect(screen.getByText('Persisted summary')).toBeTruthy()
    expect(screen.queryByText('Live summary')).toBeNull()
    expect(screen.getAllByRole('button', { name: /Compaction details:/ })).toHaveLength(1)
  })
})
