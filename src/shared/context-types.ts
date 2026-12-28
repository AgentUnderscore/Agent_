import type { ModelRef } from './model-types'

/** Provider token counts for one request or compaction. */
export interface TokenCounts {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

/** Provider-reported cost and token counts, when a request carries them. */
export interface TokenUsage extends TokenCounts {
  /** The charge in USD, when the provider reports one. */
  cost?: number
}

/** Why a compaction ran. */
export type CompactionReason = 'auto' | 'manual'

/** Lifecycle of one compaction message or live compaction. */
export type CompactionStatus = 'running' | 'completed' | 'failed'

/** One compaction event or persisted compaction message. */
export interface CompactionInfo {
  status: CompactionStatus
  reason: CompactionReason
  summary?: string
  model?: ModelRef
  cost?: number
  tokens?: TokenCounts
  error?: { type: string; message: string }
}

/** Token counts for one cache bucket. */
export interface ContextCacheTokens {
  input: number
  cacheRead: number
  cacheWrite: number
}

/** One prompt segment: a system block or one tool definition. */
export interface ContextPromptPart {
  label: string
  source: string
  chars: number
  tokens: number
}

/** One item inside a context bucket. */
export interface ContextBucketItem {
  id: string
  label: string
  tokens: number
  chars: number
}

/** A group of context content, such as messages, skills or the compaction checkpoint. */
export interface ContextBucket {
  id: string
  tokens: number
  count: number
  items: ContextBucketItem[]
}

/** One measured request step in the session's active epoch. */
export interface ContextStep {
  seq: number
  messageID: string
  prompt: number
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  delta: number
  label: string
}

/** The model's window size and where compaction sits along it. */
export interface ContextWindow {
  measured: number
  limit: number
  compactionTrigger?: number
  reserve?: number
  lastOutput: number
  lastReasoning: number
  model?: ModelRef
}

/** The active epoch's context-window occupancy and content breakdown. */
export interface ContextUsage {
  sessionID: string
  compacted: boolean
  compactionCount: number
  estimatedTotal: number
  window: ContextWindow
  cache: {
    last: ContextCacheTokens
    session: ContextCacheTokens
    misses: number
  }
  prompt: {
    source: 'live' | 'estimated'
    system: ContextPromptPart[]
    tools: ContextPromptPart[]
  }
  buckets: ContextBucket[]
  steps: ContextStep[]
}

/** The in-flight or just-finished compaction the renderer heard over SSE. */
export interface LiveCompaction {
  status: CompactionStatus
  reason: CompactionReason
  /** Admitted message id, when OpenCode reported it at start. */
  id?: string
  /** Streamed summary text; the ended event replaces it with the final summary. */
  text: string
  startedAt: number
  endedAt?: number
  model?: ModelRef
  cost?: number
  tokens?: TokenCounts
  error?: { type: string; message: string }
}

/** How one session's context-usage read stands. */
export interface ContextLoad {
  status: 'loading' | 'ready' | 'unavailable' | 'error'
  /** Last good usage; kept while a refresh is in flight or after a failed refresh. */
  usage?: ContextUsage
  error?: string
}
