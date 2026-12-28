# A2UI surfaces (feature-flagged)

A2UI v1.0 lets an agent answer with declarative layout data instead of plain
text. The app validates that payload against its own catalog and draws it with
trusted React components, so users get live questions, image choices, UI
direction comparisons, dashboards, forms and charts inside the transcript.

## Feature flag

The `a2ui` module is registered in `src/renderer/src/plugins/builtin.ts` with
`defaultEnabled: false`. Turn it on in **Settings -> Modules -> A2UI surfaces**.
While it is off, an A2UI render call shows as the ordinary tool trace, so
existing sessions behave unchanged.

| Layer             | File                                                                                            | Role                                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Shared contract   | `src/shared/a2ui.ts`, `src/shared/a2ui-channel.ts`, `src/shared/a2ui-transform.ts`              | Protocol/catalog ids, budgets, allowlist, tool-input parser, feed/action schemas and table transforms          |
| Agent reference   | `src/shared/a2ui-reference.ts`, `src/shared/a2ui-settings.ts`                                   | Exact props, examples and group index for all 38 components; chooser threshold constants and schemas           |
| Code-mode parser  | `src/shared/a2ui-execute.ts`                                                                    | Fallback recovery of render calls from `execute` code when no feed record arrived                              |
| Agent tools       | `src/main/a2ui/bridge-tools.ts`, `src/main/a2ui/bridge.ts`, `src/main/a2ui/choose.ts`           | Register `render`, on-demand `reference` and Jev-backed `choose`; validate calls and hand surfaces to the feed |
| Agent guidance    | `src/main/a2ui/guidance.ts`                                                                     | Compact visual-first A2UI block kept current in every bot/chat/project workspace AGENTS.md                     |
| Feed + actions    | `src/main/a2ui/service.ts`, `src/main/ipc/handlers/a2ui.ts`                                     | Persists surfaces and structured actions in `userData/a2ui.json`, queues action prompts per session            |
| Catalog           | `src/renderer/src/components/chat/a2ui/catalog*.ts(x)`                                          | Zod schemas and React implementations over shadcn/Base UI primitives and app tokens                            |
| Renderer          | `src/renderer/src/components/chat/a2ui/a2ui-renderer.tsx`                                       | Owns one `MessageProcessor` per mounted batch, renders surfaces, tracks pending/sent/retry actions             |
| Feed + actions UI | `src/renderer/src/components/chat/a2ui/a2ui-action-card.tsx`, `a2ui-match.ts`, `transcript.tsx` | Renders feed surfaces, structured action cards and inline fallback with de-duplication                         |
| Store             | `src/renderer/src/stores/a2ui-feed.ts`, `app-store.ts`                                          | Live `a2ui.surface` / `a2ui.action` events, reload merge and retry action                                      |
| Action transport  | `src/renderer/src/components/chat/a2ui/a2ui-action-transport.ts`, `a2ui-action-queue.ts`        | Structured IPC submitter with per-session prompt-queue fallback                                                |
| Demo              | `src/renderer/src/components/chat/a2ui/demo.json`                                               | One 58-component surface covering the catalog and every action flow                                            |

## Agent tools and surface feed

The client-MCP bridge is named `a2ui` and exposes three tools: `render`,
on-demand `reference` and the optional Jev-backed `choose`. OpenCode exposes
them as `a2ui_render`, `a2ui_reference` and `a2ui_choose` (detected however the
prefix is spelled). In this app's code-mode runtime the agent reaches them
through the `execute` tool as `tools.a2ui.render(...)`, `tools.a2ui.reference(...)`
and `tools.a2ui.choose(...)`. Always-on context stays small: workspaces get a
short visual-first guide, while exact props and examples are fetched only for
the components an agent asks about.

- **`reference`** takes an optional `component` (case-insensitive name) or
  `group` (`layout`, `choice`, `input`, `containers`, `media`, `data`, `charts`).
  With no input it returns the compact 38-component index; with a component it
  returns exact props and a minimal example. `A2UI_REFERENCE` in
  `src/shared/a2ui-reference.ts` is tested to cover every allowlisted name once.
