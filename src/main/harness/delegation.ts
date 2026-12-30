import { randomUUID } from 'node:crypto'
import type { Artifact, MessagePart, Task, TaskState } from '../../shared/harness/domain'
import type { HarnessStore } from './store'
import type { InboxKind } from './orchestrator-types'

/** Input for creating a delegated child task in the task graph. */
export interface CreateTaskInput {
  id?: string
  contextId: string
  parentTaskId?: string | null
  from: string
  to: string
  instruction: string
  inputs?: MessagePart[]
}

/** Input for completing a task with a summary and optional extra artifacts. */
export interface CompleteTaskInput {
  summary: string
  artifacts?: Artifact[]
}

/** Limits and injectable clock/id hooks for the delegation task graph. */
export interface DelegationGraphOptions {
  maxDepth?: number
  now?: () => number
  idFactory?: () => string
}

const TERMINAL_STATES: ReadonlySet<TaskState> = new Set([
  'completed',
  'failed',
  'canceled',
  'rejected'
])

function requireTask(store: HarnessStore, id: string): Task {
  const task = store.getTask(id)
  if (!task) throw new Error(`Task not found: ${id}`)
  return task
}

function ancestorChain(store: HarnessStore, parentTaskId: string): Task[] {
  const chain: Task[] = []
  const seen = new Set<string>()
  let currentId: string | null = parentTaskId
  while (currentId) {
    if (seen.has(currentId)) throw new Error('Task parent cycle detected')
    seen.add(currentId)
    const task = store.getTask(currentId)
    if (!task) throw new Error(`Parent task not found: ${currentId}`)
    chain.push(task)
    currentId = task.parentTaskId
  }
  return chain
}

function assertMutable(task: Task, action: string): void {
  if (TERMINAL_STATES.has(task.status.state)) {
    throw new Error(`Cannot ${action} task ${task.id} in terminal state ${task.status.state}`)
  }
}

function descendants(store: HarnessStore, rootId: string): Task[] {
  const result: Task[] = []
  const seen = new Set<string>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    const id = queue.shift()!
    for (const child of store.listTasks({ parentTaskId: id })) {
      if (seen.has(child.id)) continue
      seen.add(child.id)
      result.push(child)
      queue.push(child.id)
    }
  }
  return result
}

function deliverToInbox(
  store: HarnessStore,
  task: Task,
  kind: InboxKind,
  summary: string,
  idFactory: () => string,
  now: () => number
): void {
  const createdAt = now()
  store.inbox.deliver({
    id: idFactory(),
    recipient: task.from,
    sender: task.to,
    taskId: task.id,
    kind,
    message: {
      id: idFactory(),
      contextId: task.contextId,
      taskId: task.id,
      from: task.to,
      to: task.from,
      parts: [{ kind: 'text', text: summary }],
      createdAt
    },
    createdAt,
    readAt: null
  })
}

/**
 * When to use: orchestrator delegation needs a small persisted task graph with
 * parent/child links, depth and delegation-cycle guards, result delivery to
 * the delegating participant's inbox, and parent-to-child cancel cascades.
 */
export class DelegationGraph {
  private readonly maxDepth: number
  private readonly now: () => number
  private readonly idFactory: () => string

  constructor(
    private readonly store: HarnessStore,
    options: DelegationGraphOptions = {}
  ) {
    this.maxDepth = options.maxDepth ?? 3
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
  }

