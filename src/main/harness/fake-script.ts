/** One scripted non-control event a fake turn can emit. */
export type FakeEventDraft =
  | { type: 'text.delta'; delta: string }
  | { type: 'reasoning.delta'; delta: string }
  | { type: 'tool.call'; callId: string; name: string; input?: unknown }
  | { type: 'tool.update'; callId: string; name?: string; detail?: string }
  | { type: 'tool.result'; callId: string; name?: string; output?: unknown; isError?: boolean }
  | {
      type: 'plan.updated'
      steps: Array<{ id: string; title: string; status: 'pending' | 'active' | 'done' }>
    }
  | {
      type: 'usage'
      inputTokens?: number
      outputTokens?: number
      cachedTokens?: number
      cost?: number
    }
  | { type: 'compaction'; summary?: string }
  | { type: 'diagnostics'; level: 'info' | 'warn' | 'error'; message: string; code?: string }
  | { type: 'error'; message: string; code?: string; fatal?: boolean }

/** One scripted step in a fake turn. */
export type FakeTurnStep =
  | { kind: 'event'; event: FakeEventDraft }
  | { kind: 'approval'; approvalId: string; title: string; detail?: string }
  | { kind: 'question'; questionId: string; prompt: string; options?: string[] }

/** A scripted fake turn; an empty script falls back to the default turn. */
export interface FakeTurnScript {
  steps: FakeTurnStep[]
}
