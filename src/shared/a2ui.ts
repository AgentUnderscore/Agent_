import { z } from 'zod'

/** Protocol version every generated surface and message must declare. */
export const A2UI_PROTOCOL_VERSION = '1.0'

/** Agent-facing component-id rule matching the renderer's UAX #31 check. */
export const A2UI_IDENTIFIER_HINT =
  'Component ids must be valid Unicode identifiers (UAX #31), e.g. "sCheapest", "chartEarly": use letters, digits or underscores, start with a letter or underscore, and never hyphens, dots or spaces.'

/** Agent-facing rule that every render call is a self-contained surface batch. */
export const A2UI_SURFACE_SCOPE_HINT =
  'Each render call is self-contained: include createSurface for each surfaceId together with its updateComponents and updateDataModel in the same call; a later render call cannot update or delete a surface from an earlier call.'

/** Catalog id the renderer registers and every surface must ask for. */
export const A2UI_CATALOG_ID = 'https://agent-underscore.local/a2ui/catalogs/app/v1/catalog.json'

/** Largest message batch one render call may carry. */
export const A2UI_MAX_MESSAGES = 24

/** Largest number of components one render call may define or update. */
export const A2UI_MAX_COMPONENTS = 160

/** Largest serialized payload one render call may carry. */
export const A2UI_MAX_INPUT_CHARS = 80_000

/** Largest number of surfaces one render call may create. */
export const A2UI_MAX_SURFACES = 4

/** Catalog entries by role, matching the catalog modules and docs. */
export const A2UI_COMPONENT_GROUPS = {
  layout: ['Column', 'Row', 'Box', 'Card', 'Text', 'Image', 'Button', 'Divider'],
  choice: ['ChoicePicker', 'RadioGroup', 'CheckBox', 'ChipSelect', 'SegmentedControl'],
  input: ['TextField', 'Slider', 'Select', 'Combobox', 'DatePicker', 'TimeField'],
  containers: ['Tabs', 'Dialog'],
  media: ['Carousel', 'Preview', 'VariantChoice', 'ImageGrid', 'ImageGallery'],
  data: ['Stat', 'StatGroup', 'KeyValueList', 'Progress', 'DataTable', 'Timeline'],
  charts: ['BarChart', 'LineChart', 'AreaChart', 'PieChart', 'DonutChart', 'ScatterChart']
} as const

/** One catalog group id. */
export type A2uiGroup = keyof typeof A2UI_COMPONENT_GROUPS

/** The allowlisted catalog components an agent may name, flattened in catalog order. */
export const A2UI_COMPONENT_NAMES = [
  ...A2UI_COMPONENT_GROUPS.layout,
  ...A2UI_COMPONENT_GROUPS.choice,
  ...A2UI_COMPONENT_GROUPS.input,
  ...A2UI_COMPONENT_GROUPS.containers,
  ...A2UI_COMPONENT_GROUPS.media,
  ...A2UI_COMPONENT_GROUPS.data,
  ...A2UI_COMPONENT_GROUPS.charts
] as const

/** One allowlisted component name. */
export type A2uiComponentName = (typeof A2UI_COMPONENT_NAMES)[number]

const ALLOWED_COMPONENTS: ReadonlySet<string> = new Set(A2UI_COMPONENT_NAMES)

const A2UI_IDENTIFIER = /^[\p{XID_Start}_][\p{XID_Continue}]*$/u

/**
 * When to use: checking component ids before a payload reaches the renderer;
 * matches the UAX #31 XID rule used by the A2UI v1.0 validator.
 */
export function isA2uiIdentifier(value: string): boolean {
  return value.length > 0 && A2UI_IDENTIFIER.test(value)
}

const OPERATIONS = [
  'createSurface',
  'updateComponents',
  'updateDataModel',
  'deleteSurface',
  'callRendererFunction',
  'agentFunctionResponse'
] as const

/** One v1.0 message envelope; the renderer validates components in depth. */
const a2uiMessageSchema = z.record(z.string(), z.unknown()).superRefine((message, ctx) => {
  if (message.version !== A2UI_PROTOCOL_VERSION) {
    ctx.addIssue({ code: 'custom', message: `Message version must be "${A2UI_PROTOCOL_VERSION}".` })
  }
  const present = OPERATIONS.filter((key) => key in message)
  if (present.length !== 1) {
    ctx.addIssue({
      code: 'custom',
      message: `Message must carry exactly one operation (${OPERATIONS.join(', ')}).`
    })
  }
})

