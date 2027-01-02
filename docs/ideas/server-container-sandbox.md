# Server Container Sandbox — Plan

Status: proposed plan, 2027-01-02 (Phase 0 local alignment implemented).
Branch: `experimental/harness-orchestrator`.
Decision: local desktop runs agents directly inside Git worktrees with no
process sandbox; server/headless runs agents in a container per workspace or
session. The earlier local `srt` process-sandbox work was rolled back to
`53c3de6` (the last pre-srt commit).

## 1. Why this split

- Local desktop is single-user and local-first. A Git worktree gives each task
  its own files and branch without requiring elevation, kernel extensions or a
  container daemon on the user's machine. This matches Paradev's local model:
  worktrees are file isolation, not a security boundary.
- Server/headless is multi-workspace and runs on a machine the operator
  controls. A container gives a real filesystem/process/network boundary, can
  be limited by resources, and handles untrusted agent commands without
  running them as the server process.
- One execution model per environment keeps the seams small:
  - Local: workspace providers `shared`, `isolated`, `clone`, `worktree`,
    `none`; no local sandbox UI, installer hooks, or sandbox dependency.
  - Server: `container` is the execution boundary; host execution is only an
    explicit trusted developer/sidecar mode.

## 2. Current state at `53c3de6`

- Local workspace providers and the Git worktree lifecycle exist
  (`workspace-binding.ts`, `workspace-worktree.ts`, `worktree-git.ts`), with
  real-Git tests. `bindRoomWorkspace` / `bindParticipantWorkspace` are the
  provider seam.
- The desktop harness runs inside `src/main/harness` and persists rooms/harness
  state in SQLite (`HarnessStore`, `RoomStore`).
- `src/server` currently contains Postgres storage adapters only
  (`openHeadlessStorage`, registries, A2A tasks, memory). It has no HTTP API,
  room/harness store, or execution runner yet. Converting the synchronous room
  and harness stores to async Postgres ports is still a prerequisite for a
  full headless orchestrator (tracked in
  `docs/ideas/persistence-storage-memory.md`, Phase 6 open question 4).
- Phase 0 local alignment is implemented: the room-create dialog requires a
  project folder for worktree profiles and resets handoff drafts on close;
  desktop workspace binding refuses `container` and `remote` with a clear
  local-only error.
- The Slice 7c execution-target / host action broker seam was also after the
  rollback point; it is not present now and is not a prerequisite for the
  container provider below. Revisit it separately if server host management
  needs an approval broker.

## 3. Target architecture

```
Local desktop (src/main/harness)
  Runtime adapters -> host processes
  WorkspaceProvider -> shared / isolated / clone / worktree / none
  Project folder stays canonical; worktrees hold in-progress work

Server / headless (src/server)
  Headless room/session runner (later slice; async room + harness ports)
    -> WorkspaceProvider: container
    -> ContainerRuntime port
         -> Docker / Podman CLI adapter
    -> Runtime adapters (container ACP first; Claude/Codex later)
         -> stdio attached inside the container
    -> Approval/event routing through the host runner
```

Import direction: shared contracts live in `src/shared/harness`; server code is
under `src/server/` and may import shared modules. `src/main`, `src/preload`,
`src/renderer` and `src/shared` never import `src/server`. Desktop must never
resolve or register the container provider.

## 4. Proposed seams

### 4.1 Container runtime port (`src/server/execution/`)

Small runtime-neutral contract, with Docker/Podman implemented behind it and
an injectable runner for tests:

- `probeContainerRuntime()` -> `{ available, runtime, version, reason? }`.
  Checks the configured CLI (`docker` or `podman`), daemon/rootless access and
  an allowlisted image policy. Missing runtime or image fails closed with an
  actionable reason; server rooms using `container` are unavailable.
- `createContainer(spec)` / `startSession(spec)` -> starts one container with
  the workspace bind-mounted and the agent command attached to stdio.
- `stopContainer(handle, { timeoutMs })` -> idempotent stop/remove.
- `reconcileContainers()` -> startup cleanup of labelled Agent_ containers
  left behind by a crashed runner (label key includes server instance/room/
  session ids).
- All process arguments are passed as an argv array (no shell interpolation);
  image names, container names, labels and env names are validated.

### 4.2 Container specification and defaults

Server config supplies operator defaults; room/profile policy can only choose
among server-approved values:

- image: required by server config (or a named profile from an allowlist);
  arbitrary room-supplied images are refused.
- workspace mount: server-owned workspace directory at `/workspace` (read-write);
  optional shared room mount later.
- user: non-root UID/GID default inside the image.
- root filesystem: read-only where the image supports it, with writable
  `/workspace` bind and `/tmp` tmpfs.
- capabilities: drop all, `no-new-privileges`, no host PID/IPC/user namespaces,
  no Docker/Podman socket mount, no host home/profile mounts.
- resources: CPU, memory and PID limits plus a session timeout from server
  defaults/policy.
- network: `none` by default. An allowlisted egress proxy or named network is a
  later opt-in; never host networking.
- environment: explicit allowlist only; no inheritance of the server process
  environment by default. Secrets are passed by name/file with redacted logs;
  placeholder-token credential brokering is a later phase.

### 4.3 Workspace provider: container