- **`choose`** is wired in composition from `DecisionService` and
  `SettingsService` and asks Jev two typed questions over the catalog criteria:
  whether the reply should use an A2UI surface, and which component fits. It
  returns JSON with `useA2ui`, `component`, `group`, `confidence`, `threshold`,
  `reason` and optional model latency/error. It accepts only when the visual
  predicate is true and the widget confidence meets the configured threshold;
  disabled settings, low confidence, unknown choices and decision failures all
  return `useA2ui: false` with `fallback: "agent"` so the chat model still
  decides. The chooser never renders or writes surface payloads.
- **Settings:** **Settings -> A2UI** configures the A2UI surfaces module toggle,
  the chooser toggle (`a2uiChooser`, default on) and its minimum confidence
  (`a2uiChooserThreshold`: `0.4`, `0.55` default, `0.7` or `0.85`). The chooser
  reads settings per call so changes apply immediately; the generic Jev cascade
  (`jev-1.13-free` then `jev-1.16`) and no separate API key are unchanged.

The client-MCP tool context carries the issuing
`sessionID`, so the bridge records every validated call against its owning
session as soon as the call succeeds:

1. `render` validates the input with the shared schema and budgets, then calls
   `A2uiService.recordSurface(sessionID, input)`.
2. The service appends a surface record (`id`, `title`, `messages`, `surfaceIds`,
   `componentCount`, `createdAt`), prunes per-session history, writes
   `userData/a2ui.json` atomically and broadcasts `{ type: 'a2ui.surface' }`.
3. The renderer store appends the record and the transcript draws it as a
   surface card. Reloading a session fetches `a2ui:surfaces` alongside turns, so
   surfaces survive transcripts reloads and app restarts.

The payload can be built dynamically at runtime (loops, helper functions, file
reads, computed data): the feed does not depend on the code-mode source. The
inline extractor remains as a fallback for sessions rendered before the feed
existed, an unavailable bridge or a feed failure; it still recovers an inline
object literal or one `const`/`let`/`var` object literal passed to
`tools.a2ui.render(...)`. When both a feed record and an inline call exist for
the same payload, the transcript compares a key-order-independent fingerprint of
the messages and renders the surface once. Direct `a2ui_render` tool parts are
supported the same way.

```json
{
  "title": "A2UI demo",
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "demo",
        "catalogId": "https://agent-underscore.local/a2ui/catalogs/app/v1/catalog.json"
      }
    },
    { "version": "1.0", "updateComponents": { "surfaceId": "demo", "components": [] } },
    { "version": "1.0", "updateDataModel": { "surfaceId": "demo", "path": "/", "value": {} } }
  ]
}
```

The renderer creates a `MessageProcessor` with `STRICT_VALIDATION` (unknown
components, props, orphan nodes, dangling child ids and missing root are
rejected), processes messages atomically and disposes the processor when the
mounted card unmounts. Component ids follow the A2UI v1.0 UAX #31 identifier
rule (`XID_Start`/`XID_Continue` plus `_`). The shared budget check enforces it
before a surface is recorded, so invalid ids such as `s-cheapest` fail the
`render` call with `invalid_input` and a retryable message instead of producing
a partially rendered card. Each render call is self-contained: every
`updateComponents`, `updateDataModel` or `deleteSurface` must target a
`surfaceId` created by an earlier `createSurface` in the same call. A later
render call cannot update an earlier surface (each rendered card owns its own
`MessageProcessor`), so an orphan update is rejected early with a retryable
`invalid_input` error instead of reaching the renderer as an opaque
`INTEGRITY_ERROR` (`Surface not found for message`). Processing and runtime errors are shown above the surface;
an invalid call with no feed record falls back to the generic tool trace. A
mounted renderer keeps the message batch it was created with, so transcript
re-renders caused by sending an action never reset selections or typed values.