  /** Create a submitted task after checking parent depth and delegation cycles. */
  createTask(input: CreateTaskInput): Task {
    const id = input.id?.trim() || this.idFactory()
    if (!id) throw new Error('Task id must not be empty')
    if (this.store.getTask(id)) throw new Error(`Task already exists: ${id}`)
    if (input.to === input.from) {
      throw new Error(`Delegation cycle: ${input.to} cannot delegate to itself`)
    }
    const parentTaskId = input.parentTaskId ?? null
    const chain = parentTaskId ? ancestorChain(this.store, parentTaskId) : []
    if (chain.some((ancestor) => ancestor.from === input.to)) {
      throw new Error(`Delegation cycle: ${input.to} already originated an ancestor task`)
    }
    if (chain.length > this.maxDepth) {
      throw new Error(`Delegation depth ${chain.length} exceeds limit ${this.maxDepth}`)
    }
    const now = this.now()
    const historyId = this.idFactory()
    const task: Task = {
      id,
      contextId: input.contextId,
      parentTaskId,
      from: input.from,
      to: input.to,
      status: { state: 'submitted', updatedAt: now },
      artifacts: [],
      history: [
        {
          id: historyId,
          contextId: input.contextId,
          taskId: id,
          from: input.from,
          to: input.to,
          parts: [{ kind: 'text', text: input.instruction }, ...(input.inputs ?? [])],
          createdAt: now
        }
      ],
      createdAt: now,
      updatedAt: now
    }
    this.store.saveTask(task)
    return task
  }

  /** Move a task to a new lifecycle state and persist the change. */
  updateState(taskId: string, state: TaskState, message?: string): Task {
    const task = requireTask(this.store, taskId)
    assertMutable(task, 'update')
    const now = this.now()
    const next: Task = {
      ...task,
      status: { state, ...(message !== undefined ? { message } : {}), updatedAt: now },
      updatedAt: now
    }
    this.store.saveTask(next)
    return next
  }

  /** Complete a task, append its summary artifact and deliver the result to its parent inbox. */
  completeTask(taskId: string, result: CompleteTaskInput): Task {
    const task = requireTask(this.store, taskId)
    assertMutable(task, 'complete')
    const now = this.now()
    const summaryArtifact: Artifact = {
      artifactId: this.idFactory(),
      name: 'result',
      parts: [{ kind: 'text', text: result.summary }]
    }
    const next: Task = {
      ...task,
      artifacts: [...task.artifacts, summaryArtifact, ...(result.artifacts ?? [])],
      status: { state: 'completed', updatedAt: now },
      updatedAt: now
    }
    this.store.saveTask(next)
    deliverToInbox(this.store, next, 'task-result', result.summary, this.idFactory, this.now)
    return next
  }

  /** Mark a task failed and deliver the failure to its parent inbox. */
  failTask(taskId: string, error: string): Task {
    const task = requireTask(this.store, taskId)
    assertMutable(task, 'fail')
    const now = this.now()
    const next: Task = {
      ...task,
      status: { state: 'failed', message: error, updatedAt: now },
      updatedAt: now
    }
    this.store.saveTask(next)
    deliverToInbox(
      this.store,
      next,
      'task-failed',
      `Task failed: ${error}`,
      this.idFactory,
      this.now
    )
    return next
  }

  /** Cancel a task and every non-terminal descendant, notifying each delegator. */
  cancelTask(taskId: string): Task[] {
    const root = requireTask(this.store, taskId)
    const targets = [root, ...descendants(this.store, root.id)]
    const canceled: Task[] = []
    const now = this.now()
    for (const task of targets) {
      if (TERMINAL_STATES.has(task.status.state)) continue
      const next: Task = {
        ...task,
        status: { state: 'canceled', updatedAt: now },
        updatedAt: now
      }
      this.store.saveTask(next)
      deliverToInbox(
        this.store,
        next,
        'task-canceled',
        `Task canceled: ${next.id}`,
        this.idFactory,
        this.now
      )
      canceled.push(next)
    }
    return canceled
  }

  /** Read one task by id, or null when it does not exist. */
  getTask(taskId: string): Task | null {
    return this.store.getTask(taskId)
  }

  /** List tasks, optionally scoped to one context id. */
  listTasks(contextId?: string): Task[] {
    return this.store.listTasks(contextId === undefined ? {} : { contextId })
  }
}
