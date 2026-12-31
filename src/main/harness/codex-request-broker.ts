import type { RuntimeEvent } from '../../shared/harness/events'
import type { RuntimeResponse } from '../../shared/harness/runtime'
import { JsonRpcRequestError } from './codex-app-server'
import { parseDelegateRequest, type DelegateSessionPort } from './delegate-tools'

type Rec = Record<string, unknown>

/** Dependencies for the server-request broker of one Codex thread. */
export interface CodexRequestBrokerOptions {
  sessionId: string
  threadId: () => string
  now: () => number
  idFactory: () => string
  emit: (event: RuntimeEvent) => void
  delegate?: DelegateSessionPort
}

/** Outcome of answering a pending Codex approval or question. */
export interface BrokerResponseResult {
  accepted: boolean
  turnId?: string
  reason?: string
}

interface PendingApproval {
  approvalId: string
  method: string
  turnId?: string
  params: Rec
  resolve: (result: unknown) => void
}

interface PendingQuestion {
  group: PendingQuestionGroup
  rawId: string
  questionId: string
}

interface PendingQuestionGroup {
  turnId?: string
  total: number
  answers: Map<string, string[]>
  resolve: (result: unknown) => void
}

function asRecord(value: unknown): Rec | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function approvalDetail(params: Rec): string {
  const parts = [
    str(params.command),
    str(params.cwd) ? `cwd: ${str(params.cwd)}` : undefined,
    str(params.reason),
    str(params.grantRoot) ? `root: ${str(params.grantRoot)}` : undefined,
    params.permissions ? JSON.stringify(params.permissions) : undefined
  ].filter((part): part is string => Boolean(part))
  return parts.join(' — ')
}

function approvalResult(method: string, params: Rec, decision: 'approved' | 'denied'): unknown {
  if (method === 'item/permissions/requestApproval') {
    return {
      permissions: decision === 'approved' ? (asRecord(params.permissions) ?? {}) : {},
      scope: 'turn'
    }
  }
  return { decision: decision === 'approved' ? 'accept' : 'decline' }
}

function cancelResult(method: string, params: Rec): unknown {
  if (method === 'item/permissions/requestApproval') {
    return { permissions: {}, scope: 'turn' }
  }
  if (
    method === 'item/commandExecution/requestApproval' ||
    method === 'item/fileChange/requestApproval'
  ) {
    return { decision: 'cancel' }
  }
  return approvalResult(method, params, 'denied')
}

/**
 * When to use: a Codex thread receives server-initiated approvals, clarifying
 * questions or dynamic tool calls. Emits normalized requests, waits for the
 * orchestrator's response and routes `delegate` calls back into the room.
 */
export class CodexRequestBroker {
  private readonly approvals = new Map<string, PendingApproval>()
  private readonly questions = new Map<string, PendingQuestion>()

  constructor(private readonly options: CodexRequestBrokerOptions) {}

  /** Handle one server request and return its JSON-RPC result. */
  handle(method: string, params: unknown): Promise<unknown> | unknown {
    const record = asRecord(params) ?? {}
    switch (method) {
      case 'item/commandExecution/requestApproval':
      case 'item/fileChange/requestApproval':
      case 'item/permissions/requestApproval':
        return this.receiveApproval(method, record)
      case 'item/tool/requestUserInput':
        return this.receiveQuestions(record)
      case 'item/tool/call':
        return this.callDynamicTool(record)
      default:
        throw new JsonRpcRequestError(-32601, `Unsupported server request: ${method}`)
    }
  }

  /** Answer one pending approval or question; stale answers are rejected. */
  respond(response: RuntimeResponse): BrokerResponseResult {
    if (response.kind === 'approval') return this.answerApproval(response)
    return this.answerQuestion(response.questionId, response.answer)
  }

  /** Resolve every pending server request so the process can shut down cleanly. */
  cancelPending(): void {
    const approvals = [...this.approvals.values()]
    this.approvals.clear()
    for (const pending of approvals) {
      pending.resolve(cancelResult(pending.method, pending.params))
    }
    const groups = new Set([...this.questions.values()].map((entry) => entry.group))
    this.questions.clear()
    for (const group of groups) group.resolve({ answers: {} })
  }

