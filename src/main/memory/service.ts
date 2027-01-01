import { createHash, randomUUID } from 'node:crypto'
import {
  allowedMemoryScopes,
  resolveMemoryScopeId,
  type MemoryContext,
  type MemoryRecallInput,
  type MemoryRecord,
  type MemoryScope,
  type MemoryScopeRef,
  type MemoryWriteInput,
  type RecallHit
} from '../../shared/memory'
import {
  memoryContextSchema,
  memoryRecallInputSchema,
  memoryScopeSchema,
  memoryWriteInputSchema
} from '../../shared/memory-schemas'
import { RETENTION_DEFAULTS } from '../storage/retention'
import type { MemoryLexicalBackend, MemoryListOptions, MemoryStore } from '../storage/memory-store'
import type { MemoryEmbeddingRuntime } from './embedding-runtime'
import { fuseRecall } from './hybrid'

const DAY_MS = 24 * 60 * 60 * 1000

/** A memory request failed validation, authorization or lookup. */
export class MemoryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MemoryError'
  }
}

/** Inputs for the memory service; embeddings are optional for lexical-only use. */
export interface MemoryServiceDeps {
  store: MemoryStore
  /** Hybrid recall/queue hooks; absent keeps the service lexical-only. */
  embeddings?: MemoryEmbeddingRuntime
  /** Clock for timestamps, expiry and tombstone pruning; injectable for tests. */
  now?: () => number
  /** Startup backend log sink; defaults to console.info. */
  log?: (message: string) => void
}

/**
 * When to use: memory services need the first zod issue rendered as one
 * consistent validation message across record, recall, candidate and feedback input.
 */
export function memoryFirstIssue(error: {
  issues?: Array<{ message?: string; path?: PropertyKey[] }>
}): string {
  const issue = error.issues?.[0]
  if (!issue) return 'invalid input'
  const path = issue.path?.length ? `${issue.path.join('.')}: ` : ''
  return `${path}${issue.message ?? 'invalid input'}`
}

/**
 * When to use: every memory service entry point must validate its resolved
 * caller context before scope resolution or authorization checks.
 */
export function parseMemoryContext(context: MemoryContext): MemoryContext {
  const parsed = memoryContextSchema.safeParse(context)
  if (!parsed.success) {
    throw new MemoryError(`Invalid memory context: ${memoryFirstIssue(parsed.error)}`)
  }
  return parsed.data
}

/**
 * When to use: promote, archive and candidate review are user/system-only
 * status transitions; validates context and rejects agent callers.
 */
export function requireStatusChangeUser(context: MemoryContext): MemoryContext {
  const ctx = parseMemoryContext(context)
  if (ctx.principal.kind !== 'user' && ctx.principal.kind !== 'system') {
    throw new MemoryError('Only the user can change memory record status')
  }
  return ctx
}

