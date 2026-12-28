import {
  A2UI_CATALOG_ID,
  A2UI_COMPONENT_GROUPS,
  A2UI_IDENTIFIER_HINT,
  A2UI_MAX_COMPONENTS,
  A2UI_MAX_INPUT_CHARS,
  A2UI_MAX_MESSAGES,
  A2UI_MAX_SURFACES,
  A2UI_PROTOCOL_VERSION,
  A2UI_SURFACE_SCOPE_HINT,
  type A2uiGroup
} from '../../shared/a2ui'
import { upsertManagedBlock } from '../workspaces/managed-block'

const BEGIN = '<!-- agent-platform:a2ui:begin -->'
const END = '<!-- agent-platform:a2ui:end -->'

const GROUP_ORDER: readonly A2uiGroup[] = [
  'layout',
  'choice',
  'input',
  'containers',
  'media',
  'data',
  'charts'
]

function catalogLine(): string {
  return GROUP_ORDER.map((group) => `- ${group}: ${A2UI_COMPONENT_GROUPS[group].join(', ')}`).join(
    '\n'
  )
}

/**
 * When to use: generated workspace instructions - a compact visual-first A2UI
 * guide that points to the on-demand reference for exact props.
 */
export function a2uiGuidance(): string {
  return `## Visual replies (A2UI)

When a reply has to show something — a chart, graph, plot, dashboard, metrics, table, comparison, timeline, progress, form, picker, image choice, carousel, UI variant, tabs or dialog — always check whether A2UI can present it better before writing plain text. If the \`a2ui\` tools are available, use a live A2UI surface; do not answer such a request with ASCII art, ASCII graphs, Markdown tables or dense prose.

- Ask Jev first when choosing how to present something: \`await tools.a2ui.choose({ content: "what the reply needs to show" })\` (direct tool \`a2ui_choose\`, when available). It returns JSON with \`useA2ui\`, \`component\`, \`group\` and \`confidence\`. If \`useA2ui\` is true, use that component. If it is false, below \`threshold\`, disabled or unavailable, use your own judgment — still use A2UI for a clear chart, table, dashboard or interactive need; fall back to prose only when no catalog component fits.
- Never guess component props. Call \`await tools.a2ui.reference({ component: "BarChart" })\` (direct tool \`a2ui_reference\`) for exact props and a minimal example. No argument returns the compact index; \`group\` lists one group. Look up only the component you need.
- Render with \`await tools.a2ui.render({ title, messages })\` (direct tool \`a2ui_render\`). Messages use protocol "${A2UI_PROTOCOL_VERSION}" and catalogId "${A2UI_CATALOG_ID}": one \`createSurface\` first, then \`updateComponents\` (flat components keyed by \`id\`; root id is \`root\`), and optional \`updateDataModel\`. ${A2UI_IDENTIFIER_HINT} ${A2UI_SURFACE_SCOPE_HINT} Build payloads with loops/helpers at runtime when useful.
- Bind inputs and dynamic values with \`{"@path": "/path"}\`. Bind a control's \`value\`, \`checked\` or \`selected\` prop to a path or its writes are dropped. Actions use \`{"event": {"name": "answer", "context": {...}}}\`; clicking sends \`[A2UI action] {...}\` back to this session.
- Charts: BarChart, LineChart and AreaChart take \`data: [{ "label", "value" }]\`; ScatterChart takes \`[{ "x", "y", "label"? }]\`; PieChart and DonutChart take positive \`{ "label", "value" }\` rows (max 8, automatic 10-colour palette). DataTable takes \`columns\` + \`rows\` and supports declarative \`filters\`, \`sort\` and \`aggregates\`. Use \`Card\` + layout components to compose a dashboard. Give charts room: put several charts in a \`Column\` at full width rather than side by side in a \`Row\`, keep category labels short, and use \`height\` 240–320 with \`color\` "1"–"10" for longer series.

Catalog by group:
${catalogLine()}

Limits: at most ${A2UI_MAX_SURFACES} surfaces, ${A2UI_MAX_COMPONENTS} components, ${A2UI_MAX_MESSAGES} messages and ${A2UI_MAX_INPUT_CHARS} characters per call. Component schemas are strict; unknown props are rejected.`
}

/** When to use: generated instructions and existing AGENTS.md files - the marked A2UI guidance block. */
export function a2uiGuidanceBlock(): string {
  return `${BEGIN}\n${a2uiGuidance()}\n${END}`
}

/**
 * When to use: an existing workspace AGENTS.md - replace the marked A2UI
 * guidance block in place, or append it, without touching the user's own text.
 */
export async function upsertA2uiGuidance(file: string): Promise<void> {
  await upsertManagedBlock(file, BEGIN, END, a2uiGuidanceBlock())
}
