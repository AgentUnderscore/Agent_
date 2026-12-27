// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { A2uiActionRecord } from '../../../../../shared/a2ui-channel'
import { useAppStore } from '@/stores/app-store'
import { testSurface } from '@/test/a2ui-surface'
import type { A2uiActionSender } from './a2ui-action-queue'
import { A2uiActionCard } from './a2ui-action-card'
import { A2uiRenderer } from './a2ui-renderer'
import demo from './demo.json'

interface Deferred {
  promise: Promise<void>
  resolve: () => void
  reject: (error: Error) => void
}

function deferred(): Deferred {
  let resolve: () => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function queuedSender(): {
  sender: A2uiActionSender
  calls: Array<Deferred & { args: [string, string] }>
} {
  const calls: Array<Deferred & { args: [string, string] }> = []
  const sender: A2uiActionSender = (sessionID, text) => {
    const next = { ...deferred(), args: [sessionID, text] as [string, string] }
    calls.push(next)
    return next.promise
  }
  return { sender, calls }
}

const BUTTON_SURFACE = testSurface([
  { id: 'root', component: 'Column', children: ['send'] },
  {
    id: 'send',
    component: 'Button',
    label: 'Send answer',
    onClick: { event: { name: 'answer', context: { choice: 'yes' } } }
  }
])

const IMAGE = 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E'

const VARIANT_SURFACE = testSurface(
  [
    { id: 'root', component: 'Row', children: ['variantA', 'variantB', 'variantC'] },
    {
      id: 'variantA',
      component: 'VariantChoice',
      label: 'Use this version',
      selectedLabel: 'Selected direction A',
      value: 'A',
      selected: { '@path': '/variant/selected' },
      onChoose: {
        event: { name: 'choose_variant', context: { choice: 'A', label: 'Compact stat' } }
      }
    },
    {
      id: 'variantB',
      component: 'VariantChoice',
      label: 'Use this version',
      selectedLabel: 'Selected direction B',
      value: 'B',
      selected: { '@path': '/variant/selected' },
      onChoose: {
        event: { name: 'choose_variant', context: { choice: 'B', label: 'Table first' } }
      }
    },
    {
      id: 'variantC',
      component: 'VariantChoice',
      label: 'Use this version',
      selectedLabel: 'Selected direction C',
      value: 'C',
      selected: { '@path': '/variant/selected' },
      onChoose: { event: { name: 'choose_variant', context: { choice: 'C', label: 'Story rail' } } }
    }
  ],
  { variant: { selected: '' } }
)

const IMAGE_SURFACE = testSurface(
  [
    { id: 'root', component: 'Column', children: ['grid'] },
    {
      id: 'grid',
      component: 'ImageGrid',
      label: 'Cover options',
      selected: { '@path': '/image/selected' },
      images: [
        { id: 'calm', src: IMAGE, alt: 'Calm gradient', caption: 'Teal horizon' },
        { id: 'bold', src: IMAGE, alt: 'Bold blocks', caption: 'Editorial blocks' }
      ],
      onSelect: {
        event: { name: 'choose_image', context: { imageId: { '@path': '/image/selected' } } }
      }
    }
  ],
  { image: { selected: '' } }
)

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('A2uiRenderer actions', () => {
  it('shows pending, sent, failure and retry for one action', async () => {
    const { sender, calls } = queuedSender()
    render(<A2uiRenderer messages={BUTTON_SURFACE} sessionID="ses_1" sendAction={sender} />)

    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    expect(screen.getByRole('status').textContent).toContain('Sending')
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].args[0]).toBe('ses_1')
    expect(calls[0].args[1]).toContain('[A2UI action]')
    expect(calls[0].args[1]).toContain('"action":"answer"')

    await act(async () => calls[0].resolve())
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Sent'))

    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() => expect(calls).toHaveLength(2))
    await act(async () => calls[1].reject(new Error('simulated offline')))
    await waitFor(() => {
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toContain('Could not send')
      expect(alert.textContent).toContain('simulated offline')
    })
    expect(screen.queryByRole('status')).toBeNull()
    const retry = screen.getByRole('button', { name: 'Retry answer' })

    fireEvent.click(retry)
    await waitFor(() => expect(calls).toHaveLength(3))
    expect(calls[2].args[1]).toContain('"action":"answer"')
    await act(async () => calls[2].resolve())
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Sent'))
    expect(screen.queryByRole('button', { name: 'Retry answer' })).toBeNull()
  })

  it('uses the structured main channel when preload exposes it', async () => {
    const submit = vi.fn(async () => ({}))
    Object.assign(window, { api: { a2uiSubmitAction: submit } })
    render(<A2uiRenderer messages={BUTTON_SURFACE} sessionID="ses_channel" />)

    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))

    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionID: 'ses_channel',
        surfaceId: 'test',
        action: 'answer',
        context: { choice: 'yes' }
      })
    )
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Sent'))
  })

  it('ignores a second click while delivery is still pending', async () => {
    const { sender, calls } = queuedSender()
    render(<A2uiRenderer messages={BUTTON_SURFACE} sessionID="ses_1" sendAction={sender} />)

    const button = screen.getByRole('button', { name: 'Send answer' })
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(screen.getByRole('status').textContent).toContain('Sending')
    expect(
      screen.getByRole('button', { name: 'Send answer' }).closest('[data-a2ui-renderer]')
    ).toBeTruthy()

    await act(async () => calls[0].resolve())
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Sent'))
    expect(calls).toHaveLength(1)
  })

  it('queues a distinct action submitted while another is still pending', async () => {
    const { sender, calls } = queuedSender()
    render(
      <A2uiRenderer
        messages={demo.messages as unknown as Record<string, unknown>[]}
        sessionID="ses_1"
        sendAction={sender}
      />
    )

    const footerStatus = (): HTMLElement => screen.getAllByRole('status').at(-1) as HTMLElement

    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(footerStatus().textContent).toContain('Sending')

    const variants = screen.getAllByRole('button', { name: 'Use this version' })
    fireEvent.click(variants[0])
    expect(screen.getByRole('button', { name: /direction A/ })).toBeTruthy()
    expect(calls).toHaveLength(1)

    await act(async () => calls[0].resolve())
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1].args[1]).toContain('"action":"choose_variant"')
    expect(calls[1].args[1]).toContain('"choice":"A"')
    await act(async () => calls[1].resolve())
    await waitFor(() => expect(footerStatus().textContent).toContain('Sent'))
  })

  it('announces a failed action card as an alert and offers retry', () => {
    const previous = useAppStore.getState().retryA2uiAction
    const retry = vi.fn(async () => {})
    useAppStore.setState({ retryA2uiAction: retry })
    const failed: A2uiActionRecord = {
      id: 'a2a_failed',
      sessionID: 'ses_1',
      surfaceId: 'test',
      action: 'answer',
      context: { choice: 'yes' },
      status: 'failed',
      error: 'session offline',
      promptText: '[A2UI action] {}',
      messageID: 'msg_failed',
      createdAt: 1,
      updatedAt: 2
    }
    try {
      render(<A2uiActionCard action={failed} sessionID="ses_1" />)
      const alert = screen.getByRole('alert')
      expect(alert.textContent).toContain('Failed')
      expect(alert.getAttribute('aria-describedby')).toBeTruthy()
      expect(screen.getByText('session offline')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
      expect(retry).toHaveBeenCalledWith('ses_1', 'a2a_failed')
    } finally {
      useAppStore.setState({ retryA2uiAction: previous })
    }
  })

  it('disables variants after a choice and sends the selected direction', async () => {
    const { sender, calls } = queuedSender()
    render(<A2uiRenderer messages={VARIANT_SURFACE} sessionID="ses_1" sendAction={sender} />)

    const buttons = screen.getAllByRole('button', { name: 'Use this version' })
    fireEvent.click(buttons[1])

    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].args[1]).toContain('"action":"choose_variant"')
    expect(calls[0].args[1]).toContain('"choice":"B"')
    await act(async () => calls[0].resolve())
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Selected direction B' })).toBeTruthy()
    )
    const variantButtons = screen.getAllByRole('button').filter((button) => {
      const text = button.textContent ?? ''
      return text.includes('Use this version') || text.includes('Selected direction')
    })
    expect(variantButtons).toHaveLength(3)
    for (const button of variantButtons) {
      expect((button as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it('opens the existing image viewer from a tile and closes it again', async () => {
    const { sender } = queuedSender()
    const view = render(
      <A2uiRenderer messages={IMAGE_SURFACE} sessionID="ses_1" sendAction={sender} />
    )

    const expand = screen.getByRole('button', { name: 'View Calm gradient larger' })
    fireEvent.click(expand)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getAllByAltText('Calm gradient').length).toBeGreaterThan(0)
    expect(within(dialog).getByText('1 of 2')).toBeTruthy()

    fireEvent.keyDown(view.container.ownerDocument, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'View Calm gradient larger' })).toBeTruthy()
  })
})