## Agent guidance

Every generated bot, chat and project `AGENTS.md` carries a marked
`agent-platform:a2ui` block (written by `a2uiGuidanceBlock` and kept current by
`upsertA2uiGuidance` whenever a workspace is rewritten and at app startup). The
block is deliberately compact (under 4,500 characters, tested): it states the
visual-first rule — always check A2UI before answering with charts, tables,
dashboards or interactive content, never ASCII art — names the catalog groups,
shows the message/binding/action protocol, the UAX #31 component-id rule, the
self-contained render-call rule and limits, and tells the agent to
call `choose` when deciding how to present something and `reference` for exact
component props instead of guessing. It also steers chart layout: stack several
charts in a `Column` at full width rather than side by side in a `Row`, keep
category labels short, use `height` 240–320 and `color` `"1"`–`"10"` for longer
series, and note the automatic 10-colour pie/donut palette. The full
38-component reference never sits in the system prompt; it is returned only when
the agent asks.

## Catalog

All components use `CommonSchemas` dynamic props and are strict about unknown
properties. Static UI copy goes through `label()`; component text comes from agent
data. The allowlist is `A2UI_COMPONENT_NAMES` (38 names) and the catalog contains
exactly those names (tested).

| Group           | Components                                                                                                                                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout/content  | `Column`, `Row`, `Box`, `Card`, `Text` (chat Markdown renderer), `Image` (workspace-safe URLs), `Button`, `Divider`                                                                                                                                |
| Choice/input    | `ChoicePicker`, `RadioGroup`, `CheckBox`, `ChipSelect`, `SegmentedControl`, `TextField`, `Slider`, `Select` and `Combobox` (both backed by canonical `SelectField`), `DatePicker`, `TimeField` (native date/time inputs in the shared field shell) |
| Containers      | `Tabs` (app Tabs primitive: `tabs` metadata + parallel `panels` child list, roving focus, arrow/Enter keyboard support) and `Dialog` (app Dialog primitive: trigger button, title, optional description, component children)                       |
| Media/selection | `ImageGrid` (selectable, opens existing `ImageLightbox`), `ImageGallery` (existing transcript gallery), `Carousel` (scroll-snap), `Preview` (inert live preview), `VariantChoice` (Use this version / selected state)                              |
| Data            | `Stat`, `StatGroup`, `KeyValueList`, `Progress`, `DataTable` (with declarative `sort`, `filters` and `aggregates`), `Timeline`                                                                                                                     |
| Charts          | `BarChart`, `LineChart`, `AreaChart`, `PieChart`, `DonutChart`, `ScatterChart` (TanStack Charts, `--chart-*` tokens via `--ts-chart-*`)                                                                                                            |

Data binding uses A2UI paths: an input such as `"value": {"@path": "/form/name"}`
reads and writes the surface data model. Actions use:
`{"event": {"name": "answer", "context": {"choice": {"@path": "/question/choice"}}}}`.
The binder resolves paths at click time, so reading a field a control just wrote
returns the new value.

### Table transforms without code

`DataTable` accepts optional declarative transforms; no expressions are
evaluated:

- `sort`: `{ "column": "conversion", "direction": "asc" | "desc" }`, numeric when
  both cells parse as finite numbers and natural language order otherwise,
  stable on ties.
- `filters`: up to 8 `{ "column", "op", "value" }` filters ANDed together. `op`
  is one of `equals`, `notEquals`, `contains`, `startsWith`, `greaterThan`,
  `lessThan`, `greaterOrEqual`, `lessOrEqual`. `value` is a string, number or
  boolean.
- `aggregates`: up to 6 `{ "column", "op", "label" }` summaries rendered above
  the rows. `op` is one of `sum`, `avg`, `min`, `max`, `count`; non-numeric cells
  are ignored for numeric aggregates and an empty set yields `0`.

Rows are bounded to 50 per table, matching the existing display cap. The pure
helpers live in `src/shared/a2ui-transform.ts` and are unit-tested.

