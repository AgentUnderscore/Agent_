import { label } from '../../../../shared/labels'
import type { Message, Task } from '../../../../shared/harness/domain'
import { MetaText } from '@/components/common'
import { RoomMessage, RoomSection } from './room-parts'

function chronological(messages: Message[]): Message[] {
  return messages.slice().sort((left, right) => left.createdAt - right.createdAt)
}

/** When to use: show the room transcript chronologically in the room detail page. */
export function RoomTranscriptSection({
  messages
}: {
  messages: Message[]
  tasks: Task[]
}): React.JSX.Element {
  const visible = chronological(messages)
  return (
    <RoomSection title={label('rooms.transcript')}>
      {visible.length === 0 ? (
        <MetaText as="p">{label('rooms.transcriptEmpty')}</MetaText>
      ) : (
        <ol>
          {visible.map((message) => (
            <RoomMessage key={message.id} message={message} />
          ))}
        </ol>
      )}
    </RoomSection>
  )
}
