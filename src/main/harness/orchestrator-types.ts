import type { Message, WorkspaceRef } from '../../shared/harness/domain'

/** Lifecycle of a persisted runtime session binding. */
export type HarnessSessionState = 'active' | 'closed'

/** One persisted runtime session binding: harness, native ref, workspace and state. */
export interface HarnessSessionRecord {
  id: string
  adapterId: string
  nativeRef: string | null
  workspace: WorkspaceRef | null
  state: HarnessSessionState
  createdAt: number
  updatedAt: number
  metadata?: Record<string, unknown>
}

/** Filter for listing persisted delegated tasks. */
export interface TaskFilter {
  contextId?: string
  parentTaskId?: string
}

/** Why an inbox message was delivered to a participant. */
export type InboxKind =
  | 'message'
  | 'task-assigned'
  | 'task-result'
  | 'task-failed'
  | 'task-canceled'

/** One message waiting in a participant's inbox. */
export interface InboxMessage {
  id: string
  recipient: string
  sender: string
  taskId: string | null
  kind: InboxKind
  message: Message
  createdAt: number
  readAt: number | null
}
