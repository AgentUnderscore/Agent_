import { label } from '../../../../shared/labels'
import type { RoomParticipantView } from '../../../../shared/harness/room'
import { Grow, HintText, LabeledField, MetaText, Row } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useRoomsStore } from '@/stores/rooms-store'

function MentionHints({ handles }: { handles: string[] }): React.JSX.Element {
  if (handles.length === 0) {
    return <MetaText as="span">{label('rooms.composer.noParticipants')}</MetaText>
  }
  return (
    <Row wrap>
      {handles.map((handle) => (
        <MetaText key={handle}>{label('rooms.composer.mention', { handle })}</MetaText>
      ))}
    </Row>
  )
}

/** When to use: write and send one peer-room message with Enter and Shift+Enter handling. */
export function RoomComposer({
  roomId,
  participants
}: {
  roomId: string
  participants: RoomParticipantView[]
}): React.JSX.Element {
  const draft = useRoomsStore((state) => state.drafts[roomId] ?? '')
  const pending = useRoomsStore((state) => state.postPending[roomId] ?? false)
  const error = useRoomsStore((state) => state.postErrors[roomId] ?? null)
  const setDraft = useRoomsStore((state) => state.setDraft)
  const postMessage = useRoomsStore((state) => state.postMessage)
  const handles = participants.map((participant) => participant.handle)
  const errorId = `room-composer-error-${roomId}`
  const canSend = draft.trim() !== '' && !pending

  const submit = async (): Promise<void> => {
    if (draft.trim() === '' || useRoomsStore.getState().postPending[roomId]) return
    await postMessage(roomId, draft)
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey) return
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    event.preventDefault()
    void submit()
  }

  return (
    <form
      className="flex shrink-0 flex-col gap-2 border-t border-border/60 bg-background px-6 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <LabeledField as="label" label={label('rooms.composer.label')}>
        <Textarea
          value={draft}
          rows={3}
          className="max-h-40 resize-none overflow-y-auto"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => setDraft(roomId, event.target.value)}
          onKeyDown={handleKeyDown}
        />
      </LabeledField>
      {error ? (
        <div id={errorId} role="alert">
          <HintText tone="danger" className="p-0">
            {error}
          </HintText>
        </div>
      ) : null}
      <Row wrap className="justify-between">
        <Grow>
          <MentionHints handles={handles} />
        </Grow>
        <Button type="submit" disabled={!canSend}>
          {pending ? label('rooms.composer.pending') : label('rooms.composer.send')}
        </Button>
      </Row>
    </form>
  )
}
