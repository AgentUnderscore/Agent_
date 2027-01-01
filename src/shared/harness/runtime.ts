import type { RuntimeEvent } from './events'
import type { MessagePart, WorkspaceRef } from './domain'

/** How a caller wants input delivered to a busy runtime session. */
export type RuntimeInputMode = 'steer' | 'queue'

/** The operation a runtime receipt acknowledges. */
export type RuntimeCommandMode = 'steer' | 'queue' | 'interrupt' | 'cancel' | 'respond'

/** Whether a runtime accepted, queued or rejected one command. */
export type ReceiptStatus = 'accepted' | 'queued' | 'rejected'

/** The orchestrator-visible acknowledgement of one runtime command. */
export interface Receipt {
  commandId: string
  status: ReceiptStatus
  mode: RuntimeCommandMode
  attemptId: string
  reason?: string
}

/** One input turn sent to a runtime session. */
export interface RuntimeInput {
  text: string
  parts?: MessagePart[]
  metadata?: Record<string, unknown>
}

/** JSON-serializable capabilities advertised by a harness adapter. */
export interface RuntimeCapabilities {
  steer: boolean
  queue: boolean
  approvals: boolean
  questions: boolean
  resume: boolean
  /** True when a resumed session can still answer a pending approval or question. */
  resumePending?: boolean
  modelSelection: boolean
  reasoningEffort: boolean
  fastMode: boolean
  modes: string[]
  configOptions: Record<string, unknown>
  compact: boolean
  fork: boolean
  diff: boolean
  streaming: 'token' | 'coarse'
  sandbox: 'host' | 'sandboxed'
}

/** Result of checking whether a harness binary or endpoint is usable. */
export interface RuntimeProbeResult {
  available: boolean
  version?: string
  reason?: string
}

/** One model offered by a runtime adapter's catalog. */
export interface RuntimeModel {
  id: string
  name: string
  description?: string
  isDefault?: boolean
  reasoningEfforts?: string[]
  defaultReasoningEffort?: string
  serviceTiers?: Array<{ id: string; name: string }>
  /** True when the model supports a boolean fast-mode setting. */
  supportsFastMode?: boolean
}

/** What an adapter needs to open or reattach a runtime session. */
export interface OpenSessionRequest {
  sessionId?: string
  workspace?: WorkspaceRef
  model?: string
  reasoningEffort?: string
  fastMode?: boolean
  mode?: string
  metadata?: Record<string, unknown>
}

/** An answer to a pending approval or clarifying question. */
export type RuntimeResponse =
  | {
      kind: 'approval'
      approvalId: string
      decision: 'approved' | 'denied'
      reason?: string
    }
  | { kind: 'question'; questionId: string; answer: string }

/** One live runtime session: commands go in and normalized events come out. */
export interface RuntimeSession {
  readonly id: string
  readonly nativeRef?: string
  send(input: RuntimeInput, mode: RuntimeInputMode): Promise<Receipt>
  interrupt(): Promise<Receipt>
  cancel(): Promise<Receipt>
  respond(response: RuntimeResponse): Promise<Receipt>
  events(): AsyncIterable<RuntimeEvent>
  close(): Promise<void>
  resume?(ref: string): Promise<RuntimeSession>
  /** Open a new session continuing this session's native history. */
  fork?(): Promise<RuntimeSession>
}

/** One harness implementation the orchestrator can probe and open sessions on. */
export interface RuntimeAdapter {
  readonly id: string
  /** Human-readable adapter name for catalogs; absent falls back to a built-in label. */
  readonly name?: string
  probe(): Promise<RuntimeProbeResult>
  capabilities(): Promise<RuntimeCapabilities>
  openSession(request: OpenSessionRequest): Promise<RuntimeSession>
  /** Optional model catalog; adapters without one hide model pickers. */
  listModels?(): Promise<RuntimeModel[]>
}
