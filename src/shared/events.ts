import type { A2uiActionRecord, A2uiSurfaceRecord } from './a2ui-channel'
import type { CompactionReason, TokenCounts } from './context-types'
import type { MessageDelivery } from './prompt-types'
import type { RunFailure } from './run-failure'
import type { ApprovalPart, ModelRef, ServerStatus, ToolStatus } from './types'

/** A partial tool update merged into an existing tool part. */
export interface ToolUpdate {
  id: string
  name?: string
  status?: ToolStatus
  input?: unknown
  output?: string
  error?: string
}

/** The normalized event union the renderer consumes. */
export type AppEvent =
  | { type: 'server.status'; status: ServerStatus }
  | { type: 'sessions.changed' }
  | { type: 'text.delta'; sessionID: string; messageID: string; ordinal: number; delta: string }
  | { type: 'text.ended'; sessionID: string; messageID: string }
  | {
      type: 'reasoning.delta'
      sessionID: string
      messageID: string
      ordinal: number
      delta: string
    }
  | { type: 'reasoning.ended'; sessionID: string; messageID: string }
  | { type: 'tool.update'; sessionID: string; messageID: string; part: ToolUpdate }
  | {
      type: 'run.status'
      sessionID: string
      status: 'running' | 'succeeded' | 'failed' | 'interrupted'
      /** Why the run failed, when OpenCode reported an error. */
      error?: RunFailure
    }
  | { type: 'notice'; message: string }
  | { type: 'approval.requested'; approval: ApprovalPart }
  | { type: 'approval.resolved'; sessionID: string; requestID: string; decision: 'allow' | 'deny' }
  | {
      type: 'inbox.enqueued'
      sessionID: string
      inboxID: string
      delivery: MessageDelivery
      message: { text: string; files?: string[] }
    }
  | {
      type: 'inbox.delivery.changed'
      sessionID: string
      inboxID: string
      delivery: MessageDelivery
    }
  | { type: 'inbox.delivered'; sessionID: string; inboxID: string }
  | { type: 'inbox.cancelled'; sessionID: string; inboxID: string }
  | { type: 'a2ui.surface'; sessionID: string; surface: A2uiSurfaceRecord }
  | { type: 'a2ui.action'; sessionID: string; action: A2uiActionRecord }
  | { type: 'usage.updated'; sessionID: string; cost: number; tokens: TokenCounts }
  | {
      type: 'compaction.started'
      sessionID: string
      reason: CompactionReason
      /** Admitted message id, when OpenCode knew the compaction before starting. */
      id?: string
      at: number
    }
  | { type: 'compaction.delta'; sessionID: string; text: string }
  | {
      type: 'compaction.ended'
      sessionID: string
      reason: CompactionReason
      text: string
      model?: ModelRef
      cost?: number
      tokens?: TokenCounts
      at: number
    }
  | {
      type: 'compaction.failed'
      sessionID: string
      reason: CompactionReason
      error: { type: string; message: string }
      cost?: number
      tokens?: TokenCounts
      at: number
    }
  | { type: 'error'; message: string }
