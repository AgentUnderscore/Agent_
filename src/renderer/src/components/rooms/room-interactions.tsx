import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { RoomSnapshot } from '../../../../shared/harness/room'
import { LabeledField, MetaText, Row, Stack, Title, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAppStore } from '@/stores/app-store'
import type { RoomsState } from '@/stores/rooms-state'
import { useRoomsStore } from '@/stores/rooms-store'
import { FieldError } from './room-participant-fields'
import { roomAdapterLabel } from './room-participant-options'
import {
  pendingRoomPrompts,
  type PendingApprovalPrompt,
  type PendingPrompt,
  type PendingQuestionPrompt
} from './room-interactions-model'
import { RoomRow, RoomSection } from './room-parts'

const OPTION_BUTTON_CLASS =
  'h-auto max-w-full justify-start whitespace-normal break-words text-start'

const APPROVAL_ACTIONS = [
  { decision: 'approved', labelKey: 'rooms.interaction.approve', variant: undefined },
  { decision: 'denied', labelKey: 'rooms.interaction.deny', variant: 'outline' }
] as const

function usePromptResponse(key: string): {
  pending: boolean
  error: string | null
  respond: RoomsState['respond']
} {
  const pending = useRoomsStore((state) => state.responsePending[key] ?? false)
  const error = useRoomsStore((state) => state.responseErrors[key] ?? null)
  const respond = useRoomsStore((state) => state.respond)
  return { pending, error, respond }
}

function promptDomId(sectionId: string, key: string): string {
  return `${sectionId}-prompt-${encodeURIComponent(key)}`
}

function promptIdentity(prompt: PendingPrompt): string {
  return `${prompt.key}#${prompt.seq}`
}

function participantText(prompt: PendingPrompt): string {
  return label('rooms.interaction.participant', {
    handle: prompt.handle,
    harness: roomAdapterLabel(prompt.adapterId)
  })
}

function promptText(prompt: PendingPrompt): string {
  return prompt.kind === 'approval' ? prompt.title : prompt.prompt
}

function contextualName(action: string, prompt: PendingPrompt): string {
  return `${action} · ${participantText(prompt)} · ${promptText(prompt)}`
}

function PromptHeader({ prompt }: { prompt: PendingPrompt }): React.JSX.Element {
  const kind = prompt.kind === 'approval' ? 'approval' : 'question'
  return (
    <>
      <MetaText as="p" wrap>
        {participantText(prompt)}
      </MetaText>
      <Title as="h3">{label(`rooms.interaction.${kind}`)}</Title>
    </>
  )
}

function PromptError({
  prompt,
  errorId,
  error
}: {
  prompt: PendingPrompt
  errorId: string
  error: string | null
}): React.JSX.Element | null {
  if (!error) return null
  return (
    <Stack gap={1}>
      <FieldError id={errorId} message={error} />
      {error === label('rooms.interaction.unavailable') ? (
        <Row wrap>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={contextualName(label('rooms.retry'), prompt)}
            onClick={() => {
              void useRoomsStore.getState().refreshSnapshot()
            }}
          >
            {label('rooms.retry')}
          </Button>
        </Row>
      ) : null}
    </Stack>
  )
}

function ApprovalRow({
  roomId,
  prompt,
  rowId
}: {
  roomId: string
  prompt: PendingApprovalPrompt
  rowId: string
}): React.JSX.Element {
  const { pending, error, respond } = usePromptResponse(prompt.key)
  const errorId = `${rowId}-error`
  const decide = (decision: 'approved' | 'denied'): void => {
    if (pending) return
    void respond(roomId, prompt.handle, {
      kind: 'approval',
      approvalId: prompt.approvalId,
      decision
    })
  }
  return (
    <RoomRow
      as="li"
      id={rowId}
      tabIndex={-1}
      busy={pending}
      className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Stack gap={1}>
        <PromptHeader prompt={prompt} />
        <WrapText as="p">{prompt.title}</WrapText>
        {prompt.detail ? (
          <MetaText as="p" wrap>
            {prompt.detail}
          </MetaText>
        ) : null}
        <Row wrap>
          {APPROVAL_ACTIONS.map((action) => (
            <Button
              key={action.decision}
              type="button"
              variant={action.variant}
              size="sm"
              disabled={pending}
              aria-label={contextualName(label(action.labelKey), prompt)}
              aria-describedby={error ? errorId : undefined}
              onClick={() => decide(action.decision)}
            >
              {label(action.labelKey)}
            </Button>
          ))}
          {pending ? (
            <MetaText as="p" role="status">
              {label('rooms.interaction.pending')}
            </MetaText>
          ) : null}
        </Row>
        <PromptError prompt={prompt} errorId={errorId} error={error} />
      </Stack>
    </RoomRow>
  )
}

function QuestionInput({
  prompt,
  promptId,
  errorId,
  hasError,
  pending,
  draft,
  onDraft,
  onSubmit
}: {
  prompt: PendingQuestionPrompt
  promptId: string
  errorId: string
  hasError: boolean
  pending: boolean
  draft: string
  onDraft: (value: string) => void
  onSubmit: () => void
}): React.JSX.Element {
  const canSubmit = draft.trim() !== '' && !pending
  const submitText = pending
    ? label('rooms.interaction.pending')
    : label('rooms.interaction.submit')
  const describedBy = [promptId, hasError ? errorId : null].filter(Boolean).join(' ')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (canSubmit) onSubmit()
      }}
    >
      <div className="flex flex-col gap-2 @[480px]/interactions:flex-row @[480px]/interactions:items-end">
        <div className="min-w-0 @[480px]/interactions:flex-1">
          <LabeledField as="label" label={label('rooms.interaction.answer')}>
            <Input
              value={draft}
              disabled={pending}
              aria-invalid={hasError || undefined}
              aria-describedby={describedBy}
              onChange={(event) => onDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                event.preventDefault()
                if (canSubmit) onSubmit()
              }}
            />
          </LabeledField>
        </div>
        <Button
          type="submit"
          size="sm"
          className="shrink-0"
          disabled={!canSubmit}
          aria-busy={pending || undefined}
          aria-label={contextualName(submitText, prompt)}
          aria-describedby={hasError ? errorId : undefined}
        >
          {pending ? (
            <span role="status">{label('rooms.interaction.pending')}</span>
          ) : (
            label('rooms.interaction.submit')
          )}
        </Button>
      </div>
    </form>
  )
}