  private receiveApproval(method: string, params: Rec): Promise<unknown> {
    const itemId = str(params.itemId) ?? this.options.idFactory()
    const approvalId =
      method === 'item/fileChange/requestApproval'
        ? `file:${itemId}`
        : method === 'item/permissions/requestApproval'
          ? `permissions:${itemId}`
          : (str(params.approvalId) ?? `command:${itemId}`)
    const turnId = str(params.turnId)
    const title =
      method === 'item/commandExecution/requestApproval'
        ? 'Run command'
        : method === 'item/fileChange/requestApproval'
          ? 'Apply file changes'
          : 'Grant additional permissions'
    const detail = approvalDetail(params)
    return new Promise((resolve) => {
      this.approvals.set(approvalId, {
        approvalId,
        method,
        params,
        resolve,
        ...(turnId ? { turnId } : {})
      })
      this.options.emit({
        sessionId: this.options.sessionId,
        at: this.options.now(),
        ...(turnId ? { turnId } : {}),
        type: 'approval.requested',
        approvalId,
        title,
        ...(detail ? { detail } : {})
      })
    })
  }

  private answerApproval(
    response: Extract<RuntimeResponse, { kind: 'approval' }>
  ): BrokerResponseResult {
    const pending = this.approvals.get(response.approvalId)
    if (!pending) return { accepted: false, reason: 'No pending approval' }
    this.approvals.delete(response.approvalId)
    pending.resolve(approvalResult(pending.method, pending.params, response.decision))
    this.options.emit({
      sessionId: this.options.sessionId,
      at: this.options.now(),
      ...(pending.turnId ? { turnId: pending.turnId } : {}),
      type: 'approval.answered',
      approvalId: response.approvalId,
      decision: response.decision,
      ...(response.reason ? { reason: response.reason } : {})
    })
    return { accepted: true, ...(pending.turnId ? { turnId: pending.turnId } : {}) }
  }

  private receiveQuestions(params: Rec): Promise<unknown> {
    const itemId = str(params.itemId) ?? this.options.idFactory()
    const turnId = str(params.turnId)
    const questions = Array.isArray(params.questions) ? params.questions : []
    if (questions.length === 0) return Promise.resolve({ answers: {} })
    return new Promise((resolve) => {
      const group: PendingQuestionGroup = {
        total: questions.length,
        answers: new Map(),
        resolve,
        ...(turnId ? { turnId } : {})
      }
      questions.forEach((raw, index) => {
        const question = asRecord(raw) ?? {}
        const rawId = str(question.id) ?? `q-${index}`
        const exposed = this.questions.has(rawId) ? `${itemId}:${rawId}` : rawId
        const options = Array.isArray(question.options)
          ? question.options
              .map((option) => str((asRecord(option) ?? {}).label))
              .filter((value): value is string => Boolean(value))
          : []
        this.questions.set(exposed, { group, rawId, questionId: exposed })
        this.options.emit({
          sessionId: this.options.sessionId,
          at: this.options.now(),
          ...(turnId ? { turnId } : {}),
          type: 'question.requested',
          questionId: exposed,
          prompt: str(question.question) ?? str(question.header) ?? 'Codex needs input',
          ...(options.length > 0 ? { options } : {})
        })
      })
    })
  }

  private answerQuestion(questionId: string, answer: string): BrokerResponseResult {
    const pending = this.questions.get(questionId)
    if (!pending) return { accepted: false, reason: 'No pending question' }
    this.questions.delete(questionId)
    const { group, rawId } = pending
    group.answers.set(rawId, [answer])
    this.options.emit({
      sessionId: this.options.sessionId,
      at: this.options.now(),
      ...(group.turnId ? { turnId: group.turnId } : {}),
      type: 'question.answered',
      questionId,
      answer
    })
    if (group.answers.size >= group.total) {
      const answers: Record<string, { answers: string[] }> = {}
      for (const [id, values] of group.answers) answers[id] = { answers: values }
      group.resolve({ answers })
    }
    return { accepted: true, ...(group.turnId ? { turnId: group.turnId } : {}) }
  }

  private async callDynamicTool(params: Rec): Promise<unknown> {
    const tool = str(params.tool) ?? ''
    const toolArguments = asRecord(params.arguments) ?? {}
    const failure = (message: string): unknown => ({
      contentItems: [{ type: 'inputText', text: message }],
      success: false
    })
    if (tool !== 'delegate') return failure(`Unsupported tool: ${tool || 'unknown'}`)
    if (!this.options.delegate) return failure('The delegate tool is not available in this session')
    const threadId = str(params.threadId) ?? this.options.threadId()
    try {
      const request = parseDelegateRequest(toolArguments)
      const result = await this.options.delegate.delegateFromSession(threadId, request)
      return {
        contentItems: [{ type: 'inputText', text: JSON.stringify(result) }],
        success: true
      }
    } catch (error) {
      return failure(messageOf(error))
    }
  }
}
