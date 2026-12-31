import { z } from 'zod'

const metadataSchema = z.record(z.string(), z.unknown())
const handleSchema = z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,39}$/)

const messagePartSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string().max(20_000) }),
  z.object({
    kind: z.literal('file'),
    uri: z.string().trim().min(1).max(4000),
    name: z.string().trim().max(400).optional(),
    mimeType: z.string().trim().max(200).optional()
  }),
  z.object({ kind: z.literal('data'), data: z.unknown() })
])

/** One participant requested from the renderer when creating a peer room. */
export const roomParticipantInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  handle: handleSchema.optional(),
  adapterId: z.string().trim().min(1).max(80),
  description: z.string().trim().max(400).optional(),
  model: z.string().trim().max(200).optional(),
  metadata: metadataSchema.optional()
})

/**
 * Validate a new peer room and its runtime participants. IPC creation accepts
 * built-in `profileId` presets; custom declarative profiles stay registry-level.
 */
export const createRoomSchema = z.object({
  name: z.string().trim().min(1).max(80),
  profileId: z.string().trim().min(1).max(80),
  projectFolder: z.string().trim().min(1).max(1000).optional(),
  owner: z.string().trim().min(1).max(80).optional(),
  participants: z.array(roomParticipantInputSchema).max(12).default([]),
  metadata: metadataSchema.optional()
})

/** Validate a room id lookup. */
export const roomIdSchema = z.object({ roomId: z.string().trim().min(1).max(120) })

/** Validate one message posted into a peer room, including optional extra parts. */
export const postRoomMessageSchema = z.object({
  roomId: z.string().trim().min(1).max(120),
  text: z.string().trim().min(1).max(20_000),
  to: handleSchema.optional(),
  targets: z
    .array(z.string().trim().regex(/^@?[a-z0-9][a-z0-9-]{0,39}$/))
    .min(1)
    .max(12)
    .optional(),
  parts: z.array(messagePartSchema).max(20).optional()
})

/** Validate a task cancellation request in a peer room. */
export const cancelRoomTaskSchema = z.object({
  roomId: z.string().trim().min(1).max(120),
  taskId: z.string().trim().min(1).max(120)
})

/** Validate an approval or clarifying-question answer for a room participant. */
export const roomResponseSchema = z.object({
  roomId: z.string().trim().min(1).max(120),
  handle: handleSchema,
  response: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('approval'),
      approvalId: z.string().trim().min(1).max(200),
      decision: z.enum(['approved', 'denied']),
      reason: z.string().trim().max(1000).optional()
    }),
    z.object({
      kind: z.literal('question'),
      questionId: z.string().trim().min(1).max(200),
      answer: z.string().max(20_000)
    })
  ])
})