/** The input the agent's `a2ui_render` tool accepts. */
export const a2uiRenderInputSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    messages: z.array(a2uiMessageSchema).min(1).max(A2UI_MAX_MESSAGES)
  })
  .strict()

/** Parsed `a2ui_render` tool input. */
export type A2uiRenderInput = z.infer<typeof a2uiRenderInputSchema>

/** Outcome of checking one render call against the shared safety budgets. */
export type A2uiBudgetResult =
  { ok: true; surfaceIds: string[]; componentCount: number } | { ok: false; error: string }

function recordOf(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/**
 * Check a parsed render call against the payload, component-count, surface-count
 * and component-allowlist limits. Main and renderer both call this before
 * trusting an agent payload.
 */
export function checkA2uiRenderBudget(input: A2uiRenderInput): A2uiBudgetResult {
  let serialized: string
  try {
    serialized = JSON.stringify(input)
  } catch {
    return { ok: false, error: 'Payload is not JSON-serializable.' }
  }
  if (serialized.length > A2UI_MAX_INPUT_CHARS) {
    return { ok: false, error: `Payload exceeds ${A2UI_MAX_INPUT_CHARS} characters.` }
  }
  const surfaceIds: string[] = []
  let componentCount = 0
  for (const message of input.messages) {
    const create = recordOf(message.createSurface)
    if (create) {
      const id = typeof create.surfaceId === 'string' ? create.surfaceId : ''
      if (!id) return { ok: false, error: 'createSurface needs a surfaceId.' }
      if (!surfaceIds.includes(id)) surfaceIds.push(id)
    }
    for (const op of ['updateComponents', 'updateDataModel', 'deleteSurface'] as const) {
      const payload = recordOf(message[op])
      if (!payload) continue
      const id = typeof payload.surfaceId === 'string' ? payload.surfaceId : ''
      if (!id) return { ok: false, error: `${op} needs a surfaceId.` }
      if (!surfaceIds.includes(id)) {
        return {
          ok: false,
          error: `${op} targets surface "${id}" before any createSurface for it in this call. ${A2UI_SURFACE_SCOPE_HINT}`
        }
      }
    }
    const update = recordOf(message.updateComponents)
    if (!update) continue
    const components = Array.isArray(update.components) ? update.components : []
    for (const entry of components) {
      const component = recordOf(entry)
      const rawId = typeof component?.id === 'string' ? component.id : ''
      if (!isA2uiIdentifier(rawId)) {
        return {
          ok: false,
          error: `Component id "${rawId || '(missing)'}" is invalid. ${A2UI_IDENTIFIER_HINT}`
        }
      }
      const name = typeof component?.component === 'string' ? component.component : ''
      if (!ALLOWED_COMPONENTS.has(name)) {
        return { ok: false, error: `Component "${name || 'unknown'}" is not in the app catalog.` }
      }
      componentCount += 1
    }
  }
  if (surfaceIds.length > A2UI_MAX_SURFACES) {
    return { ok: false, error: `A call may create at most ${A2UI_MAX_SURFACES} surfaces.` }
  }
  if (componentCount > A2UI_MAX_COMPONENTS) {
    return { ok: false, error: `A call may define at most ${A2UI_MAX_COMPONENTS} components.` }
  }
  return { ok: true, surfaceIds, componentCount }
}

/** Parse and budget-check `a2ui_render` tool input; null when it is not renderable. */
export function parseA2uiRenderInput(value: unknown): A2uiRenderInput | null {
  const parsed = a2uiRenderInputSchema.safeParse(value)
  if (!parsed.success) return null
  return checkA2uiRenderBudget(parsed.data).ok ? parsed.data : null
}

/** True for the agent tool name OpenCode exposes for the `a2ui` bridge, however it is prefixed. */
export function isA2uiRenderTool(name: string): boolean {
  const compact = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  return compact === 'a2uirender' || compact.endsWith('a2uirender')
}