### Charts

- `BarChart`, `LineChart`, `AreaChart`: rows of `{ "label", "value" }` (max 24).
- `PieChart`, `DonutChart`: positive `{ "label", "value" }` rows only (max 8);
  slices use the 10-colour `--chart-1`–`--chart-10` palette (light and dark
  tokens in `main.css`) so up to 8 slices never repeat a colour, with a visible
  legend with labels and values.
- `ScatterChart`: `{ "x", "y", "label"? }` numeric rows (max 60) on linear axes.
- All charts take `title`, `description`, optional `xLabel`/`yLabel` (not on
  pie/donut), `color` (`1`-`10`), and `height` (140-360); empty data renders the
  shared empty state.
- Chart panels in a `Row` are responsive flex items (`flex: 1 1 24rem` via
  `[data-a2ui-row]`): at the transcript width two charts wrap onto separate
  full-width lines instead of shrinking side by side, while wide containers can
  still place them in columns. `Column`-stacked charts remain plain full-width
  blocks.

### UI direction comparison

Compose each direction from real catalog components inside a `Preview` (the
preview body is `inert`, `aria-hidden`, click-captured and pointer-events-none so
it cannot trigger app actions). Beside each preview place a `VariantChoice`
bound to one shared `selected` path. The chosen button becomes a confirmed
**Selected** state and the other two disable until the agent sends a new surface
or data update. `demo.json` shows three directions in a `Carousel`.

## Structured actions back to the session

The renderer submits an action through `a2ui:submitAction` with a stable id
(`a2a_...`) and the surface payload (`sessionID`, `surfaceId`, `action`,
`context`, optional `sourceComponentId`, `timestamp`, `userMessage`). Main
validates the context (max 16,000 characters), appends a record (`pending`) and
broadcasts `{ type: 'a2ui.action' }`. Records are queued per session in the main
process (`A2uiService`); each delivery calls `port.prompt` with the typed wrapper
below and moves the record `pending -> sent` or `pending -> failed` with the
error, broadcasting and persisting every transition.

```text
[A2UI action] {"surfaceId":"demo","action":"answer","context":{"choice":"focused","note":"Ship it"}}
```

- **Agent context:** the wrapper reaches the session as its user message and is
  assigned a `msg_...` id, so the agent answers it like any other user turn.
  `A2uiService` observes `run.status`; an action submitted while a turn is
  running is delivered with `delivery: 'queue'`. Back-to-back actions for one
  session run strictly in click order; a failed action rejects only its own
  promise and later queued actions still go out. The renderer also serializes
  deliveries in click order: a repeat of the in-flight action is dropped (so
  double-clicking a Send button never sends twice), while a distinct action —
  such as choosing a variant while a note is still sending — queues behind it
  instead of being discarded.
- **Transcript visibility:** each action record is stored with its `messageID`
  and `promptText`. The transcript renders `A2uiActionCard` (action name,
  surface context, status badge, error detail and retry for failures) in place
  of the raw typed user turn, matching by message id first and wrapper text
  second. `a2ui:actions` reloads the records with the transcript, and retry uses
  `a2ui:retryAction` with the original message id.
- **Status and retry:** the surface footer shows **Sending...**, **Sent**, or
  **Could not send** with the error detail and one **Retry** button per failed
  action. Failures are reported in the status row, not as surface render errors.
  The action card shows the same persisted state and offers its own retry.
- **Prompt fallback:** if preload does not expose `a2uiSubmitAction` (or the
  handler is missing), `createSurfaceSubmitter` falls back to the renderer's
  per-session `createA2uiActionQueue` and the normal `sendInSession` prompt path.
- A surface without a session records the failure and offers retry rather than
  dropping it.

## Security boundaries

- Only the names in `A2UI_COMPONENT_NAMES` are accepted by the main bridge, and
  the catalog contains exactly those names (tested).
