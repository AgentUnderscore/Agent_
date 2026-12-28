import {
  A2UI_CATALOG_ID,
  A2UI_COMPONENT_GROUPS,
  A2UI_IDENTIFIER_HINT,
  A2UI_PROTOCOL_VERSION,
  A2UI_SURFACE_SCOPE_HINT,
  type A2uiComponentName,
  type A2uiGroup
} from './a2ui'

/** One catalog component's compact, on-demand reference entry. */
export interface A2uiReferenceEntry {
  name: A2uiComponentName
  group: A2uiGroup
  summary: string
  props: string
  example: string
}

/** Catalog group order for reference listings. */
export const A2UI_REFERENCE_GROUPS = [
  'layout',
  'choice',
  'input',
  'containers',
  'media',
  'data',
  'charts'
] as const satisfies readonly A2uiGroup[]

const GROUP_TITLES: Record<A2uiGroup, string> = {
  layout: 'Layout and content',
  choice: 'Choice',
  input: 'Input',
  containers: 'Containers',
  media: 'Media and selection',
  data: 'Data',
  charts: 'Charts'
}

const CHART_REFERENCE_HINT =
  'Charts: stack several charts in a Column at full width (not side by side in a Row), keep category labels short, and use color "1"-"10".'

function ref(
  name: A2uiComponentName,
  group: A2uiGroup,
  summary: string,
  props: string,
  example: string
): A2uiReferenceEntry {
  return { name, group, summary, props, example }
}

