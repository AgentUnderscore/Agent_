import type {
  PermissionOption,
  RequestPermissionRequest,
  RequestPermissionResponse
} from '@agentclientprotocol/sdk'
import type { RuntimeEvent } from '../../shared/harness/events'
import type { RuntimeResponse } from '../../shared/harness/runtime'
import {
  approvalRequestInput,
  emitApprovalRequested,
  finishApprovalAnswered
} from './broker-events'
import { toolContentText } from './acp-tool-content'
import { asRecord, asString, type Rec } from './records'

/** Dependencies for one ACP session's permission request broker. */
export interface AcpRequestBrokerOptions {
  sessionId: string
  now: () => number
  idFactory: () => string
  emit: (event: RuntimeEvent) => void
  /** The runtime turn currently running, used for event correlation. */
  turnId: () => string | undefined
}

/** Outcome of answering a pending ACP permission request. */
export interface AcpBrokerResponseResult {
  accepted: boolean
  turnId?: string
  reason?: string
}

interface PendingApproval {
  approvalId: string
  turnId?: string
  options: PermissionOption[]
  resolve: (response: RequestPermissionResponse) => void
}

function cancelled(): RequestPermissionResponse {
  return { outcome: { outcome: 'cancelled' } }
}

function detailOf(toolCall: Rec): string | undefined {
  const parts: string[] = []
  const rawInput = asRecord(toolCall.rawInput)
  const command = asString(rawInput?.command)
  if (command) parts.push(command)
  else if (toolCall.rawInput !== undefined) {
    try {
      const serialized = JSON.stringify(toolCall.rawInput)
      if (serialized && serialized !== '{}') parts.push(serialized.slice(0, 800))
    } catch {
      // The title still names the tool call.
    }
  }
  const content = toolContentText(toolCall.content)
  if (content) parts.push(content)
  if (Array.isArray(toolCall.locations)) {
    const paths = toolCall.locations
      .map((raw) => asString(asRecord(raw)?.path))
      .filter((path): path is string => Boolean(path))
    if (paths.length > 0) parts.push(`path: ${paths.join(', ')}`)
  }
  const kind = asString(toolCall.kind)
  if (kind) parts.push(kind)
  const detail = parts.join(' — ')
  return detail ? detail.slice(0, 1000) : undefined
}

function pickOption(options: PermissionOption[], kinds: string[]): PermissionOption | undefined {
  for (const kind of kinds) {
    const match = options.find((option) => option.kind === kind)
    if (match) return match
  }
  return undefined
}

/**
 * When to use: an ACP agent sends `session/request_permission` while running a
 * tool call. Surfaces the request as the same approval event the room UI
 * handles, waits for the user's decision and maps it back to the agent's
 * allow/reject option (or cancelled when no suitable option exists).
 */
export class AcpRequestBroker {
  private readonly approvals = new Map<string, PendingApproval>()

  constructor(private readonly options: AcpRequestBrokerOptions) {}

  /** Handle one ACP permission request until the user answers or it cancels. */
  handlePermission(request: RequestPermissionRequest): Promise<RequestPermissionResponse> {
    const toolCall = asRecord(request.toolCall) ?? {}
    const rawId = asString(toolCall.toolCallId)
    const base = rawId || this.options.idFactory()
    const approvalId = this.approvals.has(base) ? this.options.idFactory() : base
    const toolName = asString(toolCall.title) ?? asString(toolCall.name)
    const title = toolName ?? 'Allow tool action'
    const detail = detailOf(toolCall)
    const turnId = this.options.turnId()
    const options = Array.isArray(request.options) ? request.options : []
    return new Promise<RequestPermissionResponse>((resolve) => {
      const pending: PendingApproval = {
        approvalId,
        options,
        resolve,
        ...(turnId ? { turnId } : {})
      }
      this.approvals.set(approvalId, pending)
      emitApprovalRequested(this.options, approvalRequestInput(approvalId, title, detail, turnId))
    })
  }

  /** Answer one pending permission request; stale answers are rejected. */
  respond(response: RuntimeResponse): AcpBrokerResponseResult {
    if (response.kind !== 'approval') {
      return { accepted: false, reason: 'ACP does not support clarifying questions' }
    }
    const pending = this.approvals.get(response.approvalId)
    if (!pending) return { accepted: false, reason: 'No pending approval' }
    this.approvals.delete(response.approvalId)
    if (response.decision === 'approved') {
      const option = pickOption(pending.options, ['allow_once', 'allow_always'])
      pending.resolve(
        option ? { outcome: { outcome: 'selected', optionId: option.optionId } } : cancelled()
      )
    } else {
      const option = pickOption(pending.options, ['reject_once', 'reject_always'])
      pending.resolve(
        option ? { outcome: { outcome: 'selected', optionId: option.optionId } } : cancelled()
      )
    }
    return finishApprovalAnswered(this.options, response, pending)
  }

  /** Resolve every pending permission request as cancelled so the turn can stop. */
  cancelPending(reason = 'The request was cancelled.'): void {
    const pending = [...this.approvals.values()]
    this.approvals.clear()
    for (const entry of pending) {
      entry.resolve(cancelled())
      finishApprovalAnswered(
        this.options,
        { approvalId: entry.approvalId, decision: 'denied', reason },
        entry
      )
    }
  }

  /** Count pending permission approvals; used by diagnostics and tests. */
  pending(): number {
    return this.approvals.size
  }
}