- Payload budgets: 24 messages, 160 components, 4 surfaces, 80,000 characters.
  Action context: 16,000 characters. The feed keeps the newest 30 surfaces and
  100 actions per session (global caps 200 surfaces / 1000 actions).
- No arbitrary JSX, HTML, scripts, styles or URLs: Markdown goes through the
  existing `Streamdown` + `safeUrl` renderer; images go through
  `resolveReplyImage` (`https`, `data:image/`, `agent-file:` or workspace-relative
  files only).
- **Maps, video, audio and embed/iframe components are excluded** until a
  separate security review covers third-party origins, autoplay/media permissions
  and sandboxing; tests assert those names stay out of the allowlist.
- Previews are inert, so no hidden button/anchor inside a comparison can act.
- Table transforms are fixed enum/column/value operations; there is no expression
  evaluator or code path for agent input.
- `zod3` (aliased `zod@3.25.76`) builds catalog schemas because `@a2ui/react`
  0.17 and `@a2ui/web_core` 0.19 expect Zod 3, while the rest of the app uses
  Zod 4. The alias keeps the same physical Zod instance A2UI uses internally.

## Demo

`src/renderer/src/components/chat/a2ui/demo.json` contains the `demo` surface
(58 components):

1. **Quick question** - `ChoicePicker` + multiline `TextField` + **Send answer**.
2. **Choose the best image** - three inline SVG cover options in `ImageGrid`;
   selecting sends `choose_image`, and the expand button opens the existing image
   lightbox.
3. **Pick a UI direction** - three live previews (Stat+Progress, DataTable,
   Timeline+KeyValueList) with `VariantChoice`.
4. **Team metrics** - `StatGroup`, `BarChart`, `LineChart`, `DataTable`.
5. **Pickers and chips** - `ChipSelect`, `SegmentedControl`, `Select`, `Combobox`,
   `Slider`, `CheckBox`, and **Apply filters** returning all bound values.
6. **Dates, tabs, dialog and new charts** - bound `DatePicker`/`TimeField`,
   `Tabs` with two panels, a `Dialog` with component children, `AreaChart`,
   `PieChart`, `DonutChart`, `ScatterChart`, and a transformed `DataTable`
   (filter, sort and aggregates over bound rows).

To try it in dev: enable the module, start a session, and ask the agent to render
the contents of `a2ui/demo.json` through the `a2ui` render tool (or let the agent
author its own surface with the same catalog). Every control action lands in the
session as a structured A2UI action card and typed user turn, and the agent can
answer with an updated surface. The surfaces inherit the agent bubble's ink
tokens, so `Card`, `Stat`, charts and inputs keep readable contrast in both app
themes.

## Tests

Unit and component coverage:

- `src/shared/a2ui.test.ts` - tool name detection, v1.0 parsing, allowlist and
  budgets, UAX #31 component ids, self-contained surface create/update order,
  map/video/audio exclusion, new catalog names.
- `src/shared/a2ui-execute.test.ts` - recovering A2UI payloads from code-mode
  `execute` calls (inline literal, variable, multiple calls, malformed input).
- `src/shared/a2ui-transform.test.ts` - filter, sort and aggregate semantics,
  empty and malformed rows.
- `src/shared/a2ui-reference.test.ts` - catalog coverage/group agreement,
  lookup formatting, compact index and group listings.
- `src/main/a2ui/guidance.test.ts` - visual-first rules, tool calls, compact
  size and marked-block upsert behavior.
- `src/main/a2ui/choose.test.ts` - Jev acceptance/thresholds, not-visual and
  invalid-component declines, disabled/unavailable fallbacks and settings
  read failures.
- `src/main/a2ui/bridge-tools.test.ts` - bridge registration, valid ack, session
  sink hand-off, sink failure tolerance, rejections, reference lookups and
  optional chooser wiring.
- `src/main/a2ui/service.test.ts` - surface persistence/reload and broadcast,
  action pending/sent/failed transitions, per-session serialization, run-aware
  queue delivery, retry with the same message id, failure isolation and session
  removal.
