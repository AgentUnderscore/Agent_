/** A2A-shaped task lifecycle states shared by the orchestrator and adapters. */
export type TaskState =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'auth-required'
  | 'completed'
  | 'failed'
  | 'canceled'
  | 'rejected'

/** One content part carried by a message or artifact. */
export type MessagePart =
  | { kind: 'text'; text: string }
  | { kind: 'file'; uri: string; name?: string; mimeType?: string }
  | { kind: 'data'; data: unknown }

/** A message exchanged between participants or stored in task history. */
export interface Message {
  id: string
  contextId: string
  taskId: string | null
  from: string
  to: string
  parts: MessagePart[]
  createdAt: number
  metadata?: Record<string, unknown>
}

/** A concrete output produced by a task, kept separate from shared memory. */
export interface Artifact {
  artifactId: string
  name?: string
  description?: string
  parts: MessagePart[]
  metadata?: Record<string, unknown>
}

/** A task's current A2A-shaped status object. */
export interface TaskStatus {
  state: TaskState
  message?: string
  updatedAt: number
}

/** A delegated unit of work with parent/child links and produced artifacts. */
export interface Task {
  id: string
  contextId: string
  parentTaskId: string | null
  from: string
  to: string
  status: TaskStatus
  artifacts: Artifact[]
  history?: Message[]
  createdAt: number
  updatedAt: number
}

/** A filesystem location a runtime session may work in. */
export interface WorkspaceRef {
  path: string
  kind?: 'shared' | 'isolated' | 'worktree' | 'clone' | 'remote'
  branch?: string
  /** Resolved commit-ish the workspace was created from, when applicable. */
  baseRef?: string
}
