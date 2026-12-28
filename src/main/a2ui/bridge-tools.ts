import type { ClientMcpTool, ClientMcpToolResult } from '@opencode/client/mcp'
import {
  A2UI_CATALOG_ID,
  A2UI_COMPONENT_NAMES,
  A2UI_IDENTIFIER_HINT,
  A2UI_MAX_COMPONENTS,
  A2UI_MAX_INPUT_CHARS,
  A2UI_MAX_MESSAGES,
  A2UI_MAX_SURFACES,
  A2UI_PROTOCOL_VERSION,
  A2UI_SURFACE_SCOPE_HINT,
  a2uiRenderInputSchema,
  checkA2uiRenderBudget,
  type A2uiRenderInput
} from '../../shared/a2ui'
import {
  A2UI_REFERENCE_GROUPS,
  a2uiGroupReferenceText,
  a2uiReference,
  a2uiReferenceIndex,
  a2uiReferenceText
} from '../../shared/a2ui-reference'
import { readOptionalEnum, readOptionalString, readString } from '../tools/bridge-args'
import { fail, text } from '../tools/bridge-format'
import type { A2uiChooser } from './choose'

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
        'A2UI v1.0 agent-to-renderer messages for one self-contained call: createSurface, then updateComponents and optionally updateDataModel for the same surfaceId. Every message has version "1.0" and exactly one operation key.',
      items: { type: 'object' }
    }
  },
  required: ['messages']
}

/** JSON schema of `reference`: optional component or group lookup. */
const REFERENCE_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    component: {
      type: 'string',
      minLength: 1,
      maxLength: 60,
      description: 'Component name from the catalog index, e.g. BarChart or DataTable.'
    },
    group: {
      type: 'string',
      enum: [...A2UI_REFERENCE_GROUPS],
      description: 'Optional catalog group to list when component is omitted.'
    }
  }
}

/** JSON schema of `choose`: a short description of what the reply needs to show. */
const CHOOSE_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    content: {
      type: 'string',
      minLength: 1,
      maxLength: 4_000,
      description:
        'Short description of what the reply needs to show: the message, data shape, columns, options or comparisons. Not the whole conversation.'
    },
    title: {
      type: 'string',
      minLength: 1,
      maxLength: 120,
      description: 'Optional short title for the visual.'
    }
  },
  required: ['content']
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

/** Look up one component, one group or the compact catalog index on demand. */
function referenceCatalog(args: Record<string, unknown>): ClientMcpToolResult {
  const component = readOptionalString(args, 'component', 60)
  const group = readOptionalEnum(args, 'group', A2UI_REFERENCE_GROUPS)
  if (component) {
    const entry = a2uiReference(component)
    if (!entry) {
      throw fail(
        'invalid_input',
        `Unknown A2UI component "${component}". Available: ${A2UI_COMPONENT_NAMES.join(', ')}.`
      )
    }
    return text(a2uiReferenceText(entry.name) ?? '')
  }
  return text(group ? a2uiGroupReferenceText(group) : a2uiReferenceIndex())
}

/** Ask the configured Jev chooser whether and how to render a reply. */
async function chooseSurface(
  args: Record<string, unknown>,
  chooser: A2uiChooser | undefined
): Promise<ClientMcpToolResult> {
  if (!chooser) throw fail('failed', 'A2UI widget chooser is unavailable.')
  const content = readString(args, 'content', 4_000)
  const title = readOptionalString(args, 'title', 120)
  return text(await chooser.choose({ content, ...(title ? { title } : {}) }))
}

function renderDescription(): string {
  return [
    'Render an interactive A2UI surface inline in the chat transcript for the user to read and act on.',
    'When a reply needs to show something — a chart, graph, plot, dashboard, metrics, table, comparison, timeline, progress, form, picker, image choice, carousel or UI variant — prefer this over ASCII art, Markdown tables or dense prose.',
    `Send version "${A2UI_PROTOCOL_VERSION}" messages using catalogId "${A2UI_CATALOG_ID}". Use createSurface first (surfaceId, catalogId, optional dataModel), then updateComponents with a flat list keyed by id (root id is "root"), and optional updateDataModel. Bind values with {"@path": "/path"}; send actions with {"event": {"name": "...", "context": {...}}}. Build payloads at runtime with loops or helpers when useful; every validated call appears live and interactions return as [A2UI action] objects.`,
    A2UI_IDENTIFIER_HINT,
    A2UI_SURFACE_SCOPE_HINT,
    'Call reference first when you are unsure which component or prop fits; never guess strict props.',
    `Catalog highlights: charts (BarChart, LineChart, AreaChart, PieChart, DonutChart, ScatterChart), DataTable, StatGroup, form/picker inputs, ImageGrid, VariantChoice, Tabs, Dialog. Limits: ${A2UI_MAX_SURFACES} surfaces, ${A2UI_MAX_COMPONENTS} components, ${A2UI_MAX_MESSAGES} messages and ${A2UI_MAX_INPUT_CHARS} characters per call.`
  ].join(' ')
}

/** Build the A2UI bridge tools: render, on-demand reference and optional chooser. */
export function buildA2uiTools(sink?: A2uiSurfaceSink, chooser?: A2uiChooser): ClientMcpTool[] {
  const tools: ClientMcpTool[] = [
    {
      name: 'render',
      description: renderDescription(),
      inputSchema: RENDER_INPUT,
      handler: (args, ctx) => renderSurface(args, ctx.sessionID, sink)
    },
    {
      name: 'reference',
      description:
        'Look up the A2UI catalog before rendering. No input returns the compact component index; component returns exact props and a minimal example; group lists one group. Use this instead of guessing props; schemas are strict.',
      inputSchema: REFERENCE_INPUT,
      handler: (args) => referenceCatalog(args)
    }
  ]
  if (chooser) {
    tools.push({
      name: 'choose',
      description:
        'Ask Jev whether a reply should use an A2UI surface and which component fits. Pass a short description of what needs showing. Returns JSON with useA2ui, component, group, confidence, threshold and reason; it does not render anything. Use render after a true result. If disabled, unavailable or below threshold, use your own judgment.',
      inputSchema: CHOOSE_INPUT,
      handler: (args) => chooseSurface(args, chooser)
    })
  }
  return tools
}
