import { label } from '../../../../shared/labels'
import type { RoomParticipantView } from '../../../../shared/harness/room'
import { MetaText, Row, Title } from '@/components/common'
import { roomAdapterLabel } from './room-participant-options'
import { RoomRow, RoomSection } from './room-parts'

/** When to use: list room participants with status and busy state, or its empty state. */
export function RoomParticipantsSection({
  participants
}: {
  participants: RoomParticipantView[]
}): React.JSX.Element {
  return (
    <RoomSection title={label('rooms.participants')}>
      {participants.length === 0 ? (
        <MetaText as="p">{label('rooms.participantsEmpty')}</MetaText>
      ) : (
        <ul>
          {participants.map((participant) => (
            <RoomRow as="li" key={participant.handle}>
              <Row wrap>
                <Title>
                  {label('rooms.participant', {
                    name: participant.name,
                    handle: participant.handle
                  })}
                </Title>
                <MetaText>{label(`rooms.participantStatus.${participant.status}`)}</MetaText>
                {participant.kind === 'runtime' && participant.adapterId ? (
                  <MetaText>
                    {label('rooms.participantAdapter', {
                      adapter: roomAdapterLabel(participant.adapterId)
                    })}
                  </MetaText>
                ) : null}
                {participant.kind === 'runtime' && participant.model ? (
                  <MetaText>
                    {label('rooms.participantModel', { model: participant.model })}
                  </MetaText>
                ) : null}
                <MetaText>
                  {participant.busy ? label('rooms.busy') : label('rooms.notBusy')}
                </MetaText>
              </Row>
            </RoomRow>
          ))}
        </ul>
      )}
    </RoomSection>
  )
}
