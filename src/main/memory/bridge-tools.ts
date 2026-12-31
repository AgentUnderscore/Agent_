import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import {
  MEMORY_RECALL_LIMIT,
  type MemoryContext,
  type MemoryKind,
  type MemoryRecord,
  type MemoryScope,
  type RecallHit
} from '../../shared/memory'
import {
  type BridgeArgs,
  readOptionalEnum,
  readOptionalInteger,
  readString
} from '../tools/bridge-args'
import { fail, messageOf, text } from '../tools/bridge-format'
import type { MemoryService } from './service'
import { MemoryError } from './service'

/** Port the memory host tools call after context is resolved in main. */
export interface MemoryToolDeps {
  memory: Pick<MemoryService, 'remember' | 'recall'>
  context: { resolveSession(sessionID: string): Promise<MemoryContext> }
}

const TEXT_MAX = 50_000
const QUERY_MAX = 2_000
const EXPIRES_AT_MAX = 8_640_000_000_000_000
const HIT_TEXT_MAX = 8_000
const RECALL_RESPONSE_MAX = 32_000
const HIT_OVERHEAD = 200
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

const REMEMBER_INPUT = {
  type: 'object',
  properties: {
    text: {
      type: 'string',
      minLength: 1,
      maxLength: TEXT_MAX,
      description: 'The durable fact, decision, preference, procedure or note to keep.'
    },
    kind: {
      type: 'string',
      enum: KINDS,
      description: 'Record kind; defaults to note.'
    },
    scope: {
      type: 'string',
      enum: SCOPES,
      description:
        'Storage scope; defaults to room inside a room or the current session elsewhere. Global is user-only.'
    },
    expiresAt: {
      type: 'integer',
      minimum: 0,
      maximum: EXPIRES_AT_MAX,
      description: 'Optional expiry timestamp in epoch milliseconds.'
    }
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

function boundedHits(hits: RecallHit[]): BoundedHit[] {
  const out: BoundedHit[] = []
  let used = 0
  for (const hit of hits) {
    const remaining = RECALL_RESPONSE_MAX - used - HIT_OVERHEAD
    if (remaining <= 0) break
    const cap = Math.min(HIT_TEXT_MAX, remaining)
    const truncated = hit.record.text.length > cap
    const text = truncated ? `${hit.record.text.slice(0, cap)}…[truncated]` : hit.record.text
    const record = truncated ? { ...hit.record, text } : hit.record
    out.push({ record, rank: hit.rank, ...(truncated ? { truncated: true as const } : {}) })
    used += text.length + HIT_OVERHEAD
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

async function rememberCall(
  deps: MemoryToolDeps,
  args: BridgeArgs,
  ctx: { sessionID?: string }
): Promise<ClientMcpToolResult> {
  const context = await sessionContext(deps, ctx)
  const value = readString(args, 'text', TEXT_MAX)
  const kind = readOptionalEnum(args, 'kind', KINDS) ?? 'note'
  const requested = readOptionalEnum(args, 'scope', SCOPES)
  const expiresAt = readOptionalInteger(args, 'expiresAt', 0, EXPIRES_AT_MAX)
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
  const source =
    context.origin === 'room' && context.roomId
      ? { kind: 'room' as const, id: context.roomId }
      : { kind: 'session' as const, id: context.sessionId }
  try {
    return text(
      await deps.memory.remember(
        {
          scope,
          kind,
          text: value,
          ...(expiresAt !== undefined ? { expiresAt } : {}),
          source
        },
        context
      )
    )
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
  const limit = readOptionalInteger(
    args,
    'limit',
    MEMORY_RECALL_LIMIT.min,
    MEMORY_RECALL_LIMIT.max
  )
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
 * When to use: OpenCode chat sessions and harness room host tools need the two
 * explicit memory tools. `memory_forget` is deliberately absent: it stays
 * user-only in main IPC and the service.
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
      name: 'memory_recall',
      description:
        'Search curated memory available to this session (room or session, project, agent and global scopes) using lexical and semantic ranking.',
      inputSchema: RECALL_INPUT,
      handler: (args, ctx) => recallCall(deps, args, ctx)
    }
  ]
}
