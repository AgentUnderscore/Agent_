# Agent_ Multi-Harness Orchestrator — Experimental Roadmap

Status: draft plan, 2026-12-25 (updated 2027-01-01: Slice 0 + Slice 1 implementation notes; Slice 2 Codex spike findings + implementation notes; Slice 3 Claude spike findings + implementation notes; Slice 5 remote participants implementation notes; Slice 7a workspace provider + worktree lifecycle notes; 2027-01-02: local srt process sandbox rolled back — local is worktree-only with the folder guard restored, server/headless container provider planned in [server-container-sandbox.md](server-container-sandbox.md)).
Target branch: `experimental/harness-orchestrator`.
Scope: experimental branch first; production paths stay untouched until a slice proves itself.

## 1. Goal

Add a hand-rolled, minimal multi-harness layer to Agent_ so that:

- A chat can mix participants running on **different harnesses** (peer mode), while every
  existing OpenCode chat, session, roster, team, schedule and stored data keeps working
  through the current `OpenCodePort` path unchanged.
- Each harness uses its **native strengths** instead of a lowest-common-denominator wrapper:
  OpenCode native service, Codex `app-server`, Claude Agent SDK, ACP agents, and later Pi.
- **ACP** is the breadth adapter for ACP-compatible agents.
- **A2A v1.0** is the boundary for remote/opaque agents (e.g. eve.dev A2A channel,
  external A2A agents) and optionally for exposing Agent_ agents.
- Execution can be **local**, in **containers/VMs**, or **remote**; defaults stay open and
  free (local processes, Docker/Podman, stdio ACP), with managed sandboxes strictly optional.
- Codex is the first new harness and Claude native the second; ACP gives wide
  compatibility; orchestration owns inter-agent messaging and delegation.
- Claude Code binaries are **not installed by default**: Agent_ uses a user-preinstalled
  binary or an explicit optional install, never bundling them in the base installer.
- Every harness adapter is **cross-platform**: Windows, macOS and Linux (x64 and arm64
  where the harness ships a build), with platform-specific binary discovery, process
  cleanup, optional installers and verification on all three operating systems.

### Non-goals for v1 of the branch

- Replacing or migrating existing OpenCode-native chats.
- Forking or vendoring Alook's `@alook/agent-driver`.
- Depending on Vercel AI SDK `HarnessAgent` for core paths (revisit only as an optional
  sandboxed lane later).
- Workflow "durable World", cloud accounts/sync, mobile, marketplace, push notifications,
  gRPC / HTTP+JSON A2A bindings, extended Agent Card, A2A 0.3.
- Fork/compact/move parity for every new harness. Capability-gate: hide what a harness lacks.
- Bundling or auto-installing Claude Code binaries in the default installer; Claude support
  is opt-in through a preinstalled binary or an explicit user-approved install.
- Offering Claude.ai login inside Agent_ or collecting/intermediating Claude credentials.

## 2. Decisions already made

| Topic | Decision |
|---|---|
| Mixed chats | Yes, if possible — via peer mode; existing chats stay native mode |
| Existing OpenCode | Must keep working; legacy `OpenCodePort`, chats, rosters, teams, schedules untouched |
| Execution | Local + remote JS sandboxes + VMs/containers; open/free defaults |
| Platforms | Windows, macOS and Linux for every harness adapter, binary probe and optional install path |
| Next harness | Codex (installed locally) |
| Second harness | Claude native via `@anthropic-ai/claude-agent-sdk`; optional user-preinstalled or explicitly installed Claude Code binary per OS/arch |
| Claude binary install | Never bundled or auto-installed by default; detect preinstalled Claude Code per OS, offer an explicit optional install/update matching OS/arch later |
| Claude authentication | No Claude.ai login inside Agent_; use a user-authenticated Claude Code binary, API key or supported cloud provider |
| Compatibility | Wide via ACP; A2A for remote agents (eve has an A2A v1.0 channel) |
| Interop | Minimal ACP + A2A; A2A data model internally, A2A wire only at boundary |
| Approach | Hand-rolled minimal core, not an Alook fork; reuse official SDKs |
| Persistence | Own event log + native session refs; no Workflow World |
| Room model | Generic Room + declarative RoomProfile/policy; code, marketing, research and system management are profiles, not core room types |
| Project storage | Project folder is durable physical storage/organisation; workspace holds in-progress work; approved outputs promote back as artifacts |
| Workspace defaults | Profile-driven matrix: per-participant worktree for code; shared room workspace for content/marketing/system; none/remote for A2A |
| System management | ExecutionTarget + host action broker separate from WorkspaceRef; scoped grants, approvals bound to target + plan hash, locks and receipts |
| Code worktrees | Paradev-inspired minimum: worktree + branch from resolved base, outside primary checkout, adoption/collision reuse and rollback; defer sparse checkout, setup/teardown and archive retention |

## 3. Architecture

```
Renderer (chat, participants, harness badges, task cards, approvals)
    │ IPC / AppEvent (existing pattern)
Main
  └─ HarnessOrchestrator (rooms, participants, inboxes, tasks, delegation, budgets)
       ├─ Legacy native chats ── existing ChatRunner/OpenCodePort (unchanged)
       ├─ Peer chat runtime
       │    ├─ session store + event log (SQLite/JSON under userData)
       │    ├─ task/message/artifact model (A2A v1.0-shaped)
       │    └─ Host tool: delegate() → injected into every harness
       └─ Runtime adapters (one per harness)
            ├─ opencode-native   (wraps existing OpenCodePort; local or remote base URL)
            ├─ codex-native      (installed codex app-server; reuses Codex login)
            ├─ claude-native     (@anthropic-ai/claude-agent-sdk; optional Claude Code binary per OS/arch; no default bundle)
            ├─ acp               (@agentclientprotocol/sdk client; queue busy input)
            ├─ a2a-client        (remote-a2a participant, @a2a-js/sdk; eve etc.)
            └─ fake              (tests/conformance)
       └─ Sandbox / workspace seam
            ├─ local workspace (default; existing Documents/Agent_ workspaces/worktrees)
            ├─ container (Docker/Podman; stdio ACP, workspace bind/copy) — later slice
            └─ remote/VM (later; optional AI SDK HarnessAgent lane for sandboxed runs)
Boundary:
  └─ A2A server (@a2a-js/sdk): expose Agent_ agent/team as v1.0 JSON-RPC server (later slice)
```

### Core contract (keep small)

- `RuntimeAdapter`: `id`, `probe()`, `capabilities()`, `openSession(request)`.
- `RuntimeSession`: `id`, `nativeRef?`, `send(input, mode: 'steer' | 'queue')`,
  `interrupt()/cancel()`, `respond(approval|question)`, `events(): AsyncIterable<RuntimeEvent>`,
  `close()`, optional `resume(ref)`.
- `RuntimeCapabilities` (JSON-serializable): `steer`, `queue`, `approvals`, `questions`,
  `resume`, `modelSelection`, `reasoningEffort`, `fastMode`, `modes`, `configOptions`,
  `compact`, `fork`, `fork/compact/diff` etc., plus `streaming: 'token' | 'coarse'` and
  `sandbox: 'host' | 'sandboxed'`.
- `RuntimeEvent` (normalized, optional native passthrough): turn started/ended(outcome),
  text.delta, reasoning.delta, tool.call/update/result, approval.requested/answered,
  question.requested/answered, plan.updated, usage, compaction, diagnostics, error.
- Receipt: `{ commandId, status: 'accepted' | 'queued' | 'rejected', mode, attemptId }`;
  queued is not delivered; cancel/idempotency tracked by orchestrator.
- A2A-shaped domain objects: `Message` (parts: text/file/data), `Task`
  (`id, contextId, parentTaskId, from, to, status, state, artifacts, history?`), `Artifact`.
  States: `submitted, working, input-required, auth-required, completed, failed, canceled, rejected`.

### Orchestrator behaviour

- **Entities**: Agent identity; Session (runtime binding + workspace + native ref);
  Room/Chat (transcript + participants + mode `native | peer`); Task (delegation);
  Message; Artifact; Approval.
- **Native mode**: exactly today's OpenCode chat (host harness hosts its own subagents).
- **Peer mode**: every participant is its own runtime session, on its own harness/model/workspace.
  A mixed chat is a peer room. Legacy chats are never converted.
- **Delegation / messaging**:
  - `delegate(to, instruction, inputs?, wait?, budget?)` exposed as a host tool in every
    harness via its native mechanism (OpenCode client MCP today; Codex host tools/MCP;
    Claude in-process SDK MCP server; ACP host tools via MCP; A2A maps to remote message).
  - Room messages / `@handle` mention routes a message to a participant's inbox.
  - Tasks are async by default: caller receives `{ taskId, status }`; completion is delivered
    as an inbox message/tool result. Optional `wait` for short tasks.
  - A delegated result is an artifact (summary text + optional file refs/patch), not implicit
    shared memory.
- **Scheduling/safety**: one active turn per participant + inbox; busy input steers only if
  capability says so, otherwise queues (UI truthful); parent cancel cascades to children;
  cycle detection; depth limit (default 3); per-task deadline/step budget optional; dedupe
  by command/task id; approvals routed with participant/task context.
