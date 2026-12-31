import {
  allowedMemoryScopes,
  MEMORY_CANDIDATE_LIMIT,
  type MemoryCandidateListOptions,
  type MemoryContext,
  type MemoryFeedbackInput,
  type MemoryRecord,
  type MemoryScopeRef,
  type MemoryWriteInput
} from '../../shared/memory'
import {
  memoryCandidateListSchema,
  memoryFeedbackSchema,
  memoryReviewSchema
} from '../../shared/memory-schemas'
import type { MemoryReviewStore, MemoryStore } from '../storage/memory-store'
import {
  MemoryError,
  memoryFirstIssue,
  parseMemoryContext,
  requireStatusChangeUser,
  type MemoryService
} from './service'

interface FeedbackStats {
  helpful: number
  unhelpful: number
}

function isVisibleIn(allowed: MemoryScopeRef[], record: MemoryRecord): boolean {
  return allowed.some((ref) => ref.scope === record.scope && ref.scopeId === record.scopeId)
}

function feedbackStats(metadata: Record<string, unknown> | undefined): FeedbackStats {
  const raw = metadata?.feedback
  if (!raw || typeof raw !== 'object') return { helpful: 0, unhelpful: 0 }
  const value = raw as { helpful?: unknown; unhelpful?: unknown }
  return {
    helpful: typeof value.helpful === 'number' ? value.helpful : 0,
    unhelpful: typeof value.unhelpful === 'number' ? value.unhelpful : 0
  }
}

/** Inputs for the reviewable self-learning layer over the memory store. */
export interface MemoryLearningServiceDeps {
  store: Pick<MemoryStore, 'getById'>
  review: MemoryReviewStore
  memory: Pick<MemoryService, 'remember'>
  now?: () => number
}

/**
 * When to use: agents and users propose candidate memories for later review,
 * users list pending candidates, and agents record explicit usefulness signals;
 * candidates stay `proposed` until a user promotes them. No prompt files are
 * modified and global agent writes remain refused by the memory service.
 */
export class MemoryLearningService {
  private readonly store: MemoryLearningServiceDeps['store']
  private readonly review: MemoryReviewStore
  private readonly memory: MemoryLearningServiceDeps['memory']
  private readonly now: () => number

  constructor(deps: MemoryLearningServiceDeps) {
    this.store = deps.store
    this.review = deps.review
    this.memory = deps.memory
    this.now = deps.now ?? Date.now
  }

  /** Propose one candidate record; it is not returned by default recall until promoted. */
  async propose(input: MemoryWriteInput, context: MemoryContext): Promise<MemoryRecord> {
    return this.memory.remember(
      { ...input, status: 'proposed', confidence: input.confidence ?? 0.5 },
      context
    )
  }

  /** List pending, non-expired candidates across scopes; user/system only. */
  async listCandidates(
    context: MemoryContext,
    options: MemoryCandidateListOptions = {}
  ): Promise<MemoryRecord[]> {
    const ctx = parseMemoryContext(context)
    if (ctx.principal.kind === 'agent') {
      throw new MemoryError('Only the user can review memory candidates')
    }
    const parsed = memoryCandidateListSchema.safeParse(options)
    if (!parsed.success) {
      throw new MemoryError(`Invalid memory candidate list: ${memoryFirstIssue(parsed.error)}`)
    }
    return this.review.listByStatus('proposed', {
      limit: parsed.data.limit ?? MEMORY_CANDIDATE_LIMIT.default,
      now: this.now()
    })
  }

  /** Promote one candidate only while it is still proposed; user/system only. */
  async promoteCandidate(id: string, context: MemoryContext): Promise<MemoryRecord> {
    return this.reviewCandidate(id, context, 'active')
  }

  /** Archive one candidate only while it is still proposed; user/system only. */
  async archiveCandidate(id: string, context: MemoryContext): Promise<MemoryRecord> {
    return this.reviewCandidate(id, context, 'archived')
  }

  /** Record one explicit helpful/unhelpful signal on a memory record visible to the caller. */
  async recordFeedback(input: MemoryFeedbackInput, context: MemoryContext): Promise<MemoryRecord> {
    const ctx = parseMemoryContext(context)
    const parsed = memoryFeedbackSchema.safeParse(input)
    if (!parsed.success) {
      throw new MemoryError(`Invalid memory feedback: ${memoryFirstIssue(parsed.error)}`)
    }
    const record = await this.store.getById(parsed.data.id)
    if (!record) throw new MemoryError(`Memory record not found: ${parsed.data.id}`)
    if (!isVisibleIn(allowedMemoryScopes(ctx), record)) {
      throw new MemoryError('Memory record is outside this context')
    }
    const at = this.now()
    const prior = feedbackStats(record.metadata)
    const metadata = {
      ...(record.metadata ?? {}),
      feedback: {
        helpful: prior.helpful + (parsed.data.helpful ? 1 : 0),
        unhelpful: prior.unhelpful + (parsed.data.helpful ? 0 : 1),
        lastAt: at
      }
    }
    const updated = await this.review.updateMetadata(record.id, metadata, at)
    if (!updated) throw new MemoryError(`Memory record not found: ${record.id}`)
    return updated
  }

  private async reviewCandidate(
    id: string,
    context: MemoryContext,
    status: 'active' | 'archived'
  ): Promise<MemoryRecord> {
    requireStatusChangeUser(context)
    const parsed = memoryReviewSchema.safeParse({ id })
    if (!parsed.success) {
      throw new MemoryError(`Invalid memory review: ${memoryFirstIssue(parsed.error)}`)
    }
    const updated = await this.review.transitionProposed(parsed.data.id, status, this.now())
    if (!updated) throw new MemoryError('Memory candidate is no longer awaiting review')
    return updated
  }
}