- `src/renderer/src/stores/a2ui-feed.test.ts` - live feed event folding and
  reload merge.
- `src/renderer/src/components/chat/a2ui/catalog.test.ts` - catalog allowlist,
  strict demo reduction (58 components), binding, action contexts, new catalog
  entries, unsafe transform/unknown prop rejection, selection state.
- `src/renderer/src/components/chat/a2ui/a2ui-action-queue.test.ts` - prompt
  format, per-session serialization, failure isolation and retry-compatible queue.
- `src/renderer/src/components/chat/a2ui/a2ui-action-transport.test.ts` -
  structured channel submission, preload/shape fallback and no fallback on a real
  send failure.
- `src/renderer/src/components/chat/a2ui/a2ui-renderer.dom.test.tsx` (jsdom) -
  pending/sent/failure/retry, duplicate-click suppression, queued distinct
  actions, structured channel submission, failed action card alert semantics,
  variant disable/confirm, image lightbox open/Escape, and full demo action
  round-trips (question, note, image, variant, filters).
- `src/renderer/src/components/chat/a2ui/catalog-entries.dom.test.tsx` (jsdom) -
  DatePicker/TimeField binding and labels, Tabs keyboard switching and ARIA,
  Dialog keyboard open/focus/Escape close, declarative table transforms and
  aggregate display, chart titles, SVG render, pie legend, Row chart marker and
  8-slice distinct palette.
- `src/renderer/src/components/chat/composer-input.dom.test.tsx` (jsdom) -
  regression test for the composer Send button click and Enter submit.
- `src/renderer/src/components/chat/tool-run.test.ts` - valid A2UI calls, direct
  or through code-mode `execute`, stay standalone.

DOM tests run under Vitest with `// @vitest-environment jsdom`,
`@testing-library/react`, `@testing-library/user-event` and the shared polyfills
in `src/renderer/src/test/setup-dom.ts` (matchMedia, ResizeObserver,
IntersectionObserver, pointer capture, scrollIntoView).

## Remaining work and deviations from the v1.0 guidance

- **Custom catalog instead of `basicCatalog`**: the official basic catalog is
  web-component based and styled by its own variables. To match Agent_'s
  Base UI/shadcn tokens and reuse `SelectField`, `ImageGallery`, `ImageLightbox`,
  `Tabs`, `Dialog` and `ReplyMarkdown`, the app catalog reimplements the v1.0
  message contract with React components. Message shape still follows the
  installed `@a2ui/react`/`@a2ui/web_core` v1.0 README examples.
- **Zod 3 alias** (`zod3`) is required by A2UI's declarations/runtime; catalog
  code imports `zod3` while shared/tool schemas keep using app `zod` 4.
- **Excluded pending review**: maps, video/audio embeds and iframe/embed
  components (documented above). Agent-side logic functions (`@call` functions
  beyond binder paths) are also not implemented.
- **Carousel** is a keyboard-focusable horizontal scroll-snap strip, not an
  Embla carousel; this keeps the renderer dependency-light.
- **Tabs activation** uses the Base UI default manual activation: arrow keys move
  focus and Enter/Space activates the focused tab.
- **Feed storage** is local JSON (`userData/a2ui.json`) shared by the app
  profile; surfaces/actions are session-scoped and pruned on caps, and
  `session:remove` clears that session's records.
- **Card foreground inside replies**: the chat's agent bubble overrides `--card`
  but not `--card-foreground`; A2UI cards and panels therefore use
  `text-foreground` rather than `text-card-foreground` to keep contrast in both
  themes.
- **Action transport**: the structured IPC channel is the primary path; the
  agent still receives a typed `[A2UI action]` user prompt so no new OpenCode
  prompt API is required and agent context stays ordinary chat context.
- **Reference examples** are short, hand-maintained summaries beside the
  renderer catalog; coverage and allowlist agreement are tested, while strict
  prop validation still lives in the renderer schemas. The chooser decides
  component choice only and never authors payloads.
