import { TaskState as SdkTaskState } from '@a2a-js/sdk'
import type {
  Artifact as SdkArtifact,
  Message as SdkMessage,
  Part as SdkPart,
  Task as SdkTask,
  TaskArtifactUpdateEvent as SdkTaskArtifactUpdateEvent
} from '@a2a-js/sdk'

/** Normalized task state vocabulary shared with the room orchestrator. */
export type A2aTaskState =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'auth-required'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'rejected'

/** One prompt the remote agent asked for while a task is suspended. */
export interface A2aPendingPrompt {
  kind: 'approval' | 'question'
  id: string
  title?: string
  detail?: string
  prompt?: string
  options?: string[]
}

const STATE_MAP: Record<number, A2aTaskState> = {
  [SdkTaskState.TASK_STATE_SUBMITTED]: 'submitted',
  [SdkTaskState.TASK_STATE_WORKING]: 'working',
  [SdkTaskState.TASK_STATE_COMPLETED]: 'completed',
  [SdkTaskState.TASK_STATE_FAILED]: 'failed',
  [SdkTaskState.TASK_STATE_CANCELED]: 'canceled',
  [SdkTaskState.TASK_STATE_INPUT_REQUIRED]: 'input-required',
  [SdkTaskState.TASK_STATE_AUTH_REQUIRED]: 'auth-required',
  [SdkTaskState.TASK_STATE_REJECTED]: 'rejected'
}

const TERMINAL_STATES: ReadonlySet<A2aTaskState> = new Set([
  'completed',
  'failed',
  'canceled',
  'rejected'
])

/** Map one SDK task state enum to the shared vocabulary. */
export function mapA2aState(state: SdkTaskState | undefined): A2aTaskState {
  return (state !== undefined ? STATE_MAP[state] : undefined) ?? 'working'
}

/** Whether a normalized state is terminal. */
export function isTerminalA2aState(state: A2aTaskState): boolean {
  return TERMINAL_STATES.has(state)
}

/** Whether a value is an SDK task snapshot rather than a direct message. */
export function isSdkTask(value: unknown): value is SdkTask {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return !Array.isArray(record.parts) && ('status' in record || 'artifacts' in record)
}

function partText(part: SdkPart): string {
  const content = part.content
  if (!content) return ''
  if (content.$case === 'text') return content.value
  if (content.$case === 'url') return `[file] ${content.value}`
  if (content.$case === 'data') return `[data] ${JSON.stringify(content.value)}`
  return `[file] ${part.filename || part.mediaType || 'binary'}`
}

/** Join an SDK message's parts into plain display text. */
export function sdkMessageText(message: SdkMessage | undefined): string {
  if (!message) return ''
  return message.parts
    .map(partText)
    .filter((text) => text.length > 0)
    .join('\n')
    .trim()
}

/** Join one artifact's parts into plain display text. */
export function artifactText(artifact: SdkArtifact): string {
  return artifact.parts
    .map(partText)
    .filter((text) => text.length > 0)
    .join('\n')
    .trim()
}

/** Join every artifact in order into one result summary. */
export function artifactsText(artifacts: Iterable<SdkArtifact>): string {
  return [...artifacts]
    .map(artifactText)
    .filter((text) => text.length > 0)
    .join('\n\n')
    .trim()
}

/** Apply one streaming artifact update to an accumulated artifact map. */
export function applyArtifactUpdate(
  artifacts: Map<string, SdkArtifact>,
  event: SdkTaskArtifactUpdateEvent
): void {
  const artifact = event.artifact
  if (!artifact) return
  const id = artifact.artifactId || `artifact-${artifacts.size + 1}`
  if (!event.append) {
    artifacts.set(id, { ...artifact, artifactId: id })
    return
  }
  const previous = artifacts.get(id)
  if (!previous) {
    artifacts.set(id, { ...artifact, artifactId: id })
    return
  }
  const parts = [...previous.parts]
  for (const part of artifact.parts) {
    const last = parts[parts.length - 1]
    if (last?.content?.$case === 'text' && part.content?.$case === 'text') {
      parts[parts.length - 1] = {
        ...last,
        content: { $case: 'text', value: last.content.value + part.content.value }
      }
    } else {
      parts.push(part)
    }
  }
  artifacts.set(id, {
    ...previous,
    name: artifact.name || previous.name,
    description: artifact.description || previous.description,
    parts,
    metadata: artifact.metadata ?? previous.metadata,
    extensions: artifact.extensions.length ? artifact.extensions : previous.extensions
  })
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items = value.filter((item): item is string => typeof item === 'string' && item.length > 0)
  return items.length > 0 ? items : undefined
}

/**
 * When to use: an A2A task suspends in input-required; read the server's
 * pending metadata when present (Agent_ approvals/questions) and otherwise
 * surface the status text as a generic question prompt.
 */
export function pendingPromptFromStatus(
  metadata: Record<string, unknown> | undefined,
  statusText: string,
  fallbackId: string
): A2aPendingPrompt {
  const pending = asRecord(metadata?.a2aPending)
  const kind = pending?.kind === 'approval' || pending?.kind === 'question' ? pending.kind : null
  const id = nonEmpty(pending?.id) ?? fallbackId
  if (kind === 'approval') {
    const title = nonEmpty(pending?.title) ?? (statusText || 'Approval required')
    const remainder = statusText.startsWith(title)
      ? statusText.slice(title.length).trim()
      : statusText
    const detail = nonEmpty(pending?.detail) ?? nonEmpty(remainder)
    return {
      kind: 'approval',
      id,
      title,
      ...(detail ? { detail } : {})
    }
  }
  const prompt =
    (kind === 'question' ? nonEmpty(pending?.prompt) : undefined) ??
    (statusText || 'The remote agent requires additional input.')
  const options = kind === 'question' ? stringList(pending?.options) : undefined
  return {
    kind: 'question',
    id,
    prompt,
    ...(options ? { options } : {})
  }
}
