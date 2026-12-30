# Agent_

Agent_ (Agent Underscore) is a local-first desktop agent for Windows, macOS and
Linux. Chat is the interface, OpenCode is the default harness, and agents can
work with real workspaces, files, terminals, MCP servers, embedded Chromium
browsers and scheduled runs.

Built with Electron, React, TypeScript, Tailwind v4 and shadcn/ui. The packaged
app bundles its own Electron/Node runtime and does not require host Node; host
Node and pnpm are needed only for development and builds.

![Agent_ with the view nav, session list, and mascot empty state](docs/app-screenshot.png)

## Contents

- [Overview](#overview)
- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [Roadmap](#roadmap)
- [Development](#development)
- [Architecture](#architecture)
- [Configuration](#configuration)
- [Docs](#docs)
- [License](#license)

## Overview

Agent_ is past the experimental stage but still under active development:
interfaces and stored data can change between releases. Version `0.1.0` ships
installers for Windows, Linux and macOS from GitHub Releases, with automatic
updates and separate development, beta and stable channels.

What makes it different from a plain chat wrapper:

- **Local-first and open by default.** Sessions, workspaces, credentials and
  settings live on your machine; OpenCode handles model providers and tools.
- **Agents with real workspaces.** Every agent and chat gets its own git-backed
  workspace, so file changes are inspectable and revertible.
- **Composable teams and roles.** Mix app agents with OpenCode agents in one
  conversation, give them roles, models and tool policies, and reuse rosters as
  teams across projects.
- **Built-in tool surface.** Browser automation on the Hypagon SDK, local
  Toolbox scripts, MCP with OAuth brokering, scheduled runs, terminal, file
  explorer and declarative A2UI surfaces.
- **Safety and guardrails.** Prompt-injection screening, explicit browser
  takeover, approval prompts and scoped tool permissions.
- **Runs independently per channel.** Dev, beta and stable each have their own
  data folder, workspace folder, instance lock, app identity, tray badge and
  broker port, so they can run side by side.

## Features

### Chat, sessions and context

- Streaming chat with Markdown, reasoning traces, tool traces, collapsible tool
  output and inline media galleries with a full-screen image viewer.
- One **New session** flow: one agent starts a plain session; several agents
  create a chat whose participants share a brief in `AGENTS.md` and can be
  addressed with `@mentions`.
- Inline composer routing: `#` lists sessions for handoff/mentioning, `/`
  offers commands (`/tell`, `/link`, `/fork`, `/handoff`, `/stop`, `/new`,
  `/rename`, `/review`) and commands target the active session.
- Queued and steering message delivery, per-session inbox, interrupt/retry, and
  session forks with recorded source links.
- Session context drawer with usage, compaction history and manual compaction;
  configurable reply text sizes, thinking/tool text sizes and reply highlights.
- Session list with recency/project/A-Z sorting, filters for status, projects
  and agents, and attention marks for questions, failures and ready work.
- Session settings panel: per-participant model and reasoning controls, free/
  paid spend slots, host badge, add/remove participants and save as team.

### Agents, roles, teams and projects

- **Agents view:** create and personalize agents, choose an icon style, role,
  background, free/paid models, skills and a definition (routing, persona,
  method, output contract, optional step budget).
- **Roles:** reusable defaults for instructions, icon role and tool policy;
  built-in presets plus custom roles with unsaved-change guards.
- **Teams:** named rosters with a shared brief; teams merge into chats and any
  chat can be saved back as a team.
- **Projects:** project folders with their own sessions, agent pools, teams and
  project-level instructions; move sessions between projects or adopt existing
  folders.
- **Presets and avatars:** Planner, Code reviewer and Writer presets; the
  Agent_ mascot and multiple icon styles, including the default app agent crew.
- **Models:** global free/paid model defaults, per-agent models, optional
  automatic paid fallback when a free model hits quota, and per-session spend
  toggles.

### Workspaces, explorer and terminal

- Each bot, chat, project and team session gets an app-managed workspace,
  initialized as a Git worktree where supported so changes can be inspected and
  undone.
- **Explorer panel:** file tree, changed-files view with working-tree diffs,
  Markdown/code highlighting, CSV/TSV tables, images, video, audio and PDF
  viewing, plus open/reveal file actions.
- Workspace changes follow the active session, and project ensures stay
  isolated under their project folder.
- **Terminal panel:** per-workspace terminal tabs with xterm, resize, rename,
  restart and palette choices.
- **Activity panel** mirrors tool activity from the active session.

### OpenCode harness

- Connects to an existing OpenCode service or spawns one managed by the app;
  credentials come from the existing OpenCode setup.
- **Settings → Harnesses → OpenCode** shows connection details, installed,
  minimum and latest versions, and update state. Connection details moved here
  from General.
- Checks the installed CLI against the minimum supported version and the latest
  published `@opencode/cli` release (cached for six hours).
- App-wide non-modal notice when OpenCode is missing, below minimum supported
  version or has an update available. Updates run only through the explicit
  **Update OpenCode** action (`opencode upgrade`), followed by a service restart
  and re-check.
- Missing-install guidance includes the install command and a link to the
  OpenCode install page.

### Browser and web automation

- Embedded Chromium browser panel and `app_browser.*` agent tools per session,
  backed by the Hypagon SDK packages (`@hyperbolictonic/hypagon-browser`,
  `-electron`, `-stealth`, `-agent` at `0.2.0`).
- Tiered tool surface: navigate/observe/find/act/drive as the preferred path;
  screenshot/snapshot/press key as fallback; deliberate `evaluate_javascript`;
  history and human-request helpers.
- `app_browser.drive` runs a known multi-step goal through observe → decision
  model → act, with human input and sensitive-step handoff.
- Explicit **Take over / Hand back** control per session pauses the agent while
  the user drives; agent tools refuse input during takeover.
- Idle memory policy keeps hidden sessions alive for a grace period, throttles
  them after 60 seconds, discards after 15 minutes, caps hidden live views at
  four, and restores pages by URL when returning.
- Dedicated persistent `persist:agent-browser` session for logins/cookies,
  sandboxed renderers, denied permissions by default, and a 30-second load
  timeout with recovery.

### Prompt-injection screening

- `ScreenService` screens untrusted text from browser pages and other
  main-process surfaces.
- Two layers: an offline deterministic check library and Jev semantic
  detection, combined through configurable thresholds.
- Advisory verdicts (`clear`, `review`, `unscreened`, `disabled`), fail-closed
  when a detector fails, bounded cache keyed by content and active rules, and
  structured reports without untrusted excerpts.
- Configured under **Settings → Screening**: master toggle, detectors, disabled
  checks and thresholds.

### A2UI surfaces

- Feature-flagged under **Settings → Modules → A2UI surfaces** (off by default).
- Agents answer with declarative A2UI payloads rendered through a validated
  catalog of trusted React components: layouts, choices, forms, input controls,
  containers, media, data tables and charts inside the transcript.
- Agent tools `render`, on-demand `reference` and Jev-backed `choose` provide
  compact always-on guidance with exact component references fetched only when
  needed.
- Surfaces and structured actions are persisted per session, with retry/queue
  handling and per-session renderer isolation.

### MCP and integrations

- Global MCP server registry with enable/disable switches, add-server dialog,
  shipped presets (including Google Workspace) and discovery of servers
  installed in OpenCode's own config (`~/.config/opencode/opencode.json`).
- Only enabled servers are materialized into each workspace's
  `.opencode/opencode.json`; hand-added entries and other OpenCode config keys
  survive.
- Built-in OAuth token broker for presets that need a static client: PKCE
  sign-in, encrypted token storage, refresh-token store, token cache and a
  local proxy so workspace configs never hold raw credentials.
- MCP panel shows the active workspace's servers and their live status.
- Credentials for integrations are stored through the OS keychain-backed store.

### Schedules

- Recurring agent or tool-backed schedules with cron expressions, time-zone
  handling, next-run preview, cost estimation and retention options.
- Report modes: notify (token-free log event, default), message (wake a target
  session) and none; run history is stored in SQLite.
- Agent-authored schedule proposals go through a review dialog; approving
  creates the schedule and rejecting writes nothing.
- Scheduler keeps working in the tray when the window is closed, with a run log
  dialog and notification badges.

### Toolbox

- User-confirmed local tools stored as a versioned manifest (`tool.json`) plus a
  runnable script (`run.mjs`, `run.ps1` or `run.sh`) under `userData/tools`.
- Discovery, weighted lexical search, taxonomy/categories, reuse checks before
  creating, input/output schemas, usage tracking and archiving.
- Agent tools `search`, `describe`, `check`, `run` and `propose` let agents find
  and call existing tools instead of re-deriving them; proposals go through a
  review dialog.

### Updates and releases

- Automatic updates through `electron-updater` and GitHub Releases.
- Stable channel (`latest*.yml`, versions `X.Y.Z`) and beta/pre-release channel
  (`beta*.yml`, versions `X.Y.Z-beta.N`), with a settings tab for cadence,
  channel and manual checks.
- Bottom-right update toast with download progress and **Restart now / Later**;
  installed updates apply on quit when deferred. Unpackaged dev builds do not
  check for updates.
- Channel switching is fenced so an old-channel download cannot install after a
  switch.
- Release workflow builds Windows NSIS, Linux AppImage + `.deb` and macOS
  `.dmg` + `.zip`, pre-creates a draft GitHub Release, publishes only after all
  platform builds succeed, and keeps beta installs side by side with stable.

### Desktop shell and settings

- VS Code-style view rail (Sessions, Projects, Schedules, Toolbox), collapsible
  and resizable panels, resizable chat column with keyboard/drag handles, and
  persisted layout state.
- Settings rail: General, Updates, Look and feel, Toolbox, MCP, A2UI,
  Screening, Harnesses, Agents (Roles, Avatars, Teams, Projects) and Modules.
- System tray support for keeping schedules alive when the window closes;
  tray tooltip and menu use the channel-aware app title.
- Global user-facing labels live in `app.config.json`; modules can be toggled
  per user and persist to the channel's `settings.json`.

### Channels and data isolation

| Channel | How it runs             | Data folder             | Default workspace       | App ID                         | Tray / UI badge | Broker port |
| ------- | ----------------------- | ----------------------- | ----------------------- | ------------------------------ | --------------- | ----------- |
| Stable  | packaged `X.Y.Z`        | `agent-underscore`      | `Documents/Agent_`      | `com.agentunderscore.app`      | none            | 19879       |
| Beta    | packaged `X.Y.Z-beta.N` | `agent-underscore-beta` | `Documents/Agent_ BETA` | `com.agentunderscore.app.beta` | `BETA`          | 19881       |
| Dev     | unpackaged `pnpm dev`   | `agent-underscore-dev`  | `Documents/Agent_ DEV`  | `com.agentunderscore.app.dev`  | `DEV`           | 19880       |

Data folders live under Electron's `appData` directory (`%APPDATA%` on Windows,
`~/Library/Application Support` on macOS and the XDG config location on Linux).
Dev and beta show their badge in the sidebar, Settings → General, window title,
tray icon, tooltip and menu. Beta builds are packaged as `Agent_ Beta` with the
`agent-underscore-beta` package/executable name so they install beside stable.
On first stable launch, an existing legacy `bot-factory` folder is moved to
`agent-underscore` once; a failed migration falls back to `bot-factory` for that
launch and retries next start.

## Install

Download the latest installer from
[GitHub Releases](https://github.com/AgentUnderscore/Agent_/releases/latest).

- **Windows:** `AgentUnderscore-<version>-setup.exe` (NSIS).
- **macOS:** `AgentUnderscore-<version>.dmg` or the `.zip` build.
- **Linux:** `AgentUnderscore-<version>.AppImage` or the `.deb` package.

Builds are currently **unsigned**: Windows SmartScreen warns on first launch
(**More info → Run anyway**), and macOS auto-update requires signing later.
Linux packages are also unsigned. See [docs/RELEASING.md](docs/RELEASING.md) for
channel metadata, signing caveats and the release process.

## Quick start

For development you need:

- Node 22+ and pnpm 11
- An OpenCode installation (`2.3.0` or newer) with a configured provider
- Git available on `PATH` for workspace worktrees

```sh
pnpm install
pnpm dev
```

The installed app does not depend on host Node — Electron bundles its runtime
and the OpenCode CLI ships its own binary. Host Node and pnpm are only for
running, testing and building the project.

## Roadmap

Shipped in `0.1.0`: multi-agent chats, roles/teams/projects, workspaces and
worktrees, Explorer/terminal/browser/MCP/schedules/Toolbox, A2UI surfaces,
prompt-injection screening, OpenCode harness update checks, automatic updates,
Windows/Linux/macOS releases and isolated dev/beta/stable channels.

Planned or exploratory work lives in `docs/ideas/` and is not part of the
current release unless marked shipped:

- **Multi-harness orchestrator** (planned, experimental branch): peer chats that
  mix OpenCode with Codex, Claude native and ACP/A2A agents while existing
  OpenCode sessions keep working. See
  [docs/ideas/harness-orchestrator-roadmap.md](docs/ideas/harness-orchestrator-roadmap.md).
- **MCP scopes** (planned): per-role, per-agent and per-team MCP server
  selection. See [docs/ideas/mcp-agent-scopes.md](docs/ideas/mcp-agent-scopes.md).
- **Model and provider routing** (discussion stage): managed provider/model
  routing settings. See [docs/ideas/model-routing.md](docs/ideas/model-routing.md)
  and [docs/ideas/provider-routing.md](docs/ideas/provider-routing.md).
- **Agent identity and roster extraction** (planned refactor): remove duplicated
  renderer clusters before ratchet growth.
- **Session forks and subthreads** (foundation shipped; follow-up UX planned).
- **Electron smoke/E2E suite** (planned): packaged launch, preload bridge and
  native browser-view checks beyond Vitest and DOM tests.
- **Code signing and notarization** (planned before wide distribution): Windows
  certificate and macOS Developer ID + notarization so macOS auto-update works
  and SmartScreen warnings disappear.

## Development

### Scripts

| Command                 | Purpose                                           |
| ----------------------- | ------------------------------------------------- |
| `pnpm dev`              | Electron + Vite dev server with HMR (DEV channel) |
| `pnpm build`            | Typecheck + production build                      |
| `pnpm build:win`        | Build Windows NSIS installer                      |
| `pnpm build:mac`        | Build macOS dmg + zip                             |
| `pnpm build:linux`      | Build Linux AppImage + deb                        |
| `pnpm test`             | IPC + surface checks, then the full Vitest suite  |
| `pnpm test:coverage`    | Vitest with v8 coverage and the threshold ratchet |
| `pnpm test:watch`       | Vitest watch mode                                 |
| `pnpm verify`           | Typecheck, lint and every blocking gate + tests   |
| `pnpm typecheck`        | Main and renderer TypeScript checks               |
| `pnpm lint`             | ESLint                                            |
| `pnpm gates`            | Every anti-slop gate in one batched run           |
| `pnpm format`           | Prettier across the repository                    |
| `pnpm index:components` | Regenerate `docs/COMPONENT_INDEX.md`              |
| `pnpm upgrade:check`    | Compare the vendored anti-slop kit with npm       |

Use `pnpm exec vitest run <paths>` for targeted tests while developing.

### Testing and gates

- Unit tests cover pure logic, stores, parsers, validators and main-process
  services (`src/**/*.test.ts`); DOM tests cover React components
  (`src/**/*.dom.test.tsx` with jsdom and Testing Library).
- Static contract gates check the IPC/preload contract, surfaces, UI contract,
  class families, doc hygiene, encoding, imports, modularity, duplicates and
  test discipline.
- `pnpm run verify` is the authoritative pre-commit check. The pre-commit hook
  runs fast staged-file anti-slop checks; the pre-push hook runs hookable gates,
  project checks and the release-review guard for tag pushes.
- CI (`.github/workflows/anti-slop.yml`) runs gates, lint, typecheck, coverage
  and the component-index check on pushes and pull requests.

See [docs/TESTING.md](docs/TESTING.md) for the test matrix and rules.

### Anti-slop and release guard

The anti-slop kit is vendored under `scripts/anti-slop/` (currently `0.7.21`)
and upgraded as a unit; do not patch kit files locally. Run:

```sh
npx opencode-anti-slop@latest --for default --hooks
```

The pre-push hook includes an opt-in `release-review` gate, enabled in
`anti-slop.config.json`. A `v*` tag is blocked unless a review record matches
`release.baseRef` and the exact tagged git tree. The release flow is:

1. `pnpm run verify` on a settled tree.
2. Review the release change set; when `review-scope` says `[review] needed`,
   run `code-reviewer` and apply every must-fix finding.
3. Commit and push `master`.
4. Record the accepted verdict for that tree:
   `node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0 --unresolved 0`
   (any change after review invalidates the record).
5. Create and push the tag; the pre-push gate checks it. Move
   `release.baseRef` to the new tag after the release.

### Debugging

- Dev builds expose remote debugging on port `9222`; override with
  `AGENT_DEBUG_PORT` if another process holds the port.
- Logs from the running dev server and Electron main process go to the terminal
  that started `pnpm dev`.
- Channel data folders are under `%APPDATA%` on Windows, `~/Library/Application
Support` on macOS and the Electron `appData` path on Linux; use the dev folder
  when experimenting so stable data stays intact.
- `pnpm dev` runs as the DEV channel and uses its own single-instance lock.

### Writing changes

- UI work follows the design pipeline in `AGENTS.md` / `docs/UI.md`:
  designer → builder → critic for new surfaces and layouts; copy/spacing tweaks
  use the light path.
- New user-facing strings belong in `app.config.json`; removing a key used by
  the UI is a compile error.
- Feature or behaviour changes need tests; bug fixes get a failing regression
  test first. Never weaken assertions or lower coverage thresholds.
- Run `pnpm run gates` once per change set before committing; the pre-commit
  hook rechecks staged files.

## Architecture

```
src/
  main/            Electron main process
    opencode/      OpenCode connection, supervisor, adapter, normalizers
    chats/         chats, runners, participants, switching, forks
    bots/ roles/ teams/ projects/    registries and workspace ownership
    workspaces/    workspace folders, worktrees, images
    browser/       per-session Chromium views + Hypagon SDK automation
    screen/        deterministic + Jev prompt-injection screening
    decisions/     typed Jev decision-model client
    a2ui/          A2UI bridge, chooser, feed and actions
    mcp/           MCP registry, materialization, OAuth broker, proxy
    tools/         Toolbox manifests, discovery, runner and bridge
    schedules/     cron registry, runner, SQLite run log, proposals
    terminal/      persistent terminal runtime
    updates/       electron-updater state machine, scheduler, backend
    harness/       OpenCode CLI probe, latest-version cache, upgrade
    ipc/           thin zod-validated IPC handlers
  preload/         narrow contextBridge window.api surface
  renderer/src/    React components, Zustand stores, plugins and UI styles
  shared/          contracts, events, labels, channel/release helpers
scripts/
  anti-slop/       vendored anti-slop kit and project helpers
  checks/          project-owned blocking gates
.github/workflows/ anti-slop CI and installer release workflow
```

The main process owns the OpenCode lifecycle, workspaces, browser views,
screening, schedules, updates and the only SSE connection. The preload exposes
a narrow `window.api`; the renderer never sees OpenCode types or HTTP. State is
normalized into pure event reducers and narrow Zustand stores.

See [docs/COMPONENT_INDEX.md](docs/COMPONENT_INDEX.md) for the generated module
inventory and [docs/PLAN.md](docs/PLAN.md) for the detailed design history.

## Configuration

- `app.config.json` is the single source of user-facing labels and module
  defaults. Rename `app.name` there without touching code; keys used by the UI
  are type-checked.
- User settings live in the channel's `userData/settings.json`: module toggles,
  model defaults, terminal palette, reply text/highlight sizes, tray background
  mode, update cadence/channel, MCP servers, A2UI options, screening rules and
  workspace/image folders.
- `data/` and other build output are ignored; generated images and workspaces
  live under the workspace root unless overridden per project.
- Build defaults can be set under `"modules"` in `app.config.json` (for example
  `{ "browser": false }`); user toggles override them, required modules ignore
  both.

## Docs

| Document                                           | What it covers                                                              |
| -------------------------------------------------- | --------------------------------------------------------------------------- |
| [docs/RELEASING.md](docs/RELEASING.md)             | Release protocol, channels, version/tag rules, workflow and signing caveats |
| [docs/TESTING.md](docs/TESTING.md)                 | Test layers, commands, regression matrix and coverage ratchet               |
| [docs/PLAN.md](docs/PLAN.md)                       | Detailed architecture and feature plan                                      |
| [docs/BROWSER.md](docs/BROWSER.md)                 | Browser architecture, Hypagon tiers, memory policy and takeover             |
| [docs/SCREENING.md](docs/SCREENING.md)             | Prompt-injection screening rules, thresholds and verdict flow               |
| [docs/A2UI.md](docs/A2UI.md)                       | A2UI protocol, catalog, tools, settings and action flow                     |
| [docs/DECISIONS.md](docs/DECISIONS.md)             | Decision-model contract and Jev fallback cascade                            |
| [docs/SURFACES.md](docs/SURFACES.md)               | Registered user-facing surfaces and capabilities                            |
| [docs/COMPONENT_INDEX.md](docs/COMPONENT_INDEX.md) | Generated component/module inventory                                        |
| [docs/UI.md](docs/UI.md)                           | UI pipeline, progressive disclosure and design rules                        |
| [docs/COST.md](docs/COST.md)                       | Cost measurements, model pricing notes and delegation thresholds            |
| [docs/ideas/](docs/ideas/)                         | Roadmap notes and exploratory design documents                              |

## License

MIT — see [LICENSE](LICENSE).