describe('A2uiRenderer demo round-trips', () => {
  it('sends question, image, variant and filter actions from the full demo', async () => {
    const sent: string[] = []
    const sender: A2uiActionSender = async (_sessionID, text) => {
      sent.push(text)
    }
    render(
      <A2uiRenderer
        messages={demo.messages as unknown as Record<string, unknown>[]}
        sessionID="ses_demo"
        sendAction={sender}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toContain('"action":"answer"')
    expect(sent[0]).toContain('"choice":"focused"')

    const note = screen.getByLabelText('Add a note')
    fireEvent.change(note, { target: { value: 'Ship the dense layout' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }))
    await waitFor(() => expect(sent).toHaveLength(2))
    expect(sent[1]).toContain('"note":"Ship the dense layout"')

    const calmTile = screen.getByAltText('Calm gradient').closest('button')
    expect(calmTile).toBeTruthy()
    fireEvent.click(calmTile as HTMLButtonElement)
    await waitFor(() => expect(sent).toHaveLength(3))
    expect(sent[2]).toContain('"action":"choose_image"')
    expect(sent[2]).toContain('"imageId":"calm"')
    expect(calmTile?.getAttribute('aria-pressed')).toBe('true')

    const variants = screen.getAllByRole('button', { name: 'Use this version' })
    fireEvent.click(variants[0])
    await waitFor(() => expect(sent).toHaveLength(4))
    expect(sent[3]).toContain('"action":"choose_variant"')
    expect(sent[3]).toContain('"choice":"A"')

    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }))
    await waitFor(() => expect(sent).toHaveLength(5))
    expect(sent[4]).toContain('"action":"apply_filters"')
    expect(sent[4]).toContain('"channels":["email","in-app"]')
  })
})