function QuestionRow({
  roomId,
  prompt,
  rowId
}: {
  roomId: string
  prompt: PendingQuestionPrompt
  rowId: string
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const { pending, error, respond } = usePromptResponse(prompt.key)
  const promptId = `${rowId}-prompt`
  const errorId = `${rowId}-error`
  const answer = (text: string): void => {
    if (pending) return
    void respond(roomId, prompt.handle, {
      kind: 'question',
      questionId: prompt.questionId,
      answer: text
    })
  }
  const submitDraft = (): void => {
    const trimmed = draft.trim()
    if (trimmed === '') return
    answer(trimmed)
  }
  const options = prompt.options ?? []
  return (
    <RoomRow
      as="li"
      id={rowId}
      tabIndex={-1}
      busy={pending}
      className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Stack gap={1}>
        <PromptHeader prompt={prompt} />
        <WrapText as="p" id={promptId}>
          {prompt.prompt}
        </WrapText>
        {options.length > 0 ? (
          <Row wrap>
            {options.map((option) => (
              <Button
                key={option}
                type="button"
                variant="outline"
                size="sm"
                className={OPTION_BUTTON_CLASS}
                disabled={pending}
                aria-label={contextualName(option, prompt)}
                aria-describedby={error ? errorId : undefined}
                onClick={() => answer(option)}
              >
                {option}
              </Button>
            ))}
          </Row>
        ) : null}
        <QuestionInput
          prompt={prompt}
          promptId={promptId}
          errorId={errorId}
          hasError={error !== null}
          pending={pending}
          draft={draft}
          onDraft={setDraft}
          onSubmit={submitDraft}
        />
        <PromptError prompt={prompt} errorId={errorId} error={error} />
      </Stack>
    </RoomRow>
  )
}

function PromptRow({
  roomId,
  prompt,
  rowId
}: {
  roomId: string
  prompt: PendingPrompt
  rowId: string
}): React.JSX.Element {
  if (prompt.kind === 'approval') {
    return <ApprovalRow roomId={roomId} prompt={prompt} rowId={rowId} />
  }
  return <QuestionRow roomId={roomId} prompt={prompt} rowId={rowId} />
}

/** When to use: show unresolved room approvals and questions inline in the room view. */
export function RoomInteractions({
  snapshot
}: {
  snapshot: RoomSnapshot
}): React.JSX.Element | null {
  const enabled = useAppStore((state) => state.harnessOrchestrator)
  const sectionId = useId()
  const headingId = `${sectionId}-heading`
  const prompts = useMemo(() => pendingRoomPrompts(snapshot), [snapshot])
  const focusedKeyRef = useRef<string | null>(null)
  const previousKeysRef = useRef<string[] | null>(null)
  const rowKeyById = new Map(
    prompts.map((prompt) => {
      const identity = promptIdentity(prompt)
      return [promptDomId(sectionId, identity), identity]
    })
  )

  useEffect(() => {
    const previous = previousKeysRef.current
    const keys = prompts.map(promptIdentity)
    previousKeysRef.current = keys
    if (!enabled) return
    if (previous === null) return
    const current = new Set(keys)
    const focused = focusedKeyRef.current
    if (focused === null || current.has(focused)) return
    const active = document.activeElement
    const lost = active === null || active === document.body || !document.contains(active)
    if (!lost) return
    const previousIndex = previous.indexOf(focused)
    const nextKey = previous.slice(previousIndex + 1).find((key) => current.has(key))
    const nextRow = nextKey ? document.getElementById(promptDomId(sectionId, nextKey)) : null
    if (nextRow) {
      nextRow.focus({ preventScroll: true })
      focusedKeyRef.current = nextKey ?? null
      return
    }
    document.getElementById(headingId)?.focus({ preventScroll: true })
    focusedKeyRef.current = null
  }, [enabled, prompts, headingId, sectionId])

  if (!enabled) return null

  return (
    <RoomSection
      title={label('rooms.interaction.title')}
      headingId={headingId}
      headingTabIndex={-1}
    >
      <div
        className="@container/interactions"
        onFocus={(event) => {
          const target = event.target
          if (!(target instanceof HTMLElement)) return
          const key = rowKeyById.get(target.closest('li')?.id ?? '')
          if (key) focusedKeyRef.current = key
        }}
      >
        {prompts.length === 0 ? (
          <MetaText as="p">{label('rooms.interaction.empty')}</MetaText>
        ) : (
          <Stack as="ul" gap={0} labelledBy={headingId}>
            {prompts.map((prompt) => {
              const identity = promptIdentity(prompt)
              return (
                <PromptRow
                  key={identity}
                  roomId={snapshot.room.id}
                  prompt={prompt}
                  rowId={promptDomId(sectionId, identity)}
                />
              )
            })}
          </Stack>
        )}
      </div>
    </RoomSection>
  )
}