/** Every allowlisted catalog component with its exact props and a minimal example. */
export const A2UI_REFERENCE: readonly A2uiReferenceEntry[] = [
  ref(
    'Column',
    'layout',
    'Vertical stack for sections and cards.',
    'children: ChildList (required); gap?: none|sm|md|lg (default md); align?: start|center|end|stretch (default stretch)',
    `{ "id": "root", "component": "Column", "children": ["title", "chart"], "gap": "md" }`
  ),
  ref(
    'Row',
    'layout',
    'Horizontal flex row; wraps by default.',
    'children: ChildList (required); gap? (default md); align? (default center); justify?: start|center|end|between (default start); wrap?: boolean (default true)',
    `{ "id": "actions", "component": "Row", "children": ["cancel", "send"], "justify": "end" }`
  ),
  ref(
    'Box',
    'layout',
    'Padded, optionally framed vertical container.',
    'children: ChildList (required); padding?: none|sm|md|lg (default none); surface?: plain|muted|outline (default plain); gap?; align?',
    `{ "id": "note", "component": "Box", "surface": "muted", "padding": "md", "children": ["body"] }`
  ),
  ref(
    'Card',
    'layout',
    'Titled surface card with stacked children.',
    'children: ChildList (required); title?; subtitle?; tone?: default|muted|accent|danger',
    `{ "id": "panel", "component": "Card", "title": "Overview", "children": ["chart"] }`
  ),
  ref(
    'Text',
    'layout',
    'Body Markdown or single styled text variants.',
    'text: DynStr (required); variant?: title|subtitle|label|caption|body (default body; body renders Markdown); tone?: default|muted|accent|danger',
    `{ "id": "title", "component": "Text", "text": "Monthly report", "variant": "title" }`
  ),
  ref(
    'Image',
    'layout',
    'Image with optional caption, fit and size.',
    'url: DynStr (required; https, data:image/, agent-file: or workspace-relative path); alt?; caption?; fit?: cover|contain; size?: sm|md|lg|full (default md)',
    `{ "id": "photo", "component": "Image", "url": "https://example.com/a.png", "alt": "Cover", "caption": "Preview" }`
  ),
  ref(
    'Button',
    'layout',
    'Native action button that sends an event to the session.',
    'label: DynStr (required); onClick?: { event: { name, context?, userMessage? } }; variant?: default|secondary|outline|ghost|destructive; size?: sm|default|lg; disabled?: DynBool',
    `{ "id": "send", "component": "Button", "label": "Send answer", "onClick": { "event": { "name": "answer", "context": { "choice": { "@path": "/choice" } } } } }`
  ),
  ref(
    'Divider',
    'layout',
    'Horizontal or vertical separator.',
    'axis?: horizontal|vertical (default horizontal)',
    `{ "id": "sep", "component": "Divider" }`
  ),
  ref(
    'ChoicePicker',
    'choice',
    'Single-select radio cards; best for quick questions.',
    'options: 1-40 { value: 1-80 chars, label, description? } (required); value: DynStr (required, bind @path); label?; description?; disabled?: boolean',
    `{ "id": "choice", "component": "ChoicePicker", "label": "Plan", "options": [{ "value": "free", "label": "Free" }, { "value": "paid", "label": "Paid" }], "value": { "@path": "/plan" } }`
  ),
  ref(
    'RadioGroup',
    'choice',
    'Native radio list, vertical by default.',
    'options: 1-40 { value, label, description? } (required); value: DynStr (required, bind @path); label?; description?; orientation?: vertical|horizontal (default vertical); disabled?: boolean',
    `{ "id": "size", "component": "RadioGroup", "label": "Size", "options": [{ "value": "s", "label": "Small" }, { "value": "l", "label": "Large" }], "value": { "@path": "/size" } }`
  ),
  ref(
    'CheckBox',
    'choice',
    'Single checkbox card writing a boolean.',
    'label: DynStr (required); checked: DynBool (required, bind @path); description?; disabled?: boolean',
    `{ "id": "confirm", "component": "CheckBox", "label": "Include archived items", "checked": { "@path": "/includeArchived" } }`
  ),
  ref(
    'ChipSelect',
    'choice',
    'Multi-select pills writing a string array.',
    'options: 1-40 { value, label, description? } (required); value: DynStrList (required, bind @path, default []); label?; description?; disabled?: boolean',
    `{ "id": "tags", "component": "ChipSelect", "label": "Regions", "options": [{ "value": "eu", "label": "Europe" }, { "value": "us", "label": "US" }], "value": { "@path": "/regions" } }`
  ),
  ref(
    'SegmentedControl',
    'choice',
    'Single-select segmented strip for short option sets.',
    'options: 1-40 { value, label, description? } (required); value: DynStr (required, bind @path); label?; disabled?: boolean',
    `{ "id": "range", "component": "SegmentedControl", "label": "Range", "options": [{ "value": "7d", "label": "7d" }, { "value": "30d", "label": "30d" }], "value": { "@path": "/range" } }`
  ),
  ref(
    'TextField',
    'input',
    'Single-line or multiline text input.',
    'label: DynStr (required); value: DynStr (required, bind @path); placeholder?; description?; multiline?: boolean (default false); disabled?: boolean',
    `{ "id": "note", "component": "TextField", "label": "Note", "multiline": true, "value": { "@path": "/note" } }`
  ),
  ref(
    'Slider',
    'input',
    'Range slider writing a number.',
    'value: DynNum (required, bind @path); max: number (required); label?; min?: number (default 0); step?: number > 0 (default 1); unit?; description?; disabled?: boolean',
    `{ "id": "budget", "component": "Slider", "label": "Budget", "min": 0, "max": 100, "unit": "%", "value": { "@path": "/budget" } }`
  ),
  ref(
    'Select',
    'input',
    'Non-searchable dropdown; options may carry group labels.',
    'options: 1-80 { value, label, group? } (required); value: DynStr (required, bind @path); label?; placeholder?; description?; disabled?: boolean',
    `{ "id": "owner", "component": "Select", "label": "Owner", "options": [{ "value": "ada", "label": "Ada" }, { "value": "lin", "label": "Lin" }], "value": { "@path": "/owner" } }`
  ),
  ref(
    'Combobox',
    'input',
    'Searchable select with the same contract as Select.',
    'Same props as Select, with type-to-filter search.',
    `{ "id": "country", "component": "Combobox", "label": "Country", "options": [{ "value": "uk", "label": "United Kingdom" }, { "value": "us", "label": "United States" }], "value": { "@path": "/country" } }`
  ),
  ref(
    'DatePicker',
    'input',
    'Native date input writing YYYY-MM-DD.',
    'value: DynStr (required, bind @path); label?; min?/max?: YYYY-MM-DD; description?; disabled?: boolean',
    `{ "id": "day", "component": "DatePicker", "label": "Start date", "min": "2026-01-01", "value": { "@path": "/day" } }`
  ),
  ref(
    'TimeField',
    'input',
    'Native time input writing HH:MM.',
    'value: DynStr (required, bind @path); label?; min?/max?: HH:MM or HH:MM:SS; description?; disabled?: boolean',
    `{ "id": "time", "component": "TimeField", "label": "Start time", "value": { "@path": "/time" } }`
  ),
  ref(
    'Tabs',
    'containers',
    'Line tabs with one child panel per tab in index order.',
    'tabs: 1-8 { value: 1-60 chars, label } (required); panels: ChildList (required; one child id per tab); label?; defaultValue?: DynStr matching a tab value',
    `{ "id": "tabs", "component": "Tabs", "label": "Report", "tabs": [{ "value": "chart", "label": "Chart" }, { "value": "table", "label": "Table" }], "panels": ["chartPanel", "tablePanel"] }`
  ),
  ref(
    'Dialog',
    'containers',
    'Button that opens a modal dialog with component children.',
    'triggerLabel: DynStr (required); title: DynStr (required); children: ChildList (required); description?; variant?: default|secondary|outline (default outline)',
    `{ "id": "details", "component": "Dialog", "triggerLabel": "Details", "title": "Method", "children": ["methodText"] }`
  ),
  ref(
    'Carousel',
    'media',
    'Horizontal snap-scroll strip of component children.',
    'children: ChildList (required; each child sits in a snap item); label?',
    `{ "id": "cards", "component": "Carousel", "label": "Compare", "children": ["cardA", "cardB", "cardC"] }`
  ),
  ref(
    'Preview',
    'media',
    'Inert, non-interactive live preview card for UI comparisons.',
    'children: ChildList (required; rendered visually but inert and not clickable); label?; description?',
    `{ "id": "previewA", "component": "Preview", "label": "Direction A", "children": ["sampleStat"] }`
  ),
  ref(
    'VariantChoice',
    'media',
    'One radio-like choice button for UI direction comparisons.',
    'label: DynStr (required); value: 1-80 chars (required); selected: DynStr (required, share one @path across siblings); onChoose: Action (required); selectedLabel?; badge?',
    `{ "id": "useA", "component": "VariantChoice", "label": "Use this version", "value": "a", "selected": { "@path": "/selected" }, "onChoose": { "event": { "name": "choose", "context": { "selected": { "@path": "/selected" } } } } }`
  ),
  ref(
    'ImageGrid',
    'media',
    'Selectable image tiles with lightbox; writes selected id.',
    'images: 1-12 { id: 1-80 chars, src, alt?, caption? } (required); selected: DynStr (required, bind @path); label?; description?; onSelect?: Action',
    `{ "id": "covers", "component": "ImageGrid", "label": "Pick a cover", "images": [{ "id": "a", "src": "https://example.com/a.png", "caption": "Option A" }], "selected": { "@path": "/cover" }, "onSelect": { "event": { "name": "choose", "context": { "cover": { "@path": "/cover" } } } } }`
  ),
  ref(
    'ImageGallery',
    'media',
    'Read-only image gallery with lightbox.',
    'images: 1-12 { id: 1-80 chars, src, alt?, caption? } (required); label?; description?',
    `{ "id": "gallery", "component": "ImageGallery", "images": [{ "id": "a", "src": "https://example.com/a.png", "alt": "Cover" }] }`
  ),
  ref(
    'Stat',
    'data',
    'KPI card with optional delta, trend and hint.',
    'label: DynStr (required); value: DynVal (required); delta?; trend?: up|down|flat; hint?; tone?: default|muted|accent|danger',
    `{ "id": "revenue", "component": "Stat", "label": "Revenue", "value": 42000, "delta": "+12%", "trend": "up", "hint": "vs last month" }`
  ),
  ref(
    'StatGroup',
    'data',
    'Responsive grid of Stat children.',
    'children: ChildList (required); columns?: "2"|"3"|"4" (string enum, default "3")',
    `{ "id": "stats", "component": "StatGroup", "columns": "3", "children": ["revenue", "users", "churn"] }`
  ),
  ref(
    'KeyValueList',
    'data',
    'Label/value definition rows with optional hints.',
    'items: 1-30 { label, value, hint? } (required); title?',
    `{ "id": "facts", "component": "KeyValueList", "title": "Summary", "items": [{ "label": "Owner", "value": "Ada" }, { "label": "Status", "value": "Active" }] }`
  ),
  ref(
    'Progress',
    'data',
    'Progress bar with label, value, unit and tone.',
    'value: DynNum (required); label?; max?: number > 0 (default 100); unit?; showValue?: boolean (default true); tone?: default|accent|danger',
    `{ "id": "used", "component": "Progress", "label": "Storage", "value": 72, "unit": "%" }`
  ),
  ref(
    'DataTable',
    'data',
    'Table with declarative filters, sort and aggregates over bound or literal rows.',
    'columns: 1-10 { key, label, align?: start|center|end } (required); rows: DynVal (required; first 50 objects); caption?; emptyText?; sort?: { column, direction: asc|desc }; filters?: max 8 { column, op: equals|notEquals|contains|startsWith|greaterThan|lessThan|greaterOrEqual|lessOrEqual, value? }; aggregates?: max 6 { column, op: sum|avg|min|max|count, label }',
    `{ "id": "table", "component": "DataTable", "columns": [{ "key": "name", "label": "Name" }, { "key": "value", "label": "Value", "align": "end" }], "rows": [{ "name": "A", "value": 10 }], "sort": { "column": "value", "direction": "desc" }, "aggregates": [{ "column": "value", "op": "sum", "label": "Total" }] }`
  ),
  ref(
    'Timeline',
    'data',
    'Vertical status timeline for steps or history.',
    'items: 1-20 { title, description?, time?, status?: done|active|pending } (required); title?',
    `{ "id": "steps", "component": "Timeline", "title": "Rollout", "items": [{ "title": "Plan", "time": "Mon", "status": "done" }, { "title": "Build", "status": "active" }] }`
  ),
  ref(
    'BarChart',
    'charts',
    'Vertical bars for comparing categories.',
    'data: { label|name, value }[] (required; max 24 finite rows); title?; description?; xLabel?; yLabel?; color?: "1"-"10" (default "2"); height?: 140-360 (default 220)',
    `{ "id": "chart", "component": "BarChart", "title": "Revenue", "data": [{ "label": "Jan", "value": 12 }, { "label": "Feb", "value": 18 }], "yLabel": "k" }`
  ),
  ref(
    'LineChart',
    'charts',
    'Line chart with point markers over ordered categories.',
    'Same data and props as BarChart: { label|name, value }[] max 24, title?, description?, xLabel?, yLabel?, color?, height?',
    `{ "id": "chart", "component": "LineChart", "title": "Trend", "data": [{ "label": "W1", "value": 4 }, { "label": "W2", "value": 7 }] }`
  ),
  ref(
    'AreaChart',
    'charts',
    'Filled area plus line for trends over ordered categories.',
    'Same data and props as BarChart: { label|name, value }[] max 24, title?, description?, xLabel?, yLabel?, color?, height?',
    `{ "id": "chart", "component": "AreaChart", "title": "Usage", "data": [{ "label": "Mon", "value": 3 }, { "label": "Tue", "value": 6 }] }`
  ),
  ref(
    'PieChart',
    'charts',
    'Pie slices with legend; positive values only.',
    'data: { label|name, value }[] (required; positive values only, max 8 slices); title?; description?; color?: "1"-"10"; height?: 140-360 (default 220)',
    `{ "id": "chart", "component": "PieChart", "title": "Share", "data": [{ "label": "A", "value": 60 }, { "label": "B", "value": 40 }] }`
  ),
  ref(
    'DonutChart',
    'charts',
    'Donut chart with legend; positive values only.',
    'Same data and props as PieChart: positive { label|name, value }[] max 8, title?, description?, color?, height?',
    `{ "id": "chart", "component": "DonutChart", "title": "Mix", "data": [{ "label": "A", "value": 70 }, { "label": "B", "value": 30 }] }`
  ),
  ref(
    'ScatterChart',
    'charts',
    'XY scatter plot on linear axes.',
    'data: { x, y, label? }[] (required; numeric, max 60 rows); title?; description?; xLabel?; yLabel?; color?: "1"-"10"; height?: 140-360 (default 220)',
    `{ "id": "chart", "component": "ScatterChart", "title": "Correlation", "data": [{ "x": 1, "y": 2, "label": "A" }, { "x": 2, "y": 4.5, "label": "B" }] }`
  )
]

