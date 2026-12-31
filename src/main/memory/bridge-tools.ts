import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import {
  MEMORY_RECALL_LIMIT,
  type MemoryContext,
  type MemoryKind,
  type MemoryRecord,
  type MemoryScope,
  type MemorySource,
  type MemoryWriteInput,
  type RecallHit
} from '../../shared/memory'
import {
  type BridgeArgs,
  readOptionalBoolean,
  readOptionalEnum,
  readOptionalInteger,
  readOptionalNumber,
  readOptionalString,
  readString
} from '../tools/bridge-args'
import { fail, messageOf, text } from '../tools/bridge-format'
import type { MemoryLearningService } from './learning'
import type { MemoryService } from './service'
import { MemoryError } from './service'

/** Port the memory host tools call after context is resolved in main. */
export interface MemoryToolDeps {
  memory: Pick<MemoryService, 'remember' | 'recall'>
  learning: Pick<MemoryLearningService, 'propose' | 'recordFeedback'>
  context: { resolveSession(sessionID: string): Promise<MemoryContext> }
}

const TEXT_MAX = 50_000
const QUERY_MAX = 2_000
const EXPIRES_AT_MAX = 8_640_000_000_000_000
const HIT_TEXT_MAX = 8_000
const RECALL_RESPONSE_MAX = 32_000
const KINDS: readonly MemoryKind[] = [
  'fact',
  'decision',
  'preference',
  'summary',
  'procedure',
  'lesson',
  'artifact',
  'note'
]
const SCOPES: readonly MemoryScope[] = ['session', 'room', 'agent', 'project', 'global']

const KIND_PROPERTY = {
  type: 'string',
  enum: KINDS,
  description: 'Record kind; defaults to note.'
} as const

const SCOPE_PROPERTY = {
  type: 'string',
  enum: SCOPES,
  description:
    'Storage scope; defaults to room inside a room or the current session elsewhere. Global is user-only.'
} as const

const EXPIRES_AT_PROPERTY = {
  type: 'integer',
  minimum: 0,
  maximum: EXPIRES_AT_MAX,
  description: 'Optional expiry timestamp in epoch milliseconds.'
} as const

const REMEMBER_INPUT = {
  type: 'object',
  properties: {
    text: {
      type: 'string',
      minLength: 1,
      maxLength: TEXT_MAX,
      description: 'The durable fact, decision, preference, procedure or note to keep.'
    },
    kind: KIND_PROPERTY,
    scope: SCOPE_PROPERTY,
    expiresAt: EXPIRES_AT_PROPERTY
  },
  required: ['text']
}

const PROPOSE_INPUT = {
  type: 'object',
  properties: {
    text: {
      type: 'string',
      minLength: 1,
      maxLength: TEXT_MAX,
      description: 'The candidate fact, decision, preference, procedure or lesson to review.'
    },
    kind: KIND_PROPERTY,
    scope: SCOPE_PROPERTY,
    confidence: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      description: 'How confident you are in this candidate; defaults to 0.5.'
    },
    supersedes: {
      type: 'string',
      minLength: 1,
      maxLength: 256,
      description:
        'Optional id of a record in the same scope this candidate would replace if promoted.'
    },
    expiresAt: EXPIRES_AT_PROPERTY
  },
  required: ['text']
}

const RECALL_INPUT = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      minLength: 1,
      maxLength: QUERY_MAX,
      description: 'What to search for in curated memory.'
    },
    scopes: {
      type: 'array',
      items: { type: 'string', enum: SCOPES },
      description: 'Optional narrower subset of the scopes available to this session.'
    },
    limit: {
      type: 'integer',
      minimum: MEMORY_RECALL_LIMIT.min,
      maximum: MEMORY_RECALL_LIMIT.max,
      description: 'Maximum hits to return; defaults to 10.'
    }
  },
  required: ['query']
}

const FEEDBACK_INPUT = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      minLength: 1,
      maxLength: 256,
      description: 'Id of the recalled memory record.'
    },
    helpful: {
      type: 'boolean',
      description: 'True when the recalled record was useful for the task.'
    }
  },
  required: ['id', 'helpful']
}