function contentHashOf(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * When to use: chats, rooms, schedules and the UI share one explicit curated
 * memory service: validation, scope resolution, lifecycle, expiry/tombstones
 * and lexical recall (hybrid vector recall is layered on top by the embedding
 * coordinator). No model calls happen inside the store.
 */
export class MemoryService {
  private readonly store: MemoryStore
  private readonly embeddings?: MemoryEmbeddingRuntime
  private readonly now: () => number
  readonly lexicalBackend: MemoryLexicalBackend

  constructor(deps: MemoryServiceDeps) {
    this.store = deps.store
    this.embeddings = deps.embeddings
    this.now = deps.now ?? Date.now
    this.lexicalBackend = deps.store.lexicalBackend
    const log = deps.log ?? ((message: string) => console.info(message))
    log(`[memory] recall backend: ${this.lexicalBackend}`)
  }

  /** Explicit write; scope id and author come from the resolved context only. */
  async remember(input: MemoryWriteInput, context: MemoryContext): Promise<MemoryRecord> {
    const ctx = parseMemoryContext(context)
    const parsed = memoryWriteInputSchema.safeParse(input)
    if (!parsed.success) {
      throw new MemoryError(`Invalid memory record: ${memoryFirstIssue(parsed.error)}`)
    }
    const write = parsed.data
    const scopeId = resolveMemoryScopeId(ctx, write.scope)
    if (!scopeId) {
      throw new MemoryError(`Memory scope is not available in this context: ${write.scope}`)
    }
    if (write.scope === 'global' && ctx.principal.kind !== 'user') {
      throw new MemoryError('Only the local user can write global memory')
    }
    if (write.supersedes) {
      const target = await this.store.getById(write.supersedes)
      if (!target) throw new MemoryError(`Superseded memory record not found: ${write.supersedes}`)
      if (target.scope !== write.scope || target.scopeId !== scopeId) {
        throw new MemoryError('Superseded memory record is in another scope')
      }
    }
    const at = this.now()
    const record: MemoryRecord = {
      seq: 0,
      id: randomUUID(),
      scope: write.scope,
      scopeId,
      kind: write.kind,
      text: write.text,
      author: { kind: ctx.principal.kind, id: ctx.principal.id },
      status: write.status ?? 'active',
      ...(write.confidence !== undefined ? { confidence: write.confidence } : {}),
      ...(write.source !== undefined ? { source: write.source } : {}),
      contentHash: contentHashOf(write.text),
      ...(write.supersedes !== undefined ? { supersedes: write.supersedes } : {}),
      createdAt: at,
      updatedAt: at,
      ...(write.expiresAt !== undefined ? { expiresAt: write.expiresAt } : {}),
      ...(write.metadata !== undefined ? { metadata: write.metadata } : {})
    }
    const fingerprint = await this.embeddings?.queueFingerprint()
    return this.store.insert(record, fingerprint ? { queueFingerprint: fingerprint } : undefined)
  }

  /**
   * Recall from the context's allowed scopes (or a narrower requested subset);
   * active records only by default, expired records never returned.
   */
  async recall(input: MemoryRecallInput): Promise<RecallHit[]> {
    const parsed = memoryRecallInputSchema.safeParse(input)
    if (!parsed.success) {
      throw new MemoryError(`Invalid memory recall: ${memoryFirstIssue(parsed.error)}`)
    }
    const request = parsed.data
    const allowed = allowedMemoryScopes(request.context)
    let refs: MemoryScopeRef[]
    if (request.scopes?.length) {
      refs = []
      for (const scope of new Set(request.scopes)) {
        const match = allowed.find((ref) => ref.scope === scope)
        if (!match) {
          throw new MemoryError(`Memory scope is not available in this context: ${scope}`)
        }
        refs.push(match)
      }
    } else {
      refs = allowed
    }
    const limit = request.limit ?? 10
    const filter = {
      scopes: refs,
      includeProposed: request.includeProposed ?? false,
      now: this.now()
    }
    const lexical = await this.store.searchLexical(request.query, filter, limit)
    if (!this.embeddings) return lexical
    let vectorRecords: MemoryRecord[] | null
    try {
      vectorRecords = await this.embeddings.vectorRecall({
        query: request.query,
        filter,
        limit
      })
    } catch {
      vectorRecords = null
    }
    return vectorRecords === null ? lexical : fuseRecall(lexical, vectorRecords, limit)
  }

  /** List non-expired records in one exact scope, newest first. */
  async list(
    scope: MemoryScope,
    scopeId: string,
    options: MemoryListOptions = {}
  ): Promise<MemoryRecord[]> {
    const parsedScope = memoryScopeSchema.safeParse(scope)
    if (!parsedScope.success) throw new MemoryError(`Invalid memory scope: ${String(scope)}`)
    if (typeof scopeId !== 'string' || !scopeId.trim()) {
      throw new MemoryError('Memory scope id is required')
    }
    return this.store.list(parsedScope.data, scopeId.trim(), {
      ...options,
      ...(options.now === undefined ? { now: this.now() } : {})
    })
  }

  /** Promote a record to active across scopes for the local user/system principal. */
  async promote(id: string, context: MemoryContext): Promise<MemoryRecord> {
    return this.updateStatusByUser(id, context, 'active')
  }

  /** Archive a record out of default recall across scopes for the local user/system principal. */
  async archive(id: string, context: MemoryContext): Promise<MemoryRecord> {
    return this.updateStatusByUser(id, context, 'archived')
  }

  /**
   * Forget one record for a user/system principal: deletes content, lexical
   * and vector links, and writes a content-free tombstone.
   */
  async forget(id: string, context: MemoryContext): Promise<boolean> {
    const ctx = parseMemoryContext(context)
    if (ctx.principal.kind === 'agent') {
      throw new MemoryError('Only the user can forget memory records')
    }
    const deleted = await this.store.deleteById(id, this.now())
    return deleted !== null
  }

  /**
   * Delete expired records and write the same content-free tombstones as
   * forget, then prune local tombstones older than the retention default.
   */
  async pruneExpired(now: number = this.now()): Promise<{ expired: number; tombstones: number }> {
    const expired = await this.store.pruneExpired(now)
    const cutoff = now - RETENTION_DEFAULTS.memoryTombstoneDays * DAY_MS
    const tombstones = await this.store.pruneTombstones(cutoff)
    return { expired, tombstones }
  }

  private async updateStatusByUser(
    id: string,
    context: MemoryContext,
    status: 'active' | 'archived'
  ): Promise<MemoryRecord> {
    requireStatusChangeUser(context)
    const record = await this.store.getById(id)
    if (!record) throw new MemoryError(`Memory record not found: ${id}`)
    const updated = await this.store.updateStatus(id, status, this.now())
    if (!updated) throw new MemoryError(`Memory record not found: ${id}`)
    return updated
  }
}
