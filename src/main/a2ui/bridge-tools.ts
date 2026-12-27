import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import {
  A2UI_CATALOG_ID,
  A2UI_COMPONENT_NAMES,
  A2UI_MAX_COMPONENTS,
  A2UI_MAX_INPUT_CHARS,
  A2UI_MAX_MESSAGES,
  A2UI_MAX_SURFACES,
  A2UI_PROTOCOL_VERSION,
  a2uiRenderInputSchema,
  checkA2uiRenderBudget,
  type A2uiRenderInput
} from '../../shared/a2ui'
import { fail, text } from '../tools/bridge-format'

/** JSON schema of `render`: v1.0 messages for one interactive surface. */
const RENDER_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    title: {
      type: 'string',
      minLength: 1,
      maxLength: 120,
      description: 'Short label shown above the surface in the transcript.'
    },
    messages: {
      type: 'array',
      minItems: 1,
      maxItems: A2UI_MAX_MESSAGES,
      description:
        'A2UI v1.0 agent-to-renderer messages: createSurface, then updateComponents and optionally updateDataModel. Every message has version "1.0" and exactly one operation key.',
      items: { type: 'object' }
    }
  },
  required: ['messages']
}

/** What `render` returns: the surface ids now owned by the transcript tool call. */
interface RenderAck {
  ok: true
  catalogId: string
  protocolVersion: string
  surfaceIds: string[]
  messageCount: number
  componentCount: number
}

/** Receives each validated render call for the session that issued it. */
export type A2uiSurfaceSink = (sessionID: string, input: A2uiRenderInput) => Promise<void> | void

/**
 * Validate one render call, hand it to the surface feed for its owning session
 * and acknowledge it. The renderer owns component validation and rendering;
 * this bridge only enforces the shared budgets and component allowlist.
 */
async function renderSurface(
  args: Record<string, unknown>,
  sessionID: string | undefined,
  sink: A2uiSurfaceSink | undefined
): Promise<ClientMcpToolResult> {
  const parsed = a2uiRenderInputSchema.safeParse(args)
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? 'input does not match the render schema'
    throw fail('invalid_input', detail)
  }
  const budget = checkA2uiRenderBudget(parsed.data)
  if (!budget.ok) throw fail('invalid_input', budget.error)
  if (sessionID && sink) {
    try {
      await sink(sessionID, parsed.data)
    } catch (error) {
      // The call is still valid; the inline fallback may render it when the feed fails.
      const message = error instanceof Error ? error.message : String(error)
      console.warn(`[a2ui] could not record surface for ${sessionID}: ${message}`)
    }
  }
  const ack: RenderAck = {
    ok: true,
    catalogId: A2UI_CATALOG_ID,
    protocolVersion: A2UI_PROTOCOL_VERSION,
    surfaceIds: budget.surfaceIds,
    messageCount: parsed.data.messages.length,
    componentCount: budget.componentCount
  }
  return text(ack)
}

/** The one A2UI tool: render a validated v1.0 surface in the transcript. */
export function buildA2uiTools(sink?: A2uiSurfaceSink): ClientMcpTool[] {
  const description = [
    'Render an interactive A2UI v1.0 surface inline in the chat transcript for the user to read and act on.',
    `Send version "${A2UI_PROTOCOL_VERSION}" messages using catalogId "${A2UI_CATALOG_ID}".`,
    'Use createSurface first (with surfaceId, catalogId and optional dataModel), then updateComponents with a flat list of components keyed by id; the root id is "root". Use updateDataModel for extra data. Bind inputs and text with {"@path": "/path"} and send button actions as {"event": {"name": "...", "context": {...}}}.',
    'The surface is delivered to the transcript for this session by the app when this tool is called, so build the payload however you like (loops, helpers, computed data): every validated render call appears live.',
    'The user’s interactions come back to this session as structured A2UI actions containing the action name and resolved context.',
    `Allowed component names: ${A2UI_COMPONENT_NAMES.join(', ')}.`,
    `Limits: at most ${A2UI_MAX_SURFACES} surfaces, ${A2UI_MAX_COMPONENTS} components, ${A2UI_MAX_MESSAGES} messages and ${A2UI_MAX_INPUT_CHARS} characters per call.`,
    'Use this for questions with options, choosing an image, comparing live UI variants, dashboards (stats, tables, charts, timelines) and forms with pickers or chips. Keep each component’s props exactly those its schema allows; unknown components or props are rejected.'
  ].join(' ')
  return [
    {
      name: 'render',
      description,
      inputSchema: RENDER_INPUT,
      handler: (args, ctx) => renderSurface(args, ctx.sessionID, sink)
    }
  ]
}
