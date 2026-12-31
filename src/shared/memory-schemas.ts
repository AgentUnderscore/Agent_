import { z } from 'zod'

/** Maximum stored text length for one memory record. */
const MEMORY_TEXT_MAX = 50_000

const scopeEnum = z.enum(['session', 'room', 'agent', 'project', 'global'])
const kindEnum = z.enum([
  'fact',
  'decision',
  'preference',
  'summary',
  'procedure',
  'lesson',
  'artifact',
  'note'
])
const statusEnum = z.enum(['active', 'proposed', 'archived'])
const principalKindEnum = z.enum(['user', 'agent', 'system'])

/** Validation for one memory scope name. */
export const memoryScopeSchema = scopeEnum

/** Validation for one memory kind. */
export const memoryKindSchema = kindEnum

/** Validation for one memory status. */
export const memoryStatusSchema = statusEnum

/** Validation for a caller identity. */
export const memoryPrincipalSchema = z.object({
  kind: principalKindEnum,
  id: z.string().trim().min(1).max(256)
})

/** Validation for a resolved memory context. */
export const memoryContextSchema = z.object({
  principal: memoryPrincipalSchema,
  sessionId: z.string().trim().min(1).optional(),
  roomId: z.string().trim().min(1).optional(),
  agentId: z.string().trim().min(1).optional(),
  projectId: z.string().trim().min(1).optional(),
  globalScopeId: z.string().trim().min(1).optional(),
  origin: z.enum(['chat', 'room', 'schedule', 'ui', 'api']).optional()
})

/** Validation for a memory source citation. */
export const memorySourceSchema = z.object({
  kind: z.enum(['session', 'room', 'task', 'file', 'web', 'user']),
  id: z.string().trim().min(1).optional(),
  path: z.string().trim().min(1).optional(),
  url: z.string().trim().min(1).optional()
})

/** Validation for an explicit memory write request. */
export const memoryWriteInputSchema = z.object({
  scope: scopeEnum,
  kind: kindEnum,
  text: z.string().trim().min(1).max(MEMORY_TEXT_MAX),
  status: z.enum(['active', 'proposed']).optional(),
  confidence: z.number().min(0).max(1).optional(),
  source: memorySourceSchema.optional(),
  supersedes: z.string().trim().min(1).optional(),
  expiresAt: z.number().int().nonnegative().optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
})

/** Validation for a recall request envelope (context checked separately). */
export const memoryRecallInputSchema = z.object({
  query: z.string().trim().min(1).max(2_000),
  context: memoryContextSchema,
  scopes: z.array(scopeEnum).min(1).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  includeProposed: z.boolean().optional()
})

const memoryIdSchema = z.string().trim().min(1).max(256)

/** Validation for IPC memory forget input. */
export const memoryForgetSchema = z.object({
  id: memoryIdSchema
})

/** Validation for user review actions on one memory record. */
export const memoryReviewSchema = z.object({
  id: memoryIdSchema
})

/** Validation for listing memory candidates awaiting user review. */
export const memoryCandidateListSchema = z.object({
  limit: z.number().int().min(1).max(200).optional()
})

/** Validation for explicit usefulness feedback on one memory record. */
export const memoryFeedbackSchema = z.object({
  id: memoryIdSchema,
  helpful: z.boolean()
})