/** When to use: look up one catalog reference entry by name, case-insensitively. */
export function a2uiReference(name: string): A2uiReferenceEntry | undefined {
  const wanted = name.trim().toLowerCase()
  return A2UI_REFERENCE.find((entry) => entry.name.toLowerCase() === wanted)
}

function entryReferenceText(entry: A2uiReferenceEntry, withRules: boolean): string {
  const base = `${entry.name} (${entry.group}) — ${entry.summary}\nProps: ${entry.props}\nExample: ${entry.example}`
  return withRules
    ? `${base}\nIDs: ${A2UI_IDENTIFIER_HINT}\nCalls: ${A2UI_SURFACE_SCOPE_HINT}`
    : base
}

/** When to use: render one component's exact props and minimal example for an agent. */
export function a2uiReferenceText(name: string): string | undefined {
  const entry = a2uiReference(name)
  return entry ? entryReferenceText(entry, true) : undefined
}

/** When to use: list one catalog group's entries with their props and examples. */
export function a2uiGroupReferenceText(group: A2uiGroup): string {
  const entries = A2UI_REFERENCE.filter((entry) => entry.group === group)
  const list = entries.map((entry) => entryReferenceText(entry, false)).join('\n\n')
  const hint = group === 'charts' ? `\n${CHART_REFERENCE_HINT}` : ''
  return `${GROUP_TITLES[group]}\nIDs: ${A2UI_IDENTIFIER_HINT}${hint}\n\n${list}`
}

