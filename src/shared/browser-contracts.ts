import { z } from 'zod'

/** Longest browser session key retained in maps and IPC payloads. */
const MAX_SESSION_CHARS = 200
/** Longest address or search input the browser will accept. */
const MAX_URL_CHARS = 2048

/** Validate a session id carried by every session-scoped browser IPC call. */
export const browserSessionKeySchema = z.string().trim().min(1).max(MAX_SESSION_CHARS)

/** Validate a state read for one session. */
export const browserStateSchema = z
  .object({
    sessionID: browserSessionKeySchema
  })
  .strict()

/** Validate an address-bar submission before it reaches the browser service. */
export const browserNavigateSchema = z
  .object({
    sessionID: browserSessionKeySchema,
    url: z.string().trim().min(1).max(MAX_URL_CHARS)
  })
  .strict()

/** Validate one toolbar history command. */
export const browserCommandSchema = z
  .object({
    sessionID: browserSessionKeySchema,
    action: z.enum(['back', 'forward', 'reload', 'stop'])
  })
  .strict()

/** Validate a viewport rect, or null when the native view must hide. */
export const browserBoundsSchema = z
  .object({
    sessionID: browserSessionKeySchema,
    bounds: z
      .object({
        x: z.number().finite(),
        y: z.number().finite(),
        width: z.number().finite().min(0).max(10_000),
        height: z.number().finite().min(0).max(10_000)
      })
      .strict()
      .nullable()
  })
  .strict()

/** Validate an explicit control handoff between the agent and the person. */
export const browserSetControlSchema = z
  .object({
    sessionID: browserSessionKeySchema,
    control: z.enum(['agent', 'user'])
  })
  .strict()

/** Validate the panel's Done or Cancel answer to the active human request. */
export const browserReplyHumanSchema = z
  .object({
    id: z.string().min(1).max(100),
    decision: z.enum(['resolved', 'cancelled']),
    notes: z.string().trim().max(500).optional()
  })
  .strict()

/** Validate a panel reply together with the session whose desk receives it. */
export const browserSessionReplyHumanSchema = browserReplyHumanSchema
  .extend({
    sessionID: browserSessionKeySchema
  })
  .strict()
