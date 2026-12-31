import type { RuntimeEvent } from '../../shared/harness/events'
import type { RuntimeResponse } from '../../shared/harness/runtime'
import {
  answeredResult,
  approvalRequestInput,
  emitApprovalRequested,
  emitQuestionAnswered,
  emitQuestionRequested,
  finishApprovalAnswered
} from './broker-events'
import type { ClaudePermissionDecision } from './claude-sdk'
import { asRecord, questionOptionLabels, str, type Rec } from './records'

/** The part of the SDK `canUseTool` context the broker consumes. */
export interface ClaudePermissionContext {
  signal?: AbortSignal
  title?: string
  displayName?: string
  decisionReason?: string
  blockedPath?: string
  description?: string
  toolUseID?: string
  mcpServer?: { name?: string; source?: string }
}

/** Dependencies for one Claude session's permission and question broker. */
export interface ClaudeRequestBrokerOptions {
  sessionId: string
  now: () => number
  idFactory: () => string
  emit: (event: RuntimeEvent) => void
  /** The turn currently running, used for event correlation. */
  turnId: () => string | undefined
}

/** Outcome of answering a pending Claude approval or question. */
export interface ClaudeBrokerResponseResult {
  accepted: boolean
  turnId?: string
  reason?: string
}

interface PendingApproval {
  approvalId: string
  turnId?: string
  input: Rec
  resolve: (decision: ClaudePermissionDecision) => void
  cleanup: () => void
}

interface PendingQuestionGroup {
  turnId?: string
  input: Rec
  questions: Array<{ id: string; text: string }>
  answered: Set<string>
  answers: Map<string, string>
  resolve: (decision: ClaudePermissionDecision) => void
  cleanup: () => void
}

interface PendingQuestionEntry {
  group: PendingQuestionGroup
  question: { id: string; text: string }
}

function allow(input: Rec): ClaudePermissionDecision {
  return { behavior: 'allow', updatedInput: input }
}

function deny(message: string): ClaudePermissionDecision {
  return { behavior: 'deny', message }
}

function approvalTitle(toolName: string, context: ClaudePermissionContext): string {
  if (context.title?.trim()) return context.title.trim()
  return `Allow ${context.displayName?.trim() || toolName}`
}

function approvalDetail(input: Rec, context: ClaudePermissionContext): string | undefined {
  const parts: string[] = []
  const command = str(input.command)
  if (command) {
    parts.push(command)
  } else {
    try {
      const serialized = JSON.stringify(input)
      if (serialized && serialized !== '{}') parts.push(serialized.slice(0, 800))
    } catch {
      // Unserializable input; the title still names the tool.
    }
  }
  if (context.blockedPath) parts.push(`path: ${context.blockedPath}`)
  if (context.decisionReason) parts.push(context.decisionReason)
  const detail = parts.join(' — ')
  return detail || undefined
}

function bindAbort(
  signal: AbortSignal | undefined,
  cancel: () => void
): () => void {
  if (!signal) return () => undefined
  if (signal.aborted) {
    cancel()
    return () => undefined
  }
  const listener = (): void => cancel()
  signal.addEventListener('abort', listener, { once: true })
  return () => signal.removeEventListener('abort', listener)
}

/**
 * When to use: a Claude session receives `canUseTool` permission requests and
 * `AskUserQuestion` calls and must surface them as normalized approvals or
 * clarifying questions, wait for the room's response, and resolve with the
 * SDK's permission result. SDK-hosted MCP tools (`source: 'sdk'`) are trusted
 * host tools and allowed without a prompt.
 */
export class ClaudeRequestBroker {
  private readonly approvals = new Map<string, PendingApproval>()
  private readonly questions = new Map<string, PendingQuestionEntry>()
  private readonly groups = new Set<PendingQuestionGroup>()

  constructor(private readonly options: ClaudeRequestBrokerOptions) {}

  /** Handle one `canUseTool` callback from the SDK. */
  canUseTool(
    toolName: string,
    input: Rec,
    context: ClaudePermissionContext = {}
  ): Promise<ClaudePermissionDecision> {
    if (context.mcpServer?.source === 'sdk') return Promise.resolve(allow(input))
    if (context.signal?.aborted) return Promise.resolve(deny('The request was cancelled.'))
    if (toolName === 'AskUserQuestion') return this.receiveQuestions(input, context)
    return this.receiveApproval(toolName, input, context)
  }

  /** Answer one pending approval or clarifying question; stale answers are rejected. */
  respond(response: RuntimeResponse): ClaudeBrokerResponseResult {
    if (response.kind === 'approval') return this.answerApproval(response)
    return this.answerQuestion(response.questionId, response.answer)
  }

