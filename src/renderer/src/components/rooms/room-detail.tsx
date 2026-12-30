import type { RoomSnapshot } from '../../../../shared/harness/room'
import { Stack } from '@/components/common'
import { RoomParticipantsSection } from './room-participants'
import { RoomPolicySection } from './room-policy'
import { RoomTasksSection } from './room-tasks'
import { RoomTranscriptSection } from './room-transcript'

/** When to use: show one room's policy, participants, tasks and transcript in order. */
export function RoomDetail({ snapshot }: { snapshot: RoomSnapshot }): React.JSX.Element {
  return (
    <Stack gap={5}>
      <RoomPolicySection room={snapshot.room} />
      <RoomParticipantsSection participants={snapshot.participants} />
      <RoomTasksSection
        tasks={snapshot.tasks}
        messages={snapshot.messages}
        roomId={snapshot.room.id}
      />
      <RoomTranscriptSection messages={snapshot.messages} tasks={snapshot.tasks} />
    </Stack>
  )
}