function mapError(error: unknown): Error {
  return error instanceof MemoryError
    ? fail('invalid_input', messageOf(error))
    : fail('failed', messageOf(error))
}

async function sessionContext(
  deps: MemoryToolDeps,
  ctx: { sessionID?: string }
): Promise<MemoryContext> {
  if (!ctx.sessionID) {
    throw fail('invalid_input', 'Memory tools must be called from a session.')
  }
  try {
    return await deps.context.resolveSession(ctx.sessionID)
  } catch (error) {
    throw mapError(error)
  }
}

interface BoundedHit {
  record: MemoryRecord
  rank: number
  truncated?: true
}

function hitWithText(record: MemoryRecord, rank: number, maxChars: number): BoundedHit {
  const truncated = record.text.length > maxChars
  const text = truncated ? `${record.text.slice(0, maxChars)}…[truncated]` : record.text
  return {
    record: truncated ? { ...record, text } : record,
    rank,
    ...(truncated ? { truncated: true as const } : {})
  }
}

function boundedHits(hits: RecallHit[]): BoundedHit[] {
  const out: BoundedHit[] = []
  for (const hit of hits) {
    const maxChars = Math.min(hit.record.text.length, HIT_TEXT_MAX)
    let candidate = hitWithText(hit.record, hit.rank, maxChars)
    if (JSON.stringify({ hits: [...out, candidate] }).length > RECALL_RESPONSE_MAX) {
      let low = 0
      let high = maxChars - 1
      let best: BoundedHit | null = null
      while (low <= high) {
        const mid = Math.floor((low + high) / 2)
        const next = hitWithText(hit.record, hit.rank, mid)
        if (JSON.stringify({ hits: [...out, next] }).length <= RECALL_RESPONSE_MAX) {
          best = next
          low = mid + 1
        } else {
          high = mid - 1
        }
      }
      if (!best) break
      candidate = best
    }
    out.push(candidate)
  }
  return out
}

function readScopes(args: BridgeArgs): MemoryScope[] | undefined {
  const value = args.scopes
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.length === 0 || value.length > SCOPES.length) {
    throw fail('invalid_input', '"scopes" must be a non-empty array of memory scopes.')
  }
  for (const item of value) {
    if (typeof item !== 'string' || !SCOPES.includes(item as MemoryScope)) {
      throw fail('invalid_input', `"scopes" entries must be one of ${SCOPES.join(', ')}.`)
    }
  }
  return value as MemoryScope[]
}

function writeScope(context: MemoryContext, requested: MemoryScope | undefined): MemoryScope {
  const scope: MemoryScope = requested ?? (context.roomId ? 'room' : 'session')
  if (scope === 'global') {
    throw fail('invalid_input', 'Global memory can only be written by the user.')
  }
  if (scope === 'room' && !context.roomId) {
    throw fail('invalid_input', 'Room memory is only available inside a room.')
  }
  if (scope === 'project' && !context.projectId) {
    throw fail('invalid_input', 'Project memory is not available in this context.')
  }
  return scope
}

function sourceFor(context: MemoryContext): MemorySource {
  return context.origin === 'room' && context.roomId
    ? { kind: 'room', id: context.roomId }
    : { kind: 'session', id: context.sessionId }
}

interface WriteArgs {
  context: MemoryContext
  text: string
  kind: MemoryKind
  scope: MemoryScope
  expiresAt: number | undefined
}

async function writeArgs(
  deps: MemoryToolDeps,
  args: BridgeArgs,
  ctx: { sessionID?: string }
): Promise<WriteArgs> {
  const context = await sessionContext(deps, ctx)
  return {
    context,
    text: readString(args, 'text', TEXT_MAX),
    kind: readOptionalEnum(args, 'kind', KINDS) ?? 'note',
    scope: writeScope(context, readOptionalEnum(args, 'scope', SCOPES)),
    expiresAt: readOptionalInteger(args, 'expiresAt', 0, EXPIRES_AT_MAX)
  }
}