- **Persistence**: session store (session ↔ chat, participant, harness, native ref, workspace,
  sandbox, state), event log/transcript, tasks, inbox, artifacts, remote endpoint config.
  Resume native sessions on reload where capability allows.
- **Workspaces/sandbox**: each session gets an optional `WorkspaceRef`; policy is
  profile-driven (see *Room profiles and policy* and *Project folder, workspace and
  execution target boundaries* below). The project folder stays canonical storage;
  workspaces hold in-progress work. Defaults: per-participant worktree for code, shared
  room workspace for content/marketing/system, none/remote for remote A2A. Host tools and
  credentials stay host-side; execution targets/action brokers handle side effects and
  sandbox handles the filesystem/process surface.
- **Remote**:
  - Native remote OpenCode server: same adapter with a `baseUrl`/auth config (HTTP+SSE).
  - `remote-a2a`: card discovery at `/.well-known/agent-card.json`, JSON-RPC binding,
    `A2A-Version: 1.0`; methods `SendMessage`, `SendStreamingMessage`, `GetTask`, `ListTasks`,
    `CancelTask`, `SubscribeToTask`. Map A2A task/context to our Task; `input-required` →
    chat prompt; auth header from settings/credential store. Eve specifics: one task at a time
    per context, task = one turn, artifacts whole at completion, coarse status/tool updates,
    no push/extended card/gRPC.
  - eve.dev: primary test target through its A2A channel (`POST /eve/v1/a2a`). eve's native
    remote sessions (`/eve/v1/session`) are out of scope unless fine-grained streaming needed.
  - OpenCode has no native A2A (open feature request anomalyco/opencode#62903); optional
    A2A facade for external callers later, not needed internally.

### Room profiles and policy (domain-agnostic core)

Agent_ is not code-only. Code, marketing, research, content, system management and
other uses are **room profiles/templates**, not core room types. The orchestrator
never branches on `code` or `marketing`; it enforces the policy a room profile
declares.

A Room is always the same generic shape: participants, brief/instructions, task
graph, inboxes, messages/artifacts, event log, workspace bindings, tool/connector
grants, approval policy and budgets. A **RoomProfile** is declarative config:
- instructions/brief template and optional role presets;
- `workspace` policy (provider, shared vs per-participant, seed/source, location);
- tool/connector grants and optional execution-target grants;
- approval policy, budgets and risk limits;
- optional artifact kinds/metadata.

A room snapshots its profile at creation so later profile edits do not silently
change permissions. A task or participant may narrow the room's workspace policy
but not widen its grants. Profiles only grant subsets of host/global/account
permissions. Built-in profiles (initially a code-oriented default) are presets,
not special cases in core.

Core extension seams stay generic:

| Seam | Responsibility |
|---|---|
| `RuntimeAdapter` | Agent harness (OpenCode, Codex, Claude, ACP, A2A, fake) |
| `WorkspaceProvider` | Where working files live (shared, isolated, worktree, none, container, remote) |
| Tool/connector | How actions happen (browser, terminal, git, ad/CMS/analytics, host maintenance) |
| `ExecutionTarget` | Where side effects land (local machine, remote host, container, cloud account/service) |
| Artifact | What gets handed off (text, file ref, data/JSON/CSV, diff, report, media) |

Tools/connectors declare capability scopes and risk classes (`read`, `draft`,
`mutate`, `spend`, `destructive`) independent of domain. Approval policy maps risk
classes to requirements; host/global policy is the upper bound.

### Project folder, workspace and execution target boundaries

**Project folder = durable physical storage and user-facing organisation.** It
remains normal files on disk (repo, briefs, brand assets, source data, scripts,
exports) usable outside Agent_; rooms, tasks, approvals and artifact references
live in the app database. Do not create a competing content store.

**Workspace = in-progress working set derived from the project or a template.**
Agents work in workspaces; approved outputs are promoted to the project folder and
recorded as artifacts (path + hash). Deleting or archiving a workspace must never
delete canonical project files. No-project/legacy sessions keep app-managed
workspace folders.

**ExecutionTarget = where side effects land** (local machine, remote host,
container, cloud account/service), separate from `WorkspaceRef`. System-management
rooms keep plans/scripts/inventory/receipts in a shared workspace and target the
machine through a host action broker; marketing rooms act on external campaign/CMS
accounts through connectors. Targets and connectors need scoped grants, approvals
bound to target + plan hash, resource locks/idempotency, limits
(bytes/spend/count/time), audit receipts, protected paths/resources and
read-only/dry-run defaults. Cancellation stops pending steps; irreversible actions
need explicit approval and compensation where possible.

Default workspace policy matrix (overridable per room/task within profile grants):

| Work | Project folder holds | Default workspace | Side-effect target |
|---|---|---|---|
| Code repo | Primary git checkout | Per-participant git worktree + branch | Workspace files; host tools for terminal/git |
| Marketing/content | Brief, brand, source assets, final exports | Shared room workspace with per-task subfolders; isolated when scripts/edits need separation | Ad/CMS/social connectors via host tools |
| Research | Sources, notes, final reports | Shared notes or isolated scratch | Optional browser/connectors |
| System management | Runbooks, scripts, plans, receipts | Shared room workspace for plan/audit | Local/remote/container target via action broker |
| Remote/A2A | Referenced inputs/outputs | None/remote | Remote participant/connector |

**Paradev-inspired code worktree model (minimum to borrow):** one workspace/task =
own worktree + branch from a resolved base/default ref; worktree paths outside the
primary checkout under a project/app worktrees root with path-traversal guards;
reuse/adopt an existing worktree or workspace on branch collision; record the base
ref; roll back failed creation. Defer sparse checkout, setup/teardown scripts and
archive retention until needed.

## 4. Slices

Each slice is its own small change set on the experimental branch; run the anti-slop gates
before committing (`pnpm gates` / run-gates once per change set), add exports/docs as
required by the kit, and keep `OpenCodePort` behaviour stable.

### Slice 0 — Contract, store, fake adapter (foundation)

Deliverables:
- `src/shared/harness/` types (capabilities, events, receipts, Task/Message/Artifact) and
  `src/main/harness/` skeleton: registry, orchestrator types, session/event/task store
  (reuse existing SQLite/JSON patterns; new userData file, not existing chats DB).
- In-memory fake adapter implementing steer/queue/approval/resume and a scripted event stream.
- Delegation task-graph core: create child task, deliver result to parent inbox, cancel cascade,
  depth/cycle checks; unit tests (Vitest).
- No renderer changes, no existing files modified except composition wiring behind a flag.

Acceptance:
- Fake sessions run a turn, emit normalized events, approval round-trip, cancel cascade,
  resume restores a session; all unit tests green; `pnpm gates` green.
- Existing app unaffected when feature flag off.

### Slice 1 — Peer-room orchestrator + OpenCode as a peer + delegate tool

Deliverables:
- Room/participant/inbox model persisted; participant kinds include existing OpenCode agent
  adapter (wrap `OpenCodePort`; no changes to legacy chats).
- Generic Room/Profile/Policy snapshot persisted from day one (workspace policy,
  tool/connector grants, approval policy, budgets); code/marketing/system are profiles,
  not core room types.
- Minimal workspace binding for peer participants: record `WorkspaceRef` and policy
  (`shared`, `isolated`, `worktree`, `none`) while keeping the project folder canonical;
  full provider/worktree lifecycle can land in Slice 7 without changing Room shape.
- `delegate` host tool implemented over the existing client-MCP bridge for OpenCode
  participants (toolbox/schedule bridge patterns).
- Orchestrator: routing by handle, busy-input steer/queue per capability, task states,
  artifacts, transcript events; minimal IPC handlers + renderer room view behind flag
  (new chat creates a peer room; legacy chats remain native).
- `@surface`/UI contract as needed for a new view/panel; follow `docs/UI.md`.

Acceptance:
- Two fake harnesses plus one OpenCode participant can collaborate in a local peer room:
  human @mentions, A delegates to B, result returns as artifact/message.
- Room model stores a generic profile/policy snapshot and does not encode code or
  marketing as core room types; legacy chats remain in the project folder.
- Existing OpenCode chats/rosters/teams/schedules unchanged (regression tests).
- Gates green.

#### Slice 1 implementation notes (experimental branch)

- **Shared contracts:** `src/shared/harness/room-policy.ts` (generic profile,
  workspace/approval/budget/tool-grant policy), `room.ts` (Room, participants,
  transcript events, snapshots, delegate request/result), `profiles.ts` (built-in
  code/content presets as data, not core room types), `room-contracts.ts` (IPC
  validation). Profiles are snapshotted at room creation and custom profiles are
  accepted by the registry; the core never branches on a room type.
- **Persistence:** `RoomStore` shares the `harness-orchestrator.db` SQLite
  connection with `HarnessStore` rather than growing the latter past its method
  budget. Rooms, room transcript events and messages persist across reopen; a
  room-changed listener drives live renderer refresh.
- **Workspace binding:** `RoomRegistry` + `workspace-binding.ts` bind
  `WorkspaceRef` for shared/isolated/worktree/none (plus project-local shared).
  Slice 1 creates/reserves app-managed folders under `harness-workspaces/` and
  never deletes or writes canonical project files. Git worktree materialisation,
  seeding, setup/teardown and cleanup remain Slice 7 work behind the same shape.
- **OpenCode adapter:** `OpenCodeRuntimeAdapter` wraps the existing
  `OpenCodePort` (create/reattach, prompt queue/steer, interrupt/clear inbox,
  permission replies, event normalization to turn/tool/approval/usage events).
  Legacy `ChatRunner`, chats, rosters, teams, schedules and project-folder chat
  behaviour are untouched.
- **Peer-room orchestrator:** `RuntimePool` owns live participant sessions and
  capability-gated busy steer/queue; `RoomTaskService` + support/queue/turn
  modules own handle routing, task graph/artifacts, room-scoped inbox wakeups,
  approval responses, cancel cascades, wait/timeout and transcript events;
  `postMessage` returns accepted tasks plus failed handles so retries target
  only undelivered work. Inbox entries stay unread until their runtime accepts
  them, only the head task prompt is dispatched per participant (queued tasks
  advance after completion/cancellation), cancelling a child wakes an open
  delegating parent, runtime turns bind to the input that opened them so extra
  queued wakeups cannot settle later tasks, and the room owner handle is
  reserved from participants.
  `DelegateBridge` exposes
  the `delegate` host tool over the existing client-MCP directory bridge; it is
  only created when the flag is on and late-binds to the orchestrator.
- **IPC + UI:** `rooms:*` handlers validate with zod (built-in profile presets
  plus room/participant metadata and message parts; custom profiles stay
  registry-level) and refuse when disabled;
  `Bootstrap.harnessOrchestrator` gates a minimal `rooms` module/view (built-in
  labels, policy summary, participant/task/transcript view, create dialog,
  composer, live refresh). Legacy chats remain native; the module is hidden and
  no room calls run while the flag is off.
- **Tests:** room store/registry/workspace policy, OpenCode adapter with mocked
  port, delegate tool/bridge, and orchestrator flows (human mention -> A
  delegates B -> artifact/message result, busy steer/queue capability gating,
  cancel cascade, validation) plus the existing legacy suite as regression.

### Slice 2 — Codex native adapter (next harness)

Spike first (1–2 days): choose `@openai/codex-sdk` (0.180.0) vs thin `codex app-server`
JSON-RPC; verify installed Codex login/subscription works without API keys; inspect
`codex app-server` methods for thread/start|resume, turn/start, turn/steer, interrupt,
approvals, models.

#### Slice 2 spike findings (2026-12-31)

- **Local install/auth:** Codex CLI `0.149.1` is installed via npm at the Windows npm
  prefix (`codex` shims plus the packaged `codex.exe`); `codex login status` reports
  `Logged in using ChatGPT`, and `codex doctor` confirms File auth mode `chatgpt`,
  stored ChatGPT tokens, no API key, and a reachable ChatGPT inference endpoint.
  No `OPENAI_API_KEY` is needed.
- **SDK vs app-server:** `@openai/codex-sdk@0.180.0` is a thin wrapper that spawns
  `codex exec --experimental-json` **per turn** and depends on `@openai/codex@0.180.0`.
  It offers buffered/streamed turns, thread resume by id, abort signal, config
  overrides, and input images, but no persistent process, no `turn/steer`, no
  interactive approval round-trip (`item/commandExecution/requestApproval`),
  no dynamic client tools (`item/tool/call`), and no model catalog. It does not fit
  the peer-room runtime contract.
- **Chosen transport:** raw `codex app-server` JSON-RPC over stdio. `initialize`
  must declare `capabilities.experimentalApi: true` for `thread/start.dynamicTools`;
  protocol types/schemas can be inspected with
  `codex app-server generate-ts --experimental --out <dir>` and
  `generate-json-schema --experimental --out <dir>` (many generated files; do not
  vendor the tree in the app).
- **Verified live on 0.149.1:** `initialize`, `account/read` (`chatgpt`, Plus),
  `model/list` (`gpt-5.6-luna` default), `thread/start` with `cwd`, `approvalPolicy`,
  `sandbox`, `ephemeral`, and `dynamicTools`; `turn/start` streaming
  `item/agentMessage/delta` and completing with `item/completed` + `turn/completed`;
  `item/tool/call` server request for a dynamic `echo` tool round-trip;
  `turn/steer` with `expectedTurnId` steering an active turn to `STEERED`;
  `turn/interrupt` producing `turn/completed` with status `interrupted`; and
  persistent `thread/resume` after a completed turn plus `thread/delete` cleanup
  (a thread started without a turn has no rollout yet to resume).
- **Protocol surface for the adapter:** requests include `thread/start`,
  `thread/resume`, `thread/delete`, `thread/list`, `thread/read`, `turn/start`,
  `turn/steer`, `turn/interrupt`, `model/list`, `account/read`,
  `account/rateLimits/read`; server requests include
  `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`,
  `item/tool/requestUserInput`, `item/permissions/requestApproval`,
  `item/tool/call`; notifications include `thread/started`, `thread/status/changed`,
  `turn/started`, `item/started|completed`, agent/reasoning deltas,
  `turn/plan/updated`, `turn/diff/updated`, `turn/completed`, and token usage.
- **Version risk:** local CLI is `0.149.1`; latest is `0.180.0` (both SDK and CLI).
  The adapter should probe the CLI version and use a minimal tolerant JSON-RPC
  client over the subset above rather than committing the generated bindings.

Deliverables:
- `codex-native` adapter: probe and launch across Windows, macOS and Linux (PATH + platform
  install locations: Windows app bundle, macOS app bundle/Homebrew, Linux user paths),
  stream normalized events, steer, approvals, cancel/interrupt, resume by thread id, model
  catalog, reasoning/fast settings; cross-platform process-tree cleanup (Windows tree kill,
  POSIX process groups).
- Expose `delegate` (host tool/MCP) to Codex sessions.
- Peer room can hold OpenCode + Codex + fake participants; capability-gated UI.
- Tests: normalizer/unit tests; integration test with installed Codex behind an env gate;
  process-cleanup tests.

Acceptance:
- In a local peer room an OpenCode participant delegates to Codex; Codex edits in its
  workspace and returns an artifact; reload resumes Codex thread; killing the app leaves no
  child processes on Windows, macOS or Linux; Codex uses existing login (no OPENAI_API_KEY
  required).
- `pnpm gates` green.

#### Slice 2 implementation notes (2026-12-31)

- **Transport modules:** `codex-locate.ts` discovers the CLI on PATH plus Windows npm/pnpm/
  app locations and macOS Homebrew/app + Linux user paths, resolving Windows npm `.cmd`
  shims to the packaged `codex.js`; `codex-probe.ts` probes version, reads the npm latest
  release and runs `codex update`; `codex-app-server.ts` is a minimal JSONL JSON-RPC client
  with request timeouts, server-request dispatch, stderr tails and dispose; `process-tree.ts`
  kills the tree with `taskkill /T /F` on Windows and detached process group SIGTERM→SIGKILL
  on POSIX.
- **Adapter:** `codex-adapter.ts` (`id: 'codex'`) + `codex-runtime-session.ts` spawn one
  app-server per peer-room session (thread). It negotiates `experimentalApi`, starts a
  persistent thread (`ephemeral: false`) or resumes by persisted thread id (falling back
  to a fresh thread only when the rollout is unavailable), streams normalized events via
  `codex-event-map.ts` (text/reasoning deltas, tool calls/results, approvals, questions,
  plan, diff, usage, compaction, errors), and supports steer (`turn/steer` with
  `expectedTurnId`), local queueing while busy, interrupt/cancel (`turn/interrupt`),
  approvals/questions (`codex-request-broker.ts`), model/reasoning/fast settings
  (`serviceTier: 'priority'`), and a `delegate` dynamic tool routed through the room
  orchestrator. The dynamic tool spec is only available on `thread/start` in app-server
  0.180 (resumed threads do not accept `dynamicTools`); resumed threads keep their history
  and approvals/questions but need a fresh Codex participant to receive the `delegate` tool.
- **Updater:** `shared/harness.ts` adds `codex`, `CODEX_MIN_VERSION`, install copy and
  `HarnessProbeResult`; `harness-controller.ts` + `service.ts` keep independent status,
  latest-version cache, refresh locking and explicit upgrade per harness; `codex-probe.ts`
  runs `codex update` (which invokes the user's install method, npm on the dev machine).
  The local CLI was explicitly updated from 0.149.1 to 0.180.0 and re-verified live.
- **Wiring:** foundation registers `codex` beside `fake`/`opencode`; composition passes the
  late-bound delegate port; `RuntimePool` forwards participant `metadata` reasoning/fast
  settings; IPC/preload expose optional harness ids for refresh/upgrade, room adapter
  capabilities/models and `rooms:respond`; `app` quit waits for `orchestrator.close()` so
  Codex process trees are terminated before exit.
- **UI:** Settings > Harnesses shows OpenCode and Codex sections with independent
  refresh/upgrade; room creation loads adapters/capabilities from `rooms:adapters` and
  gates adapter/model/reasoning/fast fields; participant lists show harness/model labels.
- **Tests:** unit tests cover locate/probe/process-tree/app-server/event-map/request-broker/
  session/adapter/updater/rooms; a live Codex smoke test is env-gated on
  `AGENT_CODEX_INTEGRATION=1` and the default suite makes no network/model calls.

### Slice 3 — Claude native adapter (optional Claude Code binary)

Spike first (1–2 days): verify `@anthropic-ai/claude-agent-sdk` in Electron main on
Windows, macOS and Linux (0.3.x; bundles or points at Claude Code 2.1.x), streaming
input/output, `canUseTool`/`AskUserQuestion` approval round-trip, `interrupt()`,
resume/fork, in-process SDK MCP tools, and cross-platform process cleanup. Confirm
binary strategy per OS/arch: detect a user-installed `claude` first (PATH + platform
install locations: Windows `.local/bin`/npm/app install, macOS `~/.local/bin`,
Homebrew and app bundle, Linux `~/.local/bin`, distro and npm paths); an app-managed
download is optional and never part of the default build.

#### Slice 3 spike findings (2026-12-31)

- **Local install/auth:** Claude Code CLI `2.1.358 (Claude Code)` is installed natively
  on Windows at `%USERPROFILE%\.local\bin\claude.exe` (on PATH, auto-updates enabled).
  `claude auth status` reports JSON (`loggedIn`, `authMethod`, `apiProvider`,
  `subscriptionType`, `email`, `loginExpiresAt`, `apiKeySource`); with a fake
  `ANTHROPIC_API_KEY` it reports `loggedIn: true`, `authMethod: "api_key"`,
  `apiKeySource: "ANTHROPIC_API_KEY"`. `claude update` checks/installs updates and is
  the explicit update action; npm registry latest for `@anthropic-ai/claude-code` is
  `2.1.358`. No Claude.ai login or credential storage inside Agent_.
- **SDK/binary strategy:** `@anthropic-ai/claude-agent-sdk@0.3.358` matches the CLI
  line; its `query({ prompt, options })` accepts an async iterable of `SDKUserMessage`
  for multi-turn streaming input, `includePartialMessages` for token deltas,
  `forwardSubagentText`, `canUseTool`, `onUserDialog`/`supportedDialogKinds`, `resume`,
  `forkSession`, `sessionId`, `model`, `effort`, `pathToClaudeCodeExecutable`,
  `spawnClaudeCodeProcess`. The optional platform package
  (`@anthropic-ai/claude-agent-sdk-win32-x64`, ~313 MB `claude.exe`) is NOT needed when
  `pathToClaudeCodeExecutable` points at the user's preinstalled CLI; exclude optional
  platform packages from the default build and pass the detected/manual binary path.
- **Verified live against 2.1.358 (Windows, Pro subscription):** streaming turns with
  partial `stream_event` text deltas; `initializationResult()` resolves before any
  prompt (`models`, `account`, `capabilities`, `pid`); `supportedModels()` returns 15
  models with `supportedEffortLevels` and `supportsFastMode`; multi-turn streaming input
  in one process; `canUseTool` allow/deny (deny returns error `tool_result` and populates
  `permission_denials`); `interrupt()` while a tool is running or an approval is pending
  aborts `canUseTool`'s `AbortSignal` immediately, returns `{ still_queued }`, settles
  the turn as `error_during_execution`, and the session keeps working afterwards;
  `resume` preserves the session id and history; `resume` + `forkSession` creates a new
  session id while preserving history; passing a fresh UUID as `sessionId` is honored
  and survives resume (so the native ref is known at open); an in-process SDK MCP
  server (`createSdkMcpServer`/`tool()`) connects as `source: "sdk"`, appears as
  `mcp__<server>__<tool>`, passes through `canUseTool` and round-trips its result;
  `q.close()` leaves no lingering `claude.exe` stream-json processes.
- **AskUserQuestion:** surfaces through `canUseTool` with `toolName:
  "AskUserQuestion"` and input `{ questions: [{ question, header, options:
  [{ label, description }], multiSelect }] }`. The host answers by allowing with
  `updatedInput: { questions, answers: { [questionText]: chosenLabel } }`; without
  answers the tool result is "The user did not answer the questions." Optional
  `annotations: { [question]: { unanswered } }` is supported by the CLI capability
  `ask_user_question_unanswered_v1`. `onUserDialog` was not invoked for
  AskUserQuestion when `canUseTool` was present; no dialog kinds need declaring to
  handle clarifying questions.
- **Busy input semantics:** plain streaming-input push while a turn is running folds
  the message into the in-flight turn (one result, `num_turns` increments); the CLI does
  not emit a separate `turn.started`/`turn.ended`. `priority: 'now'` splits into an
  empty first result then a new turn, so the adapter will manage `queue` locally and
  send `steer` as a plain fold-in push.
- **Turn boundaries:** the SDK emits `system/init` per turn/startup and `result` per
  turn; there is no explicit `turn.started` message. The adapter assigns turn ids when
  it pushes a prompt and closes them on `result` (`success` → completed,
  `error_during_execution` after interrupt/cancel → interrupted/canceled, otherwise
  failed with `errors`).
- **Electron main:** `@anthropic-ai/claude-agent-sdk` is ESM-only; load it with a
  dynamic `import()` from main (externalize the dependency), keep `zod` from the app
  for `tool()` schemas, and avoid bundling the optional platform package.

Deliverables:
- `claude-native` adapter over `@anthropic-ai/claude-agent-sdk` and `query()` with
  streaming input, `includePartialMessages`, `forwardSubagentText` and `canUseTool`:
  probe/version/auth status, capability flags, stream normalized events
  (text/reasoning/tool/result/usage/compaction/rate-limit/subagent), steer/queue,
  `interrupt()`, approvals and clarifying questions, resume by native session ID,
  fork, and capability-gated model/effort/permission-mode controls.
- Optional Claude binary handling across Windows, macOS and Linux (x64 and arm64):
  detect preinstalled Claude Code per platform and show version, auth state and
  availability in Settings; allow a manual executable path; provide an explicit
  optional install/update action only if the spike supports it cleanly. Any managed
  download must select the matching OS/arch package (`win32-x64/arm64`,
  `darwin-x64/arm64`, `linux-x64/arm64`, `linux-x64/arm64-musl`) and account for
  per-OS signing/notarization/package constraints. Do not ship
  `@anthropic-ai/claude-agent-sdk-*` native binaries in the default installer or
  auto-download them; set `pathToClaudeCodeExecutable` to the chosen binary and
  report unavailable when none exists or the OS/arch is unsupported.
- Host tools (`delegate`, A2UI, browser, toolbox, schedules) exposed through an
  in-process SDK MCP server (`createSdkMcpServer` / `tool()`) over a shared
  transport-agnostic tool registry, reusing the existing bridge handlers.
- Auth guardrails: no Claude.ai login inside Agent_ and no credential collection or
  intermediation. Accept a user-authenticated Claude Code binary, API key or
  supported cloud provider (Bedrock / Vertex / Foundry); surface unauthenticated
  status as an actionable state, not a failed session.
- Peer room can hold OpenCode + Codex + Claude + fake participants; UI shows harness
  badges, approvals, questions, model/effort controls and capability gaps.
- Tests: normalizer/unit tests; per-OS path discovery tests; integration test with a
  preinstalled Claude Code behind an env gate; process-cleanup tests; host MCP tool
  round-trip; absent-binary and unauthenticated probe tests.

Acceptance:
- With a user-preinstalled or explicitly installed Claude Code on Windows, macOS or
  Linux, a peer room adds a Claude participant alongside OpenCode or Codex; it streams
  text and tools, routes an approval and an `AskUserQuestion` through Agent_ UI, calls a
  host MCP tool, interrupts, and resumes after reload; killing the app leaves no child
  processes on any of the three platforms.
- With no Claude binary installed on any platform, the app works normally, unchanged in
  installer size, and Settings shows Claude as unavailable with the optional install/path
  path for that OS and architecture.
- Claude uses only the auth chosen by the user; no Claude.ai login or credentials are
  hosted by Agent_.
- `pnpm gates` green.

#### Slice 3 implementation notes (2026-12-31)

- **SDK and binary strategy:** `@anthropic-ai/claude-agent-sdk@0.3.358` is an exact
  dependency loaded lazily with dynamic `import()` from `claude-sdk.ts`; the optional
  platform packages (`@anthropic-ai/claude-agent-sdk-*`) are ignored in
  `pnpm-workspace.yaml` and excluded in `electron-builder.yml`. `claude-locate.ts`
  detects a preinstalled `claude` (PATH plus platform install dirs; Windows `.cmd`/`.bat`
  npm shims resolve to the sibling `node_modules/@anthropic-ai/claude-code/cli.js` when
  present, otherwise shell launch), and a manual `claudePath` override in Settings wins.
  No Claude Code binary is bundled or downloaded by Agent_.
- **Probe and updater:** `claude-probe.ts` runs `claude --version` and
  `claude auth status` (parses `loggedIn`, `authMethod`, `apiProvider`,
  `subscriptionType`/`planTier`, `email`, `loginExpiresAt`, `apiKeySource`; a non-first-party
  provider counts as authenticated), reads the latest npm version for
  `@anthropic-ai/claude-code`, and runs the explicit `claude update` action. `claude` is
  registered in `HarnessService`/controller with independent version/health, path and auth
  fields, refresh cache/lock and upgrade; `CLAUDE_MIN_VERSION` is `2.1.327`.
- **Adapter and session:** `claude-adapter.ts` (`id: 'claude'`) exposes capabilities
  (steer/queue/approvals/questions/resume/modelSelection/reasoningEffort/fastMode/fork,
  modes `default`/`acceptEdits`/`plan`, streaming `token`, sandbox `host`), probe, a cached
  model catalog from `initializationResult().models` (mapping `supportedEffortLevels` to
  `reasoningEfforts` and `supportsFastMode`), and opens `claude-runtime-session.ts` over one
  SDK `query()` per session with streaming input, `includePartialMessages`,
  `forwardSubagentText`, `settingSources: []`, and `mcpServersDelivery`/`settingsDelivery:
  'initialize'`. It normalizes permission modes, filters model/effort, maps fast mode to
  `settings.fastMode`, queues input locally while busy and folds `steer` into the in-flight
  push, supports interrupt/cancel (`query.interrupt()` plus canceling pending broker
  requests; `error_during_execution` settles as interrupted/canceled), approvals and
  `AskUserQuestion` through `claude-request-broker.ts` (SDK host MCP tools are trusted and
  auto-allowed; question answers are keyed by question text; cancellation denies), resume
  by `nativeRef` (a fresh UUID is passed as the CLI `sessionId`, so the native ref is known
  at open and survives resume), and `fork()` (resume + `forkSession` + new session id).
  `claude-process.ts` spawns into a process group/tree and routes kill/abort through
  `terminateProcessTree`; `close()` ends input, closes the query and waits for the consumer.
- **Event mapper:** `claude-event-map.ts` normalizes stream text/thinking deltas, assistant
  fallback text/tool_use (Agent/Task subagent start), user `tool_result`/subagent end,
  `tool_progress`, `rate_limit_event` (`rate.limit`), `compact_boundary` (`compaction`),
  `permission_denied` diagnostics, and result usage/error/fallback text. `shared/harness/
  events.ts` adds `rate.limit`, `subagent.started`, `subagent.ended` and optional
  `parentCallId`.
- **Host tools:** `host-tools.ts` (`HostToolRegistry`) and `bridges.ts` expose the existing
  browser, MCP, toolbox, schedules, A2UI and room `delegate` bridges as lazy named tool
  sources; `claude-host-tools.ts` converts JSON-schema tool inputs to Zod shapes and wraps
  each bridge handler as an in-process SDK MCP tool (`createSdkMcpServer` per source,
  `alwaysLoad: true`), reusing the OpenCode bridge handlers.
- **Wiring and IPC:** the foundation registers `claude` beside `fake`/`codex`; composition
  passes `bridges.hostTools` to the orchestrator and to Claude locate; IPC/preload add
  `harness:setClaudePath` (`window.api.setClaudePath({ path })`, relative paths rejected,
  `null` clears) returning a refreshed snapshot; `shared/harness.ts` adds `claude`,
  `CLAUDE_MIN_VERSION`, install/login constants, `HarnessAuthStatus`, path/auth probe
  fields, `HarnessSnapshot.claude` and `setClaudePathInputSchema`; `runtime.ts` adds
  `RuntimeModel.supportsFastMode` and optional `RuntimeSession.fork?()`.
- **UI:** rooms render a `Needs your response` section (`room-interactions.tsx` +
  `room-interactions-model.ts`) deriving pending approvals/questions from the room event
  stream and answering through `rooms-store.respond` → `window.api.respondRoom`; room
  creation adds a permission-mode select when an adapter advertises more than one mode,
  the Claude adapter label and `supportsFastMode` fast-mode gating; Settings > Harnesses
  adds a Claude section with version/update, authentication status, detected/manual path
  save/clear, install/login guidance and the no-hosted-login/no-bundled-binary note; the
  harness store tracks per-harness actions/errors including `setPath` and `claude`.
- **Tests:** unit tests cover locate/probe/event-map/request-broker/process/host-tools/
  runtime-session/adapter, harness service/controller/IPC/settings/shared, and renderer
  room interactions, rooms store response flow, mode/fast-mode options, harness store and
  Settings. A live smoke test is env-gated on `AGENT_CLAUDE_INTEGRATION=1`
  (`claude-integration.test.ts`: probe/models/streaming tool turn, approval +
  AskUserQuestion, host `delegate` round-trip, resume, fork, interrupt/continue and spawned
  CLI process cleanup). The default suite makes no network/model calls.

### Slice 4 — Minimal ACP client adapter

Deliverables:
- `acp` adapter using `@agentclientprotocol/sdk` (2.16.x): stdio launch profiles
  (command/args/env), `initialize` capability negotiation, `session/new`, optional
  `session/load|resume|list|close`, `session/prompt`, `session/cancel`, `session/update` →
  normalized events, `session/request_permission` → approval flow; optional client methods
  `fs/read_text_file`, `fs/write_text_file` (scoped to session workspace), later terminal
  methods; capability-gated `session/set_mode` + `session/set_config_option` (model/reasoning);
  busy input queues (no portable steer).
- Profile registry (user-configurable, cross-platform launch/path handling for Windows,
  macOS and Linux) + fixture ACP server in tests; one real ACP agent smoke test (e.g.
  installed Cursor/Grok/Agy) behind env gate.
- `delegate` for ACP agents via host MCP/stdio bridge.

Acceptance:
- A real ACP agent participates in a peer room alongside OpenCode or Codex; permission
  request surfaces in the same approval UI; capabilities hide unsupported controls.
- Gates green.

#### Slice 4 implementation notes (2026-12-31)

- **Spike and SDK:** verified `@agentclientprotocol/sdk@2.16.1` against the installed
  Antigravity CLI v1.5.20 (`agy` at `~/.gemini/bin/agy.exe`, launched as
  `agy acp --disable-telemetry`). `agy acp` negotiates protocol v1, advertises
  `sessionCapabilities` (`load`, `resume`, `close`, `list`), modes
  `default`/`plan`, `configOptions` for model and thought level, legacy
  `models.availableModels`, `usage_update` context usage and permission requests for
  shell/tool calls. It does not advertise `session/steer`; prompt responses carry a
  `usage` extension that the SDK schema strips from top-level keys, so usage is read
  from both top-level and `_meta.usage` and the fixture emits it under `_meta`.
- **Profiles and registry:** `shared/harness/acp.ts` defines `acpProfileSchema` /
  `acpProfilesSchema` (trimmed name 1–80, lowercase slug id 1–32, command 1–1024,
  up to 32 args of 500 chars, up to 64 env vars with shell identifier names and
  4096-char values, max 20 profiles) plus `acpAdapterId`/`acpProfileIdFromAdapterId`.
  Settings store `acpProfiles?: AcpProfile[]`; absent means discovery,
  `[]` means no profiles. `acp-profiles.ts` detects `agy` on PATH and in platform
  install dirs, resolves commands (PATH search, Windows `PATHEXT` suffixes, `~`
  expansion, relative paths against cwd) and merges env. Each profile registers its
  own room adapter `acp:<profileId>` with `name = profile.name`; `roomAdapterLabel`
  falls back to `ACP · {id}` for ACP ids. `AcpProfileAdapters` in composition syncs
  the registry from settings, and `rooms:adapters` refreshes before listing.
  `harness:getAcpProfiles` / `harness:setAcpProfiles` (preload/API mirrored) expose
  the effective and saved lists; Settings > Harnesses adds an inline ACP profiles
  editor (JSON args/env fields, full-list save with validation and pending lock).
  Like the existing Claude harness settings, the profile editor is available
  whenever Settings is open, independent of the rooms flag; the flag gates the
  room runtime itself, and `setAcpProfiles` queues the registry update behind any
  in-flight refresh so stale reads cannot overwrite a saved list.
- **Adapter and capabilities:** `acp-adapter.ts` (`AcpRuntimeAdapter`) probes via a
  cached discovery handshake (`initialize` + `session/new` in a temp cwd, 5 minute
  TTL) to derive `RuntimeCapabilities` and the model catalog from advertised modes,
  standard `configOptions` (category `model`/`thought_level`/`mode`) with legacy
  `models` as model fallback. ACP advertises `steer: false`, `queue: true`,
  `approvals: true`, `questions: false`, `resume` from `loadSession`/resume caps,
  capability-gated `modelSelection`/`reasoningEffort`/`modes`, `streaming: 'token'`
  and `sandbox: 'host'`; discovery failures fall back to conservative capabilities.
- **Session lifecycle:** `acp-transport.ts` launches the resolved command over stdio
  (shared `cli-launch.ts` handles Windows `.cmd`/`.bat` shims for ACP and Claude) and
  wires the SDK NDJSON stream. `acp-session-open.ts` performs `initialize`,
  tries `session/resume` then `session/load` for a saved `nativeRef` (suppressing
  replayed updates across both attempts, falling back to `session/new` only when
  both restore paths fail or are unsupported),
  captures modes/config options and applies requested mode/model/reasoning through
  capability-gated `session/set_mode` / `session/set_config_option`.
  `acp-session-lifecycle.ts` runs `session/prompt`, queues busy input (no portable
  steer), maps `interrupt()` to `session/cancel` keeping the queue and `cancel()` to
  `session/cancel` dropping it, rejects stale/unknown approvals, sends optional
  `session/close` and tears down the transport and host bridge; an unexpected agent
  exit fails the active turn and ends the event stream.
- **Events, approvals and files:** `acp-event-map.ts` normalizes message/thought
  chunks, plan updates, tool call/update (diff/content/terminal/session summaries),
  `usage_update` (with `contextUsed`/`contextSize` added to the shared usage event),
  notices/diagnostics and turn state; `acp-request-broker.ts` turns
  `session/request_permission` into approval events and maps allow/deny answers to
  advertised option kinds, settling cancelled requests on cancel/exit.
  `acp-workspace-fs.ts` implements `fs/read_text_file` and `fs/write_text_file`
  scoped to the session workspace via `realpath` containment checks (rejecting
  relative/outside paths and symlink escapes, creating missing parent dirs below the
  root, supporting line/limit windows with a 5 MiB cap).
- **Host tools and delegate:** `acp-host-bridge.ts` starts a loopback HTTP endpoint
  with a per-session bearer token and `HostToolRegistry` dispatch; the generated
  stdio MCP bridge script (`acp-host-bridge-script.ts`) is launched by the agent via
  `ELECTRON_RUN_AS_NODE=1` and forwards `tools/list`/`tools/call` to the loopback
  endpoint as the `agent_host` MCP server. Tool handlers receive the runtime session
  id so `delegate` resolves the room participant. `toMcpToolResult` moved to
  `host-tools.ts` (re-exported by `claude-host-tools.ts`). Live `agy` auto-asks
  permission for the delegate MCP tool call, which surfaces through the normal
  approval flow.
- **Tests and UI:** `acp-fixture-server.mjs` (plus `acp-fixture-store.mjs`,
  `acp-fixture-mcp.mjs`, `acp-fixture-scenarios.mjs`) is an offline ACP v1 fixture
  covering initialize, new/load/resume/list/close, mode/config options,
  approve/deny permission prompts, workspace fs read/write, host MCP delegate,
  resume state, cancel, queueing, usage/plan/notice updates and legacy models.
  Unit tests cover profiles/schema, config/capabilities, event mapping, request
  broker, workspace fs, host bridge, adapter registry and runtime session; the
  fixture smoke suite exercises the adapter end to end. `acp-integration.test.ts`
  is env-gated on `AGENT_ACP_INTEGRATION=1` and covers live `agy` probe/models/turn,
  permission approval, native-ref resume, and host `delegate` over the stdio MCP
  bridge. The default suite makes no network or model calls. The renderer adds the
  ACP profiles editor under Settings > Harnesses and ACP adapter/participant labels
  in rooms.

### Slice 5 — Remote participants (OpenCode server + A2A client)

Deliverables:
- Remote OpenCode: adapter config with `baseUrl` + auth/password headers, reusing existing
  OpenCode connection/client behaviour; works as a peer participant from another machine
  (test against local `opencode serve` exposed on loopback first).
- `remote-a2a` participant using `@a2a-js/sdk` (1.3.x) JSON-RPC client:
  card fetch, SendMessage/SendStreamingMessage, GetTask, CancelTask, SubscribeToTask;
  `contextId/taskId` mapping; input-required/auth-required surfaced; auth config from settings.
- A2A client sends `A2A-Version: 1.0`; v1 only; handles coarse status updates and final
  artifacts (no token deltas). Local loopback test server doubling as eve-channel-shaped
  fixture; optional live test against a self-hosted `eve dev` agent if configured.

Acceptance:
- Peer room supports a local icon/harness plus a remote OpenCode server plus an A2A remote
  agent; delegate to A2A remote creates a task, streams status, returns artifact; input-required
  prompt can be answered; cancel works; auth headers only from credential/config store.
- Gates green.

#### Slice 5 implementation notes (2027-01-01)

- **Profiles and secrets:** `shared/harness/remote.ts` defines `RemoteProfile`
  (`kind: 'opencode' | 'a2a'`), URL/slug validation, adapter ids
  `remote-opencode:<profileId>` and `remote-a2a:<profileId>`, and the deterministic
  SecretStore keys `remote.opencode.<id>.password` / `remote.a2a.<id>.token`.
  Settings store `remoteProfiles` without credentials; URLs with embedded userinfo
  are rejected and A2A card paths must resolve on the base URL origin (protocol-relative
  or backslash paths are refused). IPC `harness:getRemoteProfiles` returns profiles
  plus credential presence flags (never values), `harness:setRemoteProfiles` replaces
  the list, syncs adapters and deletes orphaned or endpoint-changed secrets (base URL or
  A2A card path), and `harness:setRemoteProfileCredential` writes/clears one write-only
  credential then recreates the adapters so cached remote connections read it again.
- **Adapter syncing:** `main/harness/profile-adapters.ts` factors the existing
  ACP profile sync controller into a generic `ProfileAdapterSync`; ACP adapters
  reuse it and `remoteAdapters` syncs the saved remote profiles. `rooms:adapters`
  refreshes both controllers before listing room adapters.
- **Remote OpenCode:** `OpenCodeConnection` accepts a remote endpoint and skips
  local service discovery/start/stop; it connects to `baseUrl` with HTTP Basic auth
  (`opencode` user + SecretStore password) or no auth header. `createRemoteOpenCodePort`
  reuses the existing port builders, so sessions, prompts, permissions, events and
  cancel behave like the local OpenCode participant. `AGENT_OPENCODE_REMOTE_URL` +
  `AGENT_OPENCODE_REMOTE_PASSWORD` gates `remote-opencode.integration.test.ts` against
  a live loopback `opencode serve`; unit tests mock the generated client.
- **Remote A2A client:** `RemoteA2aRuntimeAdapter` discovers the card at the
  configured path with `A2A-Version: 1.0`, rejects agents without a v1 `JSONRPC`
  interface, and builds an SDK `ClientFactory` containing only the authenticated
  JSON-RPC transport (preferring `JSONRPC`) with no REST fallback or legacy v0.3
  compatibility. A bearer token is read from SecretStore before each request (card
  fetch, RPC, resubscribe, cancel) and never stored in settings or room metadata.
  Sessions map `nativeRef` to the A2A `contextId` and each turn to an A2A `taskId`,
  so input-required follow-ups carry both ids.
- **A2A turn mapping:** streaming `SendStreamingMessage` is used when the card
  advertises streaming; otherwise blocking `SendMessage` plus `GetTask` polling.
  Coarse status changes emit diagnostics (`code: 'a2a.status'`, state in `native`),
  whole final artifacts (with text chunk append folding) become one `text.delta`
  summary, and terminal states map to completed/failed/canceled turns. Stream drops
  with a known task id call `SubscribeToTask` (`resubscribeTask`) before failing.
  `input-required` emits `question.requested` or `approval.requested` from
  `metadata.a2aPending` (or a generic question prompt), `respond` sends the answer
  (or `approve`/`deny`) as the follow-up message, and a replayed provisional
  input-required event without a prompt is ignored so the follow-up stream can
  continue. `CancelTask` stops the remote task and settles the turn; responses are
  rejected while a cancellation is in flight and a follow-up already resolved by a
  response waits for it to settle; `auth-required` surfaces as a fatal
  `a2a.auth-required` error. Remote steering is unsupported; busy input queues and
  starts after the active turn ends.
- **Verification:** unit tests cover profile schemas/helpers, A2A message/state/
  artifact/prompt mapping, the adapter/session turn state machine (streaming,
  blocking polling, resubscribe, input-required questions/approvals, cancel, queue,
  status failures, auth fetch), remote OpenCode connection/adapters and IPC.
  `remote-a2a.integration.test.ts` runs a real loopback A2A server with a mixed
  local + remote peer room: secret-gated probe, delegation to the remote agent,
  status/artifact collection, question answer round trip, cancel propagation and
  orphan/endpoint credential cleanup are exercised without external network calls.

### Slice 6 — A2A server boundary (expose Agent_ agents/teams)

Deliverables:
- A2A v1.0 JSON-RPC server (`@a2a-js/sdk`) optionally enabled in Settings; `GET
  /.well-known/agent-card.json` per exposed agent/team; routes for SendMessage,
  SendStreamingMessage, GetTask, ListTasks, CancelTask, SubscribeToTask; binding of
  contextId ↔ Agent_ room/session, task ↔ turn; approvals/questions as `input-required`.
- Auth: disabled/loopback only by default; bearer token / configurable auth for LAN/remote.
- Renderer/IPC to configure exposed agents and copy card URL; docs.

Acceptance:
- External `@a2a-js/sdk` client (and a second Agent_ `remote-a2a` participant) can discover
  the card, run a task, stream status, complete with artifact, cancel; unauthenticated remote
  access refused; gates green.

#### Slice 6 implementation notes (2026-12-31)

- **SDK and transport:** `@a2a-js/sdk@1.3.0` is installed as an exact dependency. No
  Express dependency was added: `main/a2a/http.ts` is a raw `node:http` server using the
  SDK's `JsonRpcTransportHandler`, `DefaultRequestHandler`, `InMemoryTaskStore`,
  `SSE_HEADERS`, `formatSSEEvent`, `formatSSEErrorEvent`, `defaultServerCallContextBuilder`,
  `Extensions.parseServiceParameter` and `validateVersion`. Streaming uses SSE; other
  calls return JSON. Request bodies are capped at 5 MB, and content-type/parse/protocol
  failures return JSON-RPC error envelopes.
- **Routes:** per exposure `<base>/a2a/<id>/.well-known/agent-card.json` (GET) and
  `<base>/a2a/<id>` (POST, trailing slash accepted). `/.well-known/agent-card.json` is
  served at the root only when exactly one exposure is configured. Unknown exposures return
  404 with `{ error: 'Exposure not found' }`.
- **Cards and capabilities:** each card is a v1.0 `AgentCard` with one
  `supportedInterfaces` entry (`JSONRPC`, protocol `1.0`, exposure URL), one skill derived
  from the exposed agent/team, `streaming: true`, `pushNotifications: false`,
  `extendedAgentCard: false`, and text/plain default input/output modes. Push-notification
  config methods return the SDK's unsupported error; no gRPC binding is served.
- **Settings and defaults:** `shared/a2a-server.ts` defines `A2aServerSettings`
  (`enabled: false`, `mode: 'loopback'`, optional bearer token, at most 20 exposures with
  unique lowercase slug ids of 1–32 chars matching `^[a-z0-9][a-z0-9-]*$`). LAN mode requires
  a token of at least 16 characters (max 256). Settings live at `Settings.a2aServer`;
  absent means the disabled loopback default. Invalid stored blocks are isolated during
  read normalization.
- **Auth and binding:** loopback listens on `127.0.0.1`; LAN listens on `0.0.0.0` and
  advertises a non-internal IPv4, preferring RFC1918 private addresses, then any other
  non-APIPA candidate (which may be public), and finally falling back to `127.0.0.1`.
  When a token is set, every card and RPC route requires `Authorization: Bearer <token>`
  compared with `timingSafeEqual`. Tokenless loopback rejects non-loopback `Host` and
  cross-origin `Origin` headers (DNS-rebinding guard). Lifecycle `start`/`stop`/`apply`
  calls are serialized through a promise queue.
- **Exposures and rooms:** `agent` exposures map the bot to an `opencode` room participant
  with `metadata.botID` (and model when configured); `team` exposures map ordered members
  (`agent` → bot participant, `opencode` → agent-id participant) with the first participant
  as coordinator. `(exposureId, contextId, fingerprint)` binds to a persisted room with
  `metadata.a2a = { exposureId, contextId, fingerprint }`, profile `content`; lookup+create
  is single-flighted. The fingerprint hashes the resolved target identity and ordered
  participants, so retargeting an exposure or editing a team creates a distinct room while
  leaving the old room untouched. Routes and status resolve exposures live through a
  fingerprint-keyed runtime cache: a rename/team/member edit rebuilds the card and executor,
  while a deleted/missing target returns 404 for card/JSON-RPC, reports the exposure
  unavailable without URLs, and aborts the stale runtime.
- **Task mapping:** A2A tasks use the SDK task store and metadata mapping
  `{ a2a: { exposureId, roomId, roomTaskId, handle } }`. `SendMessage` posts a room task to
  the coordinator; the executor watches the room snapshot every 100 ms (the orchestrator
  exposes only `snapshot()`) and publishes coarse submitted/working/artifact/terminal
  updates. When a room approval/question appears it publishes `input-required` with an
  `a2aPending` metadata payload (including the owning participant `handle`) and keeps a
  suspended watcher polling so an answer from the Rooms UI or room completion/cancellation
  still publishes working/terminal updates (mirrored into the SDK task store) even without
  another A2A request. Pending approvals/questions are scanned across every room participant
  session in the mapped task tree; the next message on the same task is routed to the
  owning participant handle (approval text matching `^(approve|approved|allow|yes|ok|true)$`
  approves, anything else denies; question text is the answer). A follow-up with no pending
  request resyncs from the snapshot and either reconciles a terminal room task or resumes
  polling an active one; follow-ups clear `a2aPending`. `CancelTask` cancels the mapped room
  task and stops its watcher; service stop/apply rejects racing requests, aborts watchers
  and polls, awaits in-flight `execute()` calls, cancels mapped room tasks and emits canceled
  terminals for suspended tasks. Pending floors are per participant task in the root task
  tree so queued tasks do not inherit an earlier task's prompt while delegated member
  prompts are not dropped by later parent task events.
- **IPC, boot and Settings UI:** `a2a:getState` / `a2a:setSettings` (preload/API
  `getA2aState()` / `setA2aSettings({ settings })`) persist through
  `setA2aServer` and apply live; when the harness orchestrator flag is off the state
  reports `available: false` with `The experimental harness orchestrator is disabled` and
  writes reject. The service starts at boot when the orchestrator foundation exists and
  stops during app quit. Settings > Harnesses adds a flag-gated A2A server section below
  ACP profiles: enable switch, loopback/LAN mode, masked bearer token with
  generate/show-copy actions, exposure rows with target pickers and slug validation, live
  server/exposure status with copyable card and JSON-RPC URLs, and protocol-limit text.
- **Known limitations:** updates are coarse (no token deltas); the task store is
  in-memory per running server, so A2A task follow-up does not survive a service restart
  (rooms and context bindings persist); one bearer token protects all routes; approval
  parsing is text-based as above. **Security follow-up:** the shared bearer token is
  currently stored in plaintext in `settings.json` under `Settings.a2aServer.token`; moving
  it to the encrypted CredentialStore/SafeStorage (with settings/preload/UI changes) is
  deferred so this slice does not half-migrate it.
- **Tests and acceptance:** offline tests in `shared/a2a-server.test.ts`,
  `main/a2a/*.test.ts`, `main/ipc/handlers/a2a.test.ts` cover schema/settings,
  exposure resolution/fingerprints, card/HTTP/auth/streaming including early disconnect and
  loopback Host/Origin checks, lifecycle serialization and LAN address selection, room-binding
  single-flight and retargeting, participant-scoped pending attribution, suspended-watcher
  out-of-band updates, follow-up resync without pending, watcher cancel cleanup, live runtime
  rebuild/delete/abort, in-flight stop draining, executor abort/cancel/metadata cleanup, IPC,
  and an integration suite using the real `@a2a-js/sdk` client against a fake `opencode`
  runtime: card discovery, SendMessage/SendStreamingMessage, GetTask/ListTasks, CancelTask,
  approval/question `input-required` follow-ups, out-of-band room answers, team member
  approval routing, context room reuse/retargeting, token auth, and unavailable exposures.
  The second Agent_ `remote-a2a` participant in the acceptance line is intentionally deferred
  to Slice 5 (remote participants); server-side external SDK compatibility is proven now.

### Slice 7 — Sandbox and workspace providers (expansion)

Decision (2027-01-02): local desktop is worktree-only for isolation (no local
process sandbox); containers are the sandbox for server/headless execution. The
local srt work was rolled back to `53c3de6`; see
[server-container-sandbox.md](server-container-sandbox.md) for the server
container provider plan.

Deliverables (incremental; not all in one go):
- `WorkspaceRef`/sandbox seam finalised; profile-driven `WorkspacePolicy` and
  `WorkspaceProvider` backends (shared, isolated, git-worktree, none, container). The
  project folder stays canonical and approved outputs promote back as artifacts.
- Paradev-inspired minimum worktree lifecycle: worktree + branch from resolved base ref,
  outside the primary checkout, path guards, branch-collision reuse/adoption and rollback
  on failed creation; defer sparse checkout, setup/teardown scripts and archive retention.
- `ExecutionTarget` + host action broker seam for sanctioned local/remote system
  management: scoped capability grants, read-only/dry-run defaults, plan-hash approvals,
  resource locks/idempotency, limits and audit receipts, separate from `WorkspaceProvider`.
- Server/headless container provider (Docker/Podman): run ACP agents via stdio, mount/copy
  a server-owned workspace, env/credential limits; local CLI harnesses stay unsandboxed
  worktree runs and do not use containers.
- Evaluate remote JS/VM lane: only if needed, add a thin AI SDK `HarnessAgent` sandboxed lane
  (e.g. just-bash / Vercel Sandbox) as a separate adapter; not a dependency of slices 0–6.
- Optional OpenCode A2A facade (expose OpenCode server as A2A) for external orchestrators.

Acceptance:
- An ACP agent in a container completes a task against a mounted workspace with approvals
  mediated by the host; local runs unaffected; packaging/build verified on Windows, macOS
  and Linux.
- A non-code room profile (e.g. marketing or system maintenance) configures
  workspace/tool/approval policy without orchestrator special-casing; project files remain
  canonical and workspace cleanup never deletes them.

#### Slice 7a implementation notes (workspace providers + git worktree lifecycle)

- **Provider seam:** `workspace-binding.ts` resolves a `WorkspaceProvider` per policy kind
  from built-in local (`shared`/`isolated`/`clone`), git-worktree and none/remote providers,
  with optional provider overrides and a git-runner test seam. `WorkspaceRef` now records
  `baseRef`; `WorkspacePolicy` accepts an optional `baseRef` (defaults to project HEAD).
- **Local providers:** shared/isolated/clone folder creation is unchanged, including
  project-local shared returning the canonical project folder untouched.
- **Worktree provider:** per-participant rooms keep a guarded room worktrees container and
  materialise one git worktree + branch (`agent/room/<roomId>/<handle>`) per participant
  under `<workspaceRoot>/worktrees/<roomId>/<handle>`; non-per-participant rooms create one
  worktree (`agent/room/<roomId>`). Worktrees are created from the resolved base commit
  outside the primary checkout, validate room/handle path segments and workspace-root
  containment, reuse an existing branch, adopt an existing worktree already on the branch
  inside the app workspace root, refuse branches checked out elsewhere, and roll back a
  newly created branch/directory when creation fails. Concurrent binds are serialised per
  repository, rollback only removes worktrees/branches it created and fails closed if git
  state cannot be re-listed, prunable stale worktrees are pruned before reuse, and
  containment checks compare real paths.
- **Guards/tests:** `workspace-binding.test.ts` covers real worktree/branch creation, base
  ref override and invalid refs, branch reuse/adoption, outside-checkout refusal, path
  traversal and primary-checkout rejection, rollback after failed creation, and untouched
  project files. Container provider, `ExecutionTarget`/host action broker, sparse checkout,
  setup/teardown scripts, archive retention and workspace cleanup remain later Slice 7 work.

### Slice 8 — Later harness breadth (as needed)

- Pi / Pi Durable, additional ACP profiles, and optional Claude-over-ACP
  (`@agentclientprotocol/claude-agent-acp`) if a second Claude route earns its keep;
  reuse capability contract and normalizer tests; only after slices 1–5 are solid.
- Google Antigravity ACP extension integration — saved for later evaluation:
  <https://antigravity.google/docs/ide/extensions/acp/>.

## 5. Repository notes and guardrails

- New code in `src/main/harness/` and `src/shared/harness/` (naming to be finalised against
  existing `src/shared` structure); keep modules small (gates enforce size/docs/imports).
- New runtime deps only when justified: `@anthropic-ai/claude-agent-sdk` (import `/core`
  when bundling to avoid duplicate `zod`/MCP SDK copies), `@agentclientprotocol/sdk`,
  `@a2a-js/sdk`, `@openai/codex-sdk` (or none for Codex if raw JSON-RPC is chosen); follow
  existing dependency and packaging verification.
- Never ship Claude Code binaries by default: omit the SDK's native platform packages from
  the base installer and discover a preinstalled `claude` via `pathToClaudeCodeExecutable`.
  An explicit optional install/update flow, if added, downloads separately with version and
  integrity checks; the 0.3.x win32-x64 binary package is ~329 MB unpacked.
- Cross-platform by default: every adapter, binary probe, process cleanup and optional
  installer must work on Windows, macOS and Linux (x64 and arm64 where supported); no
  Windows-only path or process assumptions. CI/test matrix covers all three OSes, with
  integration tests env-gated on available harness binaries.
- Electron main process only; no Node/Codex/Claude/ACP code in renderer. Preload/IPC contracts
  go through shared zod-validated handlers as existing code does.
- Do not touch existing `OpenCodePort`, `ChatRunner`, `ChatRegistry`, `ScheduleRunner`
  behaviour for legacy chats; new fields optional with defaults.
- Before creating new components/hooks/utilities: run the anti-slop reuse finder and gates per
  `AGENTS.md`; UI work follows `docs/UI.md` and repo-owned gates.
- Tests: Vitest for pure modules/normalizers/store; process integration tests behind env
  flags; no network/paid model calls in default test run.
- Experimental branch only: `experimental/harness-orchestrator`; keep commits per slice;
  kit upgrades stay isolated commits.

## 6. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Protocol/process edge cases (JSON-RPC framing, Windows process trees, resume) | Thin adapters, explicit tests; study Alook's adapter tests/contracts for cases; reuse agent-driver ideas without vendoring |
| ACP capability variance | Capability flags + queue fallback + hide unsupported UI; fixture server tests |
| A2A/eve simplicity (coarse updates, one task per context, v1 only) | Map to our Task model; don't rely on token streaming; document limitations in UI |
| Scope creep across many harnesses | Freeze slices; Codex + Claude + ACP only for now; fake adapter for everything else |
| Claude binary absent, too old or unauthenticated | Probe reports unavailable with an actionable Settings state on every OS; optional explicit install/path; version and capability gates; default build unchanged |
| Claude auth/terms (no Claude.ai login in third-party apps) | No in-app login or credential storage; use a user-authenticated Claude Code binary, API key or supported cloud provider; legal/branding review before release |
| Claude binary packaging/version drift across OS/arch (~329 MB win32-x64 package; macOS signing/notarization; Linux glibc/musl) | Do not bundle by default; validate/detect the user's binary; optional separate installer/update with OS/arch matching and integrity checks; verify on Windows, macOS and Linux; feature-detect capabilities |
| Platform-specific process trees, paths and installers (Windows/macOS/Linux) | Shared platform helpers, per-OS discovery tests, process-cleanup tests, and CI/packaging verification on all three OSes |
| Breaking existing chats | Legacy path untouched, feature flag, regression tests |
| Electron bundling/size for SDKs | Verify build after each added dependency; prefer zero-dep adapters where reasonable; use SDK `/core` entry and exclude unused native packages |
| Duplicate transcripts/sources of truth | Our event log is UI source; native store only for resume; reconcile approvals on reconnect |

## 7. Open decisions before coding

1. `delegate` default: async task + inbox notification (recommended) vs blocking tool call;
   likely support `wait` option for short calls.
2. Resolved (2026-12-31): raw `codex app-server` JSON-RPC over stdio. The 0.180.0
   `@openai/codex-sdk` wraps `codex exec --experimental-json` per turn and lacks
   persistent sessions, steer, interactive approvals, dynamic tools and model catalog.
3. Resolved (2026-12-31): preinstalled Claude Code detection + manual executable path;
   explicit `claude update` action for installed CLIs; no app-managed download or bundled
   platform binary in the default build. Detect current OS/arch support and report
   unavailable when no binary exists.
4. Resolved (2026-12-31): user-authenticated Claude Code binary (subscription login via
   `claude auth login`), API key env, or supported cloud provider (Bedrock / Vertex /
   Foundry). No in-app Claude.ai login, credential collection or storage.
5. Resolved: Slice 1 includes a minimal flag-gated renderer room view (module hidden when
   the orchestrator flag is off); richer room controls and approvals UI follow later.
6. Whether A2A server exposure (Slice 6) ships in this branch or is deferred to a follow-up;
   remote A2A client (Slice 5) is higher priority.
7. Resolved (2027-01-02): no local process sandbox; local uses Git worktrees
   only. Container sandbox is server/headless only, planned in
   [server-container-sandbox.md](server-container-sandbox.md).
8. Default non-code workspace location: app-managed folder vs project-local subfolder
   (recommend app-managed first with project-local opt-in; the project folder remains
   canonical either way).
9. Whether the `ExecutionTarget`/host action broker for system management lands in Slice 7 or
   a separate follow-up slice after remote A2A.

## 8. Definition of done for the experiment

- Create/participate in a peer room mixing OpenCode, Codex, Claude and an ACP agent locally;
  agents delegate tasks to each other via a `delegate` tool; results arrive as
  artifacts/messages; approvals work; reload resumes sessions; legacy chats untouched.
- Every harness adapter and optional binary path works on Windows, macOS and Linux (x64 and
  arm64 where supported), with process cleanup and packaging verified on all three.
- Claude works with a user-preinstalled or explicitly installed Claude Code binary; the
  default installer carries no Claude binary, and an absent or unauthenticated Claude is a
  clear actionable state on every OS rather than a broken build.
- Connect remote participants over native remote OpenCode and A2A (eve channel-compatible);
  expose an Agent_ agent over A2A (if Slice 6 in scope).
- A non-code room profile (e.g. marketing or system management) works without core
  orchestrator changes; project folders remain durable storage and workspace cleanup never
  deletes canonical files.
- Gates and tests green; documented capability matrix and limitations.