  /** Resolve every pending request as denied so the process can shut down or interrupt. */
  cancelPending(reason = 'The request was cancelled.'): void {
    const approvals = [...this.approvals.values()]
    this.approvals.clear()
    for (const pending of approvals) {
      pending.cleanup()
      pending.resolve(deny(reason))
    }
    const groups = [...this.groups]
    this.groups.clear()
    this.questions.clear()
    for (const group of groups) {
      group.cleanup()
      group.resolve(deny(reason))
    }
  }

  /** Count pending approvals and question prompts; used by tests and diagnostics. */
  pending(): { approvals: number; questions: number } {
    return { approvals: this.approvals.size, questions: this.questions.size }
  }

  private receiveApproval(
    toolName: string,
    input: Rec,
    context: ClaudePermissionContext
  ): Promise<ClaudePermissionDecision> {
    const base = context.toolUseID?.trim() || this.options.idFactory()
    const approvalId = this.approvals.has(base) ? this.options.idFactory() : base
    const turnId = this.options.turnId()
    const title = approvalTitle(toolName, context)
    const detail = approvalDetail(input, context)
    return new Promise<ClaudePermissionDecision>((resolve) => {
      const pending: PendingApproval = {
        approvalId,
        input,
        resolve,
        cleanup: () => undefined,
        ...(turnId ? { turnId } : {})
      }
      this.approvals.set(approvalId, pending)
      pending.cleanup = bindAbort(context.signal, () => {
        if (!this.approvals.delete(approvalId)) return
        pending.cleanup()
        pending.resolve(deny('The request was cancelled.'))
      })
      emitApprovalRequested(this.options, approvalRequestInput(approvalId, title, detail, turnId))
    })
  }

  private answerApproval(
    response: Extract<RuntimeResponse, { kind: 'approval' }>
  ): ClaudeBrokerResponseResult {
    const pending = this.approvals.get(response.approvalId)
    if (!pending) return { accepted: false, reason: 'No pending approval' }
    this.approvals.delete(response.approvalId)
    pending.cleanup()
    if (response.decision === 'approved') {
      pending.resolve(allow(pending.input))
    } else {
      pending.resolve(
        deny(response.reason?.trim() || 'The user denied this action.')
      )
    }
    return finishApprovalAnswered(this.options, response, pending)
  }

  private receiveQuestions(
    input: Rec,
    context: ClaudePermissionContext
  ): Promise<ClaudePermissionDecision> {
    const rawQuestions = Array.isArray(input.questions) ? input.questions : []
    if (rawQuestions.length === 0) {
      return Promise.resolve(allow({ ...input, answers: {} }))
    }
    const base = context.toolUseID?.trim() || this.options.idFactory()
    const turnId = this.options.turnId()
    return new Promise<ClaudePermissionDecision>((resolve) => {
      const questions = rawQuestions.map((raw, index) => {
        const question = asRecord(raw) ?? {}
        const text =
          str(question.question) ?? str(question.header) ?? `Question ${index + 1}`
        return { id: `${base}:${index}`, text }
      })
      const group: PendingQuestionGroup = {
        input,
        questions,
        answered: new Set(),
        answers: new Map(),
        resolve,
        cleanup: () => undefined,
        ...(turnId ? { turnId } : {})
      }
      this.groups.add(group)
      rawQuestions.forEach((raw, index) => {
        const question = asRecord(raw) ?? {}
        const entry = questions[index]!
        const options = questionOptionLabels(question)
        this.questions.set(entry.id, { group, question: entry })
        emitQuestionRequested(this.options, {
          questionId: entry.id,
          prompt: entry.text,
          ...(options.length > 0 ? { options } : {}),
          ...(turnId ? { turnId } : {})
        })
      })
      group.cleanup = bindAbort(context.signal, () => {
        if (!this.groups.delete(group)) return
        group.cleanup()
        for (const question of group.questions) this.questions.delete(question.id)
        group.resolve(deny('The request was cancelled.'))
      })
    })
  }

  private answerQuestion(questionId: string, answer: string): ClaudeBrokerResponseResult {
    const pending = this.questions.get(questionId)
    if (!pending) return { accepted: false, reason: 'No pending question' }
    this.questions.delete(questionId)
    const { group, question } = pending
    const settled = answer.trim() || 'The user skipped this question'
    group.answered.add(question.id)
    group.answers.set(question.text, settled)
    emitQuestionAnswered(this.options, {
      questionId,
      answer: settled,
      ...(group.turnId ? { turnId: group.turnId } : {})
    })
    if (group.answered.size >= group.questions.length) {
      this.groups.delete(group)
      group.cleanup()
      const answers: Record<string, string> = {}
      for (const [key, value] of group.answers) answers[key] = value
      group.resolve(allow({ ...group.input, questions: group.input.questions, answers }))
    }
    return answeredResult(group.turnId)
  }
}
