import { label } from '../../../../shared/labels'
import type {
  Artifact,
  Message,
  MessagePart,
  Task,
  TaskState
} from '../../../../shared/harness/domain'
import { HintText, MetaText, Row, Stack, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useRoomsStore } from '@/stores/rooms-store'
import { RoomMessage, RoomParts, RoomRow, RoomSection } from './room-parts'

const CANCELABLE: ReadonlySet<TaskState> = new Set([
  'submitted',
  'working',
  'input-required',
  'auth-required'
])

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue)
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, stableValue(item)] as const)
    return Object.fromEntries(entries)
  }
  return value
}

function partShape(part: MessagePart): unknown {
  if (part.kind === 'text') return { kind: 'text', text: part.text }
  if (part.kind === 'file') {
    return {
      kind: 'file',
      uri: part.uri,
      name: part.name ?? null,
      mimeType: part.mimeType ?? null
    }
  }
  return { kind: 'data', data: stableValue(part.data) }
}

function partKey(part: MessagePart): string {
  return JSON.stringify(partShape(part))
}

function messageKey(message: Message): string {
  return JSON.stringify({
    taskId: message.taskId ?? null,
    from: message.from,
    to: message.to,
    parts: message.parts.map(partShape)
  })
}

function uniqueHistory(task: Task, messages: Message[]): Message[] {
  const topLevel = new Set(messages.map(messageKey))
  return (task.history ?? []).filter((message) => !topLevel.has(messageKey(message)))
}

function referencedArtifactIds(message: Message): string[] {
  const artifacts = message.metadata?.artifacts
  if (!Array.isArray(artifacts)) return []
  const ids: string[] = []
  for (const entry of artifacts) {
    if (typeof entry === 'string') {
      ids.push(entry)
    } else if (entry && typeof entry === 'object') {
      const id = (entry as { artifactId?: unknown }).artifactId ?? (entry as { id?: unknown }).id
      if (typeof id === 'string') ids.push(id)
    }
  }
  return ids
}

function containsAllParts(message: Message, artifact: Artifact): boolean {
  if (artifact.parts.length === 0) return false
  const remaining = message.parts.map(partKey)
  return artifact.parts.every((part) => {
    const index = remaining.indexOf(partKey(part))
    if (index === -1) return false
    remaining.splice(index, 1)
    return true
  })
}

function artifactShownInTranscript(artifact: Artifact, messages: Message[]): boolean {
  return messages.some(
    (message) =>
      referencedArtifactIds(message).includes(artifact.artifactId) &&
      containsAllParts(message, artifact)
  )
}

function TaskCancelButton({
  roomId,
  taskId
}: {
  roomId: string
  taskId: string
}): React.JSX.Element {
  const pending = useRoomsStore((state) => state.cancelPending[taskId] ?? false)
  const cancelTask = useRoomsStore((state) => state.cancelTask)
  const text = pending ? label('rooms.task.canceling') : label('rooms.task.cancel', { id: taskId })
  return (
    <Row>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        aria-label={text}
        onClick={() => void cancelTask(roomId, taskId)}
      >
        {text}
      </Button>
    </Row>
  )
}

function TaskCancelError({ taskId }: { taskId: string }): React.JSX.Element | null {
  const error = useRoomsStore((state) => state.cancelErrors[taskId] ?? null)
  if (!error) return null
  return (
    <div role="alert">
      <HintText tone="danger" className="p-0">
        {error}
      </HintText>
    </div>
  )
}

function ArtifactItem({ artifact }: { artifact: Artifact }): React.JSX.Element {
  const idLabel = label('rooms.artifact', { id: artifact.artifactId })
  return (
    <li>
      <Stack gap={1}>
        <Row wrap>
          {artifact.name ? <Title>{artifact.name}</Title> : null}
          <MetaText>{idLabel}</MetaText>
        </Row>
        {artifact.description ? (
          <MetaText as="p" wrap>
            {artifact.description}
          </MetaText>
        ) : null}
        <RoomParts parts={artifact.parts} labelText={idLabel} />
      </Stack>
    </li>
  )
}

function TaskArtifacts({ artifacts }: { artifacts: Artifact[] }): React.JSX.Element {
  return (
    <Stack gap={1}>
      <Title as="h3">{label('rooms.artifacts')}</Title>
      {artifacts.length === 0 ? (
        <MetaText as="p">{label('rooms.artifactsEmpty')}</MetaText>
      ) : (
        <Stack as="ul" gap={2}>
          {artifacts.map((artifact) => (
            <ArtifactItem key={artifact.artifactId} artifact={artifact} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}

function TaskHistory({ history }: { history: Message[] }): React.JSX.Element | null {
  if (history.length === 0) return null
  return (
    <Stack gap={1}>
      <Title as="h3">{label('rooms.history')}</Title>
      <ol>
        {history.map((message) => (
          <RoomMessage key={message.id} message={message} />
        ))}
      </ol>
    </Stack>
  )
}

function TaskRow({
  task,
  roomId,
  messages
}: {
  task: Task
  roomId: string
  messages: Message[]
}): React.JSX.Element {
  const history = uniqueHistory(task, messages)
  const artifacts = task.artifacts.filter(
    (artifact) => !artifactShownInTranscript(artifact, messages)
  )
  return (
    <RoomRow as="li">
      <Stack gap={1}>
        <Row wrap>
          <Title>{label('rooms.task', { id: task.id })}</Title>
          <MetaText>
            {task.from} → {task.to}
          </MetaText>
          <MetaText>{label(`rooms.taskState.${task.status.state}`)}</MetaText>
        </Row>
        {task.parentTaskId ? (
          <MetaText>{label('rooms.task.parent', { id: task.parentTaskId })}</MetaText>
        ) : null}
        {task.status.message ? <p className="break-words">{task.status.message}</p> : null}
        {CANCELABLE.has(task.status.state) ? (
          <TaskCancelButton roomId={roomId} taskId={task.id} />
        ) : null}
        <TaskCancelError taskId={task.id} />
        <TaskArtifacts artifacts={artifacts} />
        <TaskHistory history={history} />
      </Stack>
    </RoomRow>
  )
}

/** When to use: list room tasks in snapshot order with artifacts, history and cancel actions. */
export function RoomTasksSection({
  tasks,
  messages,
  roomId
}: {
  tasks: Task[]
  messages: Message[]
  roomId: string
}): React.JSX.Element {
  return (
    <RoomSection title={label('rooms.tasks')}>
      {tasks.length === 0 ? (
        <MetaText as="p">{label('rooms.tasksEmpty')}</MetaText>
      ) : (
        <Stack as="ul" gap={0}>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} roomId={roomId} messages={messages} />
          ))}
        </Stack>
      )}
    </RoomSection>
  )
}