/** When to use: render the compact A2UI catalog index for an agent's first lookup. */
export function a2uiReferenceIndex(): string {
  const lines = [
    `A2UI ${A2UI_PROTOCOL_VERSION} catalog · ${A2UI_REFERENCE.length} components · catalogId ${A2UI_CATALOG_ID}`,
    'Call reference({ component: "Name" }) for exact props and an example, or reference({ group: "charts" }) for a whole group.',
    A2UI_IDENTIFIER_HINT,
    A2UI_SURFACE_SCOPE_HINT,
    'Dynamic props accept literals or {"@path": "/pointer"} bindings. Actions use {"event": {"name": "...", "context": {...}}}. Props are strict; unknown props are rejected.',
    ''
  ]
  for (const group of A2UI_REFERENCE_GROUPS) {
    const entries = A2UI_REFERENCE.filter((entry) => entry.group === group)
    lines.push(
      `${GROUP_TITLES[group]}: ${entries.map((entry) => `${entry.name} (${entry.summary})`).join('; ')}`
    )
    if (group === 'charts') lines.push(CHART_REFERENCE_HINT)
  }
  lines.push(
    '',
    `Limits: up to 4 surfaces, 160 components, 24 messages and 80,000 characters per render call.`,
    `Allowed names: ${A2UI_REFERENCE_GROUPS.flatMap((group) => A2UI_COMPONENT_GROUPS[group]).join(', ')}.`
  )
  return lines.join('\n')
}
