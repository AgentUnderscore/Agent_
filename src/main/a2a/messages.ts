import { randomUUID } from 'node:crypto'
import { Role, TaskState as SdkTaskState } from '@a2a-js/sdk'
import type {
  Artifact as SdkArtifact,
  Message as SdkMessage,
  Part as SdkPart,
  TaskState as SdkTaskStateType
} from '@a2a-js/sdk'
import type {
  Artifact,
  MessagePart,
  TaskState
} from '../../shared/harness/domain'

const TASK_STATE_MAP: Record<TaskState, SdkTaskStateType> = {
  submitted: SdkTaskState.TASK_STATE_SUBMITTED,
  working: SdkTaskState.TASK_STATE_WORKING,
  'input-required': SdkTaskState.TASK_STATE_INPUT_REQUIRED,
  'auth-required': SdkTaskState.TASK_STATE_AUTH_REQUIRED,
  completed: SdkTaskState.TASK_STATE_COMPLETED,
  failed: SdkTaskState.TASK_STATE_FAILED,
  canceled: SdkTaskState.TASK_STATE_CANCELED,
  rejected: SdkTaskState.TASK_STATE_REJECTED
}

/** Map an Agent_ task state string to the SDK protobuf TaskState enum. */
export function toSdkTaskState(state: TaskState): SdkTaskStateType {
  return TASK_STATE_MAP[state]
}

function sdkPartToRoom(part: SdkPart): MessagePart | null {
  const content = part.content
  if (!content) return null
  if (content.$case === 'text') return { kind: 'text', text: content.value }
  if (content.$case === 'url') {
    return {
      kind: 'file',
      uri: content.value,
      ...(part.filename ? { name: part.filename } : {}),
      ...(part.mediaType ? { mimeType: part.mediaType } : {})
    }
  }
  if (content.$case === 'data') return { kind: 'data', data: content.value }
  return {
    kind: 'data',
    data: {
      base64: Buffer.from(content.value).toString('base64'),
      ...(part.mediaType ? { mediaType: part.mediaType } : {})
    }
  }
}

function fallbackText(parts: MessagePart[]): string {
  const lines = parts.map((part) => {
    if (part.kind === 'file') return `[file] ${part.uri}`
    if (part.kind === 'data') return `[data] ${JSON.stringify(part.data)}`
    return part.text
  })
  return lines.join('\n').trim()
}

/**
 * When to use: an incoming SDK message must become room prompt text plus
 * preserved non-text parts (files and structured data).
 */
export function convertIncomingMessage(message: SdkMessage): {
  text: string
  parts: MessagePart[]
} {
  const converted = message.parts
    .map(sdkPartToRoom)
    .filter((part): part is MessagePart => part !== null)
  const text = converted
    .filter((part): part is Extract<MessagePart, { kind: 'text' }> => part.kind === 'text')
    .map((part) => part.text)
    .join('\n')
    .trim()
  const nonText = converted.filter((part) => part.kind !== 'text')
  return { text: text || fallbackText(nonText) || '[empty message]', parts: nonText }
}

/** Convert one Agent_ message part to an SDK Part. */
export function toSdkPart(part: MessagePart): SdkPart {
  if (part.kind === 'text') {
    return {
      content: { $case: 'text', value: part.text },
      metadata: undefined,
      filename: '',
      mediaType: 'text/plain'
    }
  }
  if (part.kind === 'file') {
    return {
      content: { $case: 'url', value: part.uri },
      metadata: undefined,
      filename: part.name ?? '',
      mediaType: part.mimeType ?? ''
    }
  }
  return {
    content: { $case: 'data', value: part.data },
    metadata: undefined,
    filename: '',
    mediaType: 'application/json'
  }
}

/** Convert one Agent_ artifact to an SDK artifact for A2A output. */
export function toSdkArtifact(artifact: Artifact): SdkArtifact {
  return {
    artifactId: artifact.artifactId,
    name: artifact.name ?? '',
    description: artifact.description ?? '',
    parts: artifact.parts.map(toSdkPart),
    metadata: artifact.metadata,
    extensions: []
  }
}

/** Build an SDK agent message carrying plain text for status updates. */
export function statusMessage(input: {
  taskId: string
  contextId: string
  text: string
}): SdkMessage {
  return {
    messageId: randomUUID(),
    contextId: input.contextId,
    taskId: input.taskId,
    role: Role.ROLE_AGENT,
    parts: [toSdkPart({ kind: 'text', text: input.text })],
    metadata: undefined,
    extensions: [],
    referenceTaskIds: []
  }
}

/** Read the result summary text from a room task's artifacts. */
export function artifactSummary(artifacts: Artifact[]): string {
  const result = artifacts.find((artifact) => artifact.name === 'result') ?? artifacts[0]
  if (!result) return ''
  return result.parts
    .map((part) => {
      if (part.kind === 'text') return part.text
      if (part.kind === 'file') return `[file] ${part.uri}`
      return `[data] ${JSON.stringify(part.data)}`
    })
    .join('\n')
    .trim()
}