Add a server-only `WorkspaceProvider` for `WorkspacePolicy.provider === 'container'`:

- Materialises a guarded host directory under the server workspace root
  (`containers/<roomId>/<handle>` or one room directory for shared policy),
  checking real-path containment and path segments like the local worktree
  provider. It never mounts a user project folder directly; repositories are
  cloned/copied into the server workspace by setup policy.
- Returns a workspace binding that carries both the host directory (bind
  source) and the container path (`/workspace`). `WorkspaceRef` gets an optional
  container descriptor or a server-side wrapper; adapters must not treat the
  container path as a host path.
- Cleanup on room/session close is best-effort and only removes directories
  the provider created; crash recovery reconciles labelled containers and
  workspace roots.

### 4.4 Runtime adapter in a container

- First adapter: a container ACP runtime adapter speaking the existing ACP
  stdio contract through the container process (`docker run -i ...`), with
  approvals routed through the existing approval broker pattern and workspace
  file operations scoped to the mounted workspace.
- The spawn seam must take an execution target so the existing `spawnCliProcess`
  / adapter logic can run either on the host (local) or through the container
  runtime (server). Local adapters keep their current behaviour.
- Claude and Codex inside containers come after the ACP path proves the seam:
  their SDK/CLI executables and config paths must map to paths inside the
  image; no host config/home is mounted.
- Host MCP/loopback bridges must not assume host networking inside a
  `--network none` container; use stdio/attach or an explicit server-side
  bridge design before exposing host tools to container sessions.

## 5. Headless server prerequisites

The container provider can be built and tested as a standalone server module
before the full headless orchestrator exists, but running rooms on it requires:

1. Async room/harness persistence ports with Postgres adapters (rooms,
   participants, events, messages, tasks, workspace bindings). Do not fork a
   second repository; extend the existing port pattern from Phase 6.
2. A server composition root (`src/server/headless/...`) that owns the room
   registry, runtime adapter registry, approval routing and container runtime.
3. A server transport/API for creating rooms/tasks and streaming events
   (HTTP/SSE or the future server boundary), with auth/tenant policy decided
   before multi-user exposure.
4. Secret storage for server provider keys (`SecretStore` env/secret-manager
   adapter) and a decision on approval policy for unattended runs.

The provider and workspace modules should be written so step 1 can reuse them
without moving files between desktop and server boundaries.

## 6. Delivery phases

### Phase 0 — local alignment (done 2027-01-02)

- Restore the worktree room-create guard: worktree profiles require a project
  folder in the dialog/model before creation, with tests.
- Confirm desktop workspace binding resolves only local providers and shows a
  clear error for unsupported kinds (`container`/`remote`); no srt/sandbox
  controls or dependencies remain.

### Phase 1 — container runtime port + CLI adapter

- Implement `ContainerRuntime` contract, argument/hardening spec builder,
  Docker/Podman CLI adapter, label-based reconciliation, and a fake runtime for
  tests.
- Unit tests cover probe failures, argv hardening, path/workspace guards,
  validation, cleanup and crash reconciliation.
- Env-gated real-runtime smoke test (`AGENT_CONTAINER_SMOKE=1`) runs a tiny
  container, verifies workspace write, `--network none` denial and removal.

### Phase 2 — container workspace provider + ACP execution

- Add server container workspace provider and bind host/container paths.
- Add a container-backed ACP adapter/session using the existing stdio
  transport and approval broker; test with a fixture ACP agent in a container
  when enabled and a fake runtime otherwise.
- Acceptance: an ACP agent in a container completes a task against a mounted
  workspace with approvals mediated by the host; host project folders and
  credentials are untouched; local runs unaffected.

### Phase 3 — headless room runner

- Async room/harness Postgres ports + server composition/API/worker so server
  rooms actually run on the container provider.
- Credentials via server secret store; approval policy for unattended runs;
  audit events for container lifecycle.
- Later: egress proxy/placeholder credential injection, Claude/Codex container
  images, per-tenant isolation.

## 7. Acceptance and security checks

- Local desktop builds and tests without Docker/Podman or any container
  dependency; local code has no import of `src/server`.
- Server container tests never require a real daemon in the default suite; the
  env-gated smoke test proves real Docker/Podman execution in CI when available.
- A container cannot reach the host filesystem outside its mounted workspace,
  cannot use host network by default, cannot access the container runtime
  socket, and does not receive host environment/secrets implicitly.
- Path traversal, symlink escapes, branch/collision and failed-creation rollback
  get real-filesystem tests analogous to the worktree provider tests.
- `pnpm run verify` stays green; no new dependency unless Docker/Podman CLI is
  insufficient for the chosen integration.

## 8. Open decisions to confirm before implementation

1. Runtime integration: Docker/Podman CLI via argv (recommended) vs a Docker
   client library. CLI keeps dependencies zero and works with rootless Podman;
   parse JSON output only where needed.
2. First server agent route: ACP adapter in a container (recommended) vs Claude
   or Codex directly in a container. ACP proves the stdio/execution seam with the
   least image assumptions.
3. Image policy: server config sets one allowlisted image/command (recommended
   first) vs per-room named profiles.
4. Whether to build the standalone provider now and defer the async
   Postgres room runner (recommended: provider first, so the runner can consume
   it), or make the headless room service the first deliverable.