function baseWrite(write: WriteArgs): MemoryWriteInput {
  return {
    scope: write.scope,
    kind: write.kind,
    text: write.text,
    ...(write.expiresAt !== undefined ? { expiresAt: write.expiresAt } : {}),
    source: sourceFor(write.context)
  }
}

async function rememberCall(
  deps: MemoryToolDeps,
  args: BridgeArgs,
  ctx: { sessionID?: string }
): Promise<ClientMcpToolResult> {
  const write = await writeArgs(deps, args, ctx)
  try {
    return text(await deps.memory.remember(baseWrite(write), write.context))
  } catch (error) {
    throw mapError(error)
  }
}

async function proposeCall(
  deps: MemoryToolDeps,
  args: BridgeArgs,
  ctx: { sessionID?: string }
): Promise<ClientMcpToolResult> {
  const write = await writeArgs(deps, args, ctx)
  const confidence = readOptionalNumber(args, 'confidence', 0, 1)
  const supersedes = readOptionalString(args, 'supersedes', 256)
  const input: MemoryWriteInput = {
    ...baseWrite(write),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(supersedes ? { supersedes } : {})
  }
  try {
    return text(await deps.learning.propose(input, write.context))
  } catch (error) {
    throw mapError(error)
  }
}

async function feedbackCall(
  deps: MemoryToolDeps,
  args: BridgeArgs,
  ctx: { sessionID?: string }
): Promise<ClientMcpToolResult> {
  const context = await sessionContext(deps, ctx)
  const id = readString(args, 'id', 256)
  const helpful = readOptionalBoolean(args, 'helpful')
  if (helpful === undefined) {
    throw fail('invalid_input', '"helpful" must be a boolean.')
  }
  try {
    return text(await deps.learning.recordFeedback({ id, helpful }, context))
  } catch (error) {
    throw mapError(error)
  }
}

async function recallCall(
  deps: MemoryToolDeps,
  args: BridgeArgs,
  ctx: { sessionID?: string }
): Promise<ClientMcpToolResult> {
  const context = await sessionContext(deps, ctx)
  const query = readString(args, 'query', QUERY_MAX)
  const scopes = readScopes(args)
  const limit = readOptionalInteger(args, 'limit', MEMORY_RECALL_LIMIT.min, MEMORY_RECALL_LIMIT.max)
  try {
    const hits = await deps.memory.recall({
      query,
      context,
      ...(scopes ? { scopes } : {}),
      ...(limit !== undefined ? { limit } : {})
    })
    return text({ hits: boundedHits(hits) })
  } catch (error) {
    throw mapError(error)
  }
}

/**
 * When to use: OpenCode chat sessions and harness room host tools need the
 * explicit memory tools plus reviewable candidates and usefulness feedback.
 * `memory_forget` is deliberately absent: it stays user-only in main IPC and
 * the service.
 */
export function buildMemoryTools(deps: MemoryToolDeps): ClientMcpTool[] {
  return [
    {
      name: 'memory_remember',
      description:
        'Save one explicit curated memory record for later recall. Scope ids come from this session; global memory is user-only.',
      inputSchema: REMEMBER_INPUT,
      handler: (args, ctx) => rememberCall(deps, args, ctx)
    },
    {
      name: 'memory_propose',
      description:
        'Propose one curated memory candidate for the user to review. Candidates are not returned by default recall until promoted; global memory is user-only.',
      inputSchema: PROPOSE_INPUT,
      handler: (args, ctx) => proposeCall(deps, args, ctx)
    },
    {
      name: 'memory_recall',
      description:
        'Search curated memory available to this session (room or session, project, agent and global scopes) using lexical and semantic ranking.',
      inputSchema: RECALL_INPUT,
      handler: (args, ctx) => recallCall(deps, args, ctx)
    },
    {
      name: 'memory_feedback',
      description:
        'Record whether a recalled memory record was helpful or not, so future review can weigh usage signals.',
      inputSchema: FEEDBACK_INPUT,
      handler: (args, ctx) => feedbackCall(deps, args, ctx)
    }
  ]
}
