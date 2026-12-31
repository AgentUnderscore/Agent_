/** Memory scopes, from most specific to app-wide. */
export type MemoryScope = 'session' | 'room' | 'agent' | 'project' | 'global'

/** Curated memory record kinds: episodic, semantic and procedural knowledge. */
export type MemoryKind =
  'fact' | 'decision' | 'preference' | 'summary' | 'procedure' | 'lesson' | 'artifact' | 'note'

/** Lifecycle states for a memory record. */
export type MemoryStatus = 'active' | 'proposed' | 'archived'

/** Who wrote a memory record or triggered a memory call. */
export type MemoryPrincipalKind = 'user' | 'agent' | 'system'

/** The caller identity resolved from the real invocation, never model text. */
export interface MemoryPrincipal {
  kind: MemoryPrincipalKind
  id: string
}

/** Where a memory record came from. */
export interface MemorySource {
  kind: 'session' | 'room' | 'task' | 'file' | 'web' | 'user'
  id?: string
  path?: string
  url?: string
}

/** Entry point that resolved a memory context. */
export type MemoryOrigin = 'chat' | 'room' | 'schedule' | 'ui' | 'api'

/** Caller context resolved in main from the real invocation. */
export interface MemoryContext {
  principal: MemoryPrincipal
  sessionId?: string
  roomId?: string
  agentId?: string
  projectId?: string
  globalScopeId?: string
  origin?: MemoryOrigin
}

/** One persisted memory record. `seq` is the internal stable key; `id` is public. */
export interface MemoryRecord {
  seq: number
  id: string
  scope: MemoryScope
  scopeId: string
  kind: MemoryKind
  text: string
  author: { kind: MemoryPrincipalKind; id?: string }
  status: MemoryStatus
  confidence?: number
  source?: MemorySource
  contentHash: string
  supersedes?: string
  createdAt: number
  updatedAt: number
  expiresAt?: number
  metadata?: Record<string, unknown>
}

/** Input for an explicit memory write; scope id and author come from context. */
export interface MemoryWriteInput {
  scope: MemoryScope
  kind: MemoryKind
  text: string
  status?: 'active' | 'proposed'
  confidence?: number
  source?: MemorySource
  supersedes?: string
  expiresAt?: number
  metadata?: Record<string, unknown>
}

/** Input for a lexical/vector recall query. */
export interface MemoryRecallInput {
  query: string
  context: MemoryContext
  scopes?: MemoryScope[]
  limit?: number
  includeProposed?: boolean
}

/** One recall hit with its fused relevance rank (higher is better). */
export interface RecallHit {
  record: MemoryRecord
  rank: number
}

/** One scope/id pair allowed by a resolved context. */
export interface MemoryScopeRef {
  scope: MemoryScope
  scopeId: string
}

/** App-wide user namespace used when a context does not name one. */
export const DEFAULT_GLOBAL_SCOPE_ID = 'local-user'

/** Recall limit bounds and default. */
export const MEMORY_RECALL_LIMIT = { min: 1, max: 50, default: 10 } as const

/** Candidate review limit bounds and default. */
export const MEMORY_CANDIDATE_LIMIT = { min: 1, max: 200, default: 100 } as const

/** Options for listing proposed memory candidates. */
export interface MemoryCandidateListOptions {
  limit?: number
}

/** Explicit usefulness feedback for one recalled memory record. */
export interface MemoryFeedbackInput {
  id: string
  helpful: boolean
}

/**
 * When to use: recall or scope checks need the concrete scope/id pairs a
 * resolved invocation may read; global always resolves to the user namespace.
 */
export function allowedMemoryScopes(context: MemoryContext): MemoryScopeRef[] {
  const refs: MemoryScopeRef[] = []
  if (context.roomId) refs.push({ scope: 'room', scopeId: context.roomId })
  if (context.sessionId) refs.push({ scope: 'session', scopeId: context.sessionId })
  if (context.projectId) refs.push({ scope: 'project', scopeId: context.projectId })
  if (context.agentId) refs.push({ scope: 'agent', scopeId: context.agentId })
  refs.push({ scope: 'global', scopeId: context.globalScopeId ?? DEFAULT_GLOBAL_SCOPE_ID })
  return refs
}

/**
 * When to use: a memory write or scoped read must map a scope name to the id
 * from the resolved context; returns null when that scope is unavailable.
 */
export function resolveMemoryScopeId(context: MemoryContext, scope: MemoryScope): string | null {
  if (scope === 'session') return context.sessionId ?? null
  if (scope === 'room') return context.roomId ?? null
  if (scope === 'agent') return context.agentId ?? null
  if (scope === 'project') return context.projectId ?? null
  return context.globalScopeId ?? DEFAULT_GLOBAL_SCOPE_ID
}
