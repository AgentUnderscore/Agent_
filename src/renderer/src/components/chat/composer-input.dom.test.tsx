// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { label } from '../../../../shared/labels'
import type { PromptFile } from '../../../../shared/prompt-types'
import { ComposerInput } from './composer-input'
import type { Submission } from './session-candidates'
import type { SpeakAs } from './use-speak-as'

const speakAs: SpeakAs = {
  options: [],
  value: '',
  disabled: false,
  leadKnown: false,
  choose: () => {},
  send: async () => {},
  blocks: () => false
}

type SubmitMock = ReturnType<typeof vi.fn<(submission: Submission, files: PromptFile[]) => void>>

function renderComposer(onSubmit: SubmitMock): void {
  render(
    <ComposerInput
      sessionID="ses_composer"
      disabled={false}
      running={false}
      placeholder="Message the agent"
      participants={[]}
      sessions={[]}
      agents={[]}
      quote={null}
      speakAs={speakAs}
      onSubmit={onSubmit}
      onStop={() => {}}
    />
  )
}

afterEach(() => {
  cleanup()
})

describe('ComposerInput', () => {
  it('submits typed text when the Send button is clicked', () => {
    const onSubmit = vi.fn<(submission: Submission, files: PromptFile[]) => void>()
    renderComposer(onSubmit)

    const input = screen.getByPlaceholderText('Message the agent') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'Ship the dense layout' } })
    fireEvent.click(screen.getByRole('button', { name: label('chat.send') }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0][0]).toEqual({ kind: 'message', text: 'Ship the dense layout' })
    expect(onSubmit.mock.calls[0][1]).toEqual([])
    expect(input.value).toBe('')
  })

  it('still submits typed text with Enter', () => {
    const onSubmit = vi.fn<(submission: Submission, files: PromptFile[]) => void>()
    renderComposer(onSubmit)

    const input = screen.getByPlaceholderText('Message the agent') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'Enter sends' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit.mock.calls[0][0]).toEqual({ kind: 'message', text: 'Enter sends' })
  })
})
