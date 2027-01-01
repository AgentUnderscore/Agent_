# Persistence, storage and memory architecture

Status: Phases 1-4 implemented (2026-12-31); remaining phases proposed.

Goal: make the local desktop app the canonical, durable store for its domain
data and agent memory, while keeping the storage seam portable to Postgres for
the future headless server. Reuse existing SQLite files and infrastructure
before adding another database.

## Decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Local database | One SQLite file, reusing `<storageRoot>/harness-orchestrator.db` (default storage root is channel `userData`) | Already WAL, already opened through `node:sqlite`, no native dependency; avoids a fifth `.db` file. |
| Storage location | Configurable `storageRoot`; bootstrap pointer `userData/storage.json` in OS userData; env override for dev/headless; migration/restart flow | Default stays AppData per channel, but users can move app-managed data to another drive/folder without moving Electron caches. |
| SQLite driver | Node built-in `node:sqlite` (`DatabaseSync`) | Already used by tools, schedules and harness stores; ships with Electron's Node. |
| Headless database | Postgres behind the same repository ports | Multi-instance/concurrent writers and remote access; desktop never imports the Postgres driver. |
| Schema changes | Ordered versioned migrations with a `schema_migrations` table | Current `CREATE TABLE IF NOT EXISTS` strings cannot evolve safely or record adoption of existing files. |
| Data shape | Queryable columns plus JSON document columns where shapes are fluid | Matches the existing harness store; avoids premature normalisation while enabling indexed queries. |
| Secrets | Generic `SecretStore` over `SafeStorage` (or env/secret manager for headless) | Never plaintext in `settings.json`, SQLite, or logs. The existing Google-shaped `CredentialStore` is not reused for arbitrary secrets. |
| Config vs domain data | Small hand-editable config stays JSON (`settings.json`, `schedules.json` for now); domain entities move to SQLite | Keeps bootstrap/simple files simple; removes whole-file rewrite races from high-churn data. |
| Memory | Separate curated memory store, not raw transcripts | Transcripts stay in the event log; memory records are explicit, scoped, searchable and prunable. |
| Retrieval | Hybrid FTS5 + `sqlite-vec` in the same SQLite DB from the first memory phase; `tsvector` + `pgvector` on Postgres | Vectors are first-class from the start, stay transactionally beside the records, and map cleanly to pgvector. FTS remains the lexical half and a fallback when embeddings are pending/unavailable. |
| Vector index | `sqlite-vec` (`vec0`) extension loaded by `node:sqlite`; brute-force cosine fallback | `node:sqlite` supports `allowExtension`/`loadExtension`; same file as memory records, no dual-store transactions. LanceDB is a later `VectorIndex` adapter option if scale demands ANN, not the default. |
| Embedding provider | Configurable OpenAI-compatible embeddings endpoint; default Qwen `qwen3-embedding-8b` through OpenCode Go, same defaults as anti-slop | Already configured for the repo's anti-slop semantic reuse (`anti-slop.config.json`, `scripts/anti-slop/embeddings.mjs`): endpoint `https://opencode.ai/inference/go/openai/v1/embeddings`, batch 64, bearer key from OpenCode session/`OPENCODE_API_KEY`. Settings can point at any OpenAI-compatible endpoint/model/key/dimension. |
| Embedding dimension | Default **1024**, configurable via optional `dimensions`; pinned and recorded per embedding row | 1024 is a widely used MRL-friendly size (including Qwen3-Embedding) with a good precision vs storage/speed balance (4 KB per vector vs 16 KB at 4096). Providers that ignore `dimensions` return their native size; validated against config. Changing model/dimension/fingerprint requires a consent modal and full rebuild. |

## Current inventory

### Existing SQLite (all via `src/main/storage/sqlite.ts`)

- `tools.db` - `tools`, `tool_usage`, `tool_decisions`, `tool_proposals`
  (`src/main/tools/catalog.ts`).
- `schedules.db` - `schedule_meta`, `schedule_runs`, `schedule_notifications`,
  `schedule_sessions`, `schedule_proposals` (`src/main/schedules/log.ts`,
  `proposals-store.ts`).
- `harness-orchestrator.db` - `harness_sessions`, `harness_events`,
  `harness_tasks`, `harness_inbox`, `harness_rooms`, `harness_room_events`
  (`src/main/harness/database.ts`, `store.ts`, `room-store.ts`). Currently opened
  only when the experimental harness flag is enabled.

All three use `openDatabase(file, schema)` with WAL but no schema version. There
is no shared migration runner and no foreign keys. Only the harness store is
closed in `before-quit` (`index.ts:343`); `ToolboxService`/`ScheduleLog`/
`ScheduleProposalStore` do not expose a close and stay open for the process
lifetime today.

### JSON (`JsonStore`, whole-file rewrite)

- `settings.json` (`SettingsService`) - includes the A2A bearer token and MCP
  server `environment`/`headers` values in plaintext.
- `userData/bots/bots.json`, `roles.json`, `teams.json`, `projects.json`,
  `chats/chats.json`.
- `schedules.json` definitions (`ScheduleRegistry`).
- `session-forks.json` (`SessionForkStore`).
- A2UI feed (`A2uiService`).
- `credentials.json` - encrypted secret payload via `SafeStorageCipher`, with
  metadata alongside; plaintext stays in memory only when encryption is
  unavailable.
- MCP broker refresh tokens (`RefreshTokenStore`).

### In memory / not durable

- A2A `InMemoryTaskStore` (one per exposure runtime) and task-to-room
  mapping/controls in `src/main/a2a/*`.
- Harness runtime/polling state; memory layer has no store at all.
- Renderer stores are UI state only (not addressed here).

## Target shape

```text
main/
  storage/
    database.ts        AppDatabase: one connection, PRAGMAs, migration runner, close
    migrations/        ordered migrations (schema + one-time imports)
    sqlite.ts          low-level openDatabase helper (kept for feature DBs)
    json-store.ts      legacy/config files only; serialized writes
    secret-store.ts    generic namespaced secrets (SafeStorage ciphertext)
  repositories (or per-domain store modules) implementing async ports:
    RoomRepository, HarnessTaskRepository, HarnessEventRepository, ...
    A2aTaskRepository
    BotRepository, RoleRepository, TeamRepository, ProjectRepository,
    ChatRepository, ForkRepository, A2uiRepository
    MemoryRepository
  memory/
    service.ts         scoped remember/recall/list/forget; no model calls
    tool.ts            later: retrieval/write tool exposed to agents
```

Application data root (`storageRoot`): defaults to the channel's
`app.getPath('userData')`, so existing installs keep
`userData/harness-orchestrator.db` and no file moves on upgrade. All
app-managed data lives under this root: the app DB
(`<storageRoot>/harness-orchestrator.db`), `tools.db`, `schedules.db`,
`settings.json`, registry JSON/import files, credentials, `tools/`,
`harness-workspaces/` and the other app-owned files. Electron's own profile
files (`Cache`, `GPUCache`, `Local Storage`, `Session Storage`, etc.) stay in
OS `userData`; project folders and the separately configured `workspaceRoot` /
`imagesRoot` user file locations are outside `storageRoot`.

### Configurable storage location

- A tiny bootstrap file `userData/storage.json` (always in OS `userData`, never
  moved) holds `{ "version": 1, "storageRoot": "<absolute path>" }` and nothing
  else. It is read synchronously before any service opens a file or database,
  because it determines where `settings.json` and the DB live.
- Resolution order: `AGENT_STORAGE_ROOT` env override (dev/headless/tests) >
  `storage.json` `storageRoot` > channel `userData` default. The resolved root
  is expanded/validated as an absolute writable directory; missing/unwritable
  path fails closed at startup with a visible error and a recovery hint (remove
  or edit `storage.json`, or restore the drive), never silently initializes an
  empty app.
- Channel safety: the default root is already channel-specific
  (`agent-underscore` vs `agent-underscore-dev`). A custom root is exact for
  that channel's bootstrap file; a lock file in the root prevents two app
  instances/channels from opening the same store, and Settings warns when a
  chosen folder is already an app data directory in use.
- Moving locations: Settings > Storage shows the effective location, lets the
  user pick a folder, and requires a restart; all write operations use
  `<storageRoot>/...`, never hard-coded `app.getPath('userData')` paths. A
  pending move request is recorded in `storage.json`; on next launch (before
  services open) the app closes nothing because the previous process exited,
  checkpoints WAL if needed, copies the app-managed files to the target,
  verifies the copy, and atomically switches `storageRoot`; on any failure it
  leaves the old root/pointer intact and shows the error. Choosing an existing
  app data folder requires explicit confirmation (use it vs start fresh vs
  move current data into it); never silently overwrite data. Keep the old copy
  until the user removes it.
- The Settings UI for choosing/moving storage is Settings > Storage (Phase 4b,
  built through the ui-designer -> ui-builder -> ui-critic pipeline).

`tools.db` and `schedules.db` remain feature-local SQLite files under
`storageRoot` in this architecture; folding them into the app database is an
optional later migration, not a prerequisite.

### Connection ownership and startup

- `AppDatabase` is the sole owner of the single `DatabaseSync` connection. It is
  created synchronously in `createServices` before any registry/store reads and
  closed once during quit, after A2A stop and orchestrator close.
- `HarnessStore` and `RoomStore` receive the connection and never close it.
  `createHarnessFoundation` accepts an existing `AppDatabase` in composition;
  tests passing `':memory:'` get an owned in-memory `AppDatabase` and close it
  through `foundation.close()`. The old `HarnessStore.close()` call and its test
  usages change accordingly; no double close.
- `tools.db` and `schedules.db` keep their existing process-lifetime ownership
  for now. If a future close is added it is idempotent and test-covered.
- `createServices` runs at module load before `app.whenReady`; migrations are
  synchronous. JSON imports may use `readFileSync` because they run once at
  startup on small local files inside a transaction.
- A schema migration failure or a database newer than this build is fail-closed:
  block startup with a visible error (log plus `dialog.showErrorBox` once the app
  is ready, then exit) rather than opening an empty app or writing over it.
- `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout = 5000`,
  `synchronous = NORMAL`.
- `node:sqlite` is synchronous and the app is single-instance; SQLite is the
  local single-process store, not a shared network database. Keep transactions
  short because `DatabaseSync` blocks the main process.

## Ports and Postgres readiness

- Repository contracts are asynchronous (`Promise`-returning). Local SQLite
  implementations may execute synchronously inside each method; callers already
  await. This is the main reason Postgres can be added without touching domain
  code later.
- Contracts live in main-process storage/domain modules and must not import
  Electron or `node:sqlite`. Adapters own SQL and drivers.
- Keep SQLite and Postgres adapters separate rather than forcing one SQL string
  through a translator. A shared contract test suite runs against SQLite on
  every run and against Postgres when the headless/CI environment provides it.
- IDs are opaque strings (UUIDs), timestamps are epoch milliseconds, JSON
  documents are validated at the port boundary with zod.
- One canonical shape per field across adapters: identity, foreign keys,
  constraints, ordering, filtering/indexing, timestamps, state and other queried
  fields are real columns; nested or variable payloads read/written whole are
  JSON document columns. Never store the same field both as a column and inside
  the JSON document, and never use a different shape on SQLite versus Postgres.
- SQLite JSON document columns store JSONB BLOBs (`jsonb(?)` on write, JSON
  functions/`json(column)` on read) so they match Postgres `jsonb` semantics;
  SQLite 3.45+ is required and both Node and Electron bundle 3.54.1
  (`pnpm run check:sqlite-runtime` probes JSONB beside FTS5). Adapters own
  encode/decode; repository contracts see the same typed JS value. If a JSON
  field later needs indexed queries, promote that field to a real or generated
  column in both adapters (Postgres may also use `jsonb` operators/GIN for
  whole-document queries) rather than maintaining two stored shapes.
- Desktop imports only the SQLite adapter. The future headless server shares
  contracts and domain code, never `electron`.
- Existing synchronous harness/tools stores stay synchronous internally until a
  headless consumer needs them. That is an explicit Phase 6 prerequisite: either
  port the harness/room stores (and the orchestrator callers that call sync
  `snapshot()`/`listRooms()`, e.g. `room-orchestrator.ts:80,85`,
  `room-binding.ts:44`) to async ports, or limit the first headless Postgres
  scope to already-async domains (registries, A2A tasks, memory) and state that
  rooms/harness are excluded. Do not add a second parallel repository.

## Migrations and adoption

- `schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)`.
- Migrations are an ordered array of `{ version, name, up(db) }`. Each runs in a
  transaction and is recorded once. Startup applies pending migrations before
  services read.
- Fresh DB: baseline migration 1 creates the harness schema normally.
- Existing DB adoption: before stamping baseline 1, inspect `PRAGMA table_info`
  for each existing table and add missing columns with the same idempotent
  `ALTER TABLE ... ADD COLUMN` pattern already used by `schedules/log.ts`
  (lines 264-286), or assert an incompatible shape. `CREATE TABLE IF NOT EXISTS`
  alone does not evolve old dev DBs; tests use an older-shape fixture and verify
  adoption without loss.
- JSON imports are data migrations recorded in
  `legacy_imports(source TEXT PRIMARY KEY, imported_at INTEGER NOT NULL)`.
  They read the existing file once, validate, insert inside a transaction, and
  record the marker only on success. Source files stay on disk untouched as a
  fallback; never delete them during the import.
- Import path is explicit and tested: e.g. `userData/bots/bots.json` (the
  `BotRegistry` root is `userData/bots`), `userData/roles.json`,
  `userData/teams.json`, `userData/projects.json`, `userData/chats/chats.json`,
  `userData/session-forks.json`, and the A2UI feed path. A wrong path must fail
  the import test, not silently start empty.
- Failed import: leave the JSON file untouched and keep the old JSON reader and
  writer authoritative for that domain for this run; log a startup warning.
  Only once the `legacy_imports` marker exists is SQLite authoritative for that
  domain. `createCore` chooses the repository or the legacy reader per domain
  from the migration result.
- Per-domain import rules:

  | Source | Absent file | Malformed / wrong top-level shape | Invalid rows |
  | --- | --- | --- | --- |
  | `userData/bots/bots.json` | zero rows + marker | zero rows + marker + warning (today reads fallback `[]`, `ensureDefault` still seeds) | accepted by existing reader/Zod |
  | `userData/roles.json` | zero rows + marker (registry seeds defaults as today) | zero rows + marker + warning (registry seeds defaults as today) | accepted by existing reader |
  | `userData/teams.json` | zero rows + marker | zero rows + marker + warning | accepted by existing reader |
  | `userData/projects.json` | zero rows + marker | zero rows + marker + warning | accepted by existing reader |
  | `userData/chats/chats.json` | zero rows + marker | zero rows + marker + warning | accepted by existing reader |
  | `userData/session-forks.json` | zero rows + marker | zero rows + marker + warning | keep `readForks` filtering |
  | A2UI feed file | zero rows + marker | zero rows + marker + warning | accepted by existing reader |

  A malformed file therefore produces the same visible result as today's
  fallback (empty/defaults, registry seeding still runs), while the source file
  stays on disk for recovery and a warning is logged. A non-parse I/O error
  (for example transient `EACCES`) aborts that import without recording the
  marker so it retries next boot; it does not silently mark empty. After the
  marker is set, later edits to the JSON file are ignored; re-import is an
  explicit maintenance command only.
- Tests: fresh file creates schema + records migration; reopening an existing
  file and an older-shape DB adopts without loss; pending migration applies once
  in a transaction; rollback on failure; import is idempotent on restart; absent
  file marks imported; malformed file imports empty + marks + warning; I/O error
  retries; path fixture prevents silent-empty import.

## What moves where

| Data | Destination | Notes |
| --- | --- | --- |
| A2A tasks + room mapping | App DB (`a2a_tasks`, scoped by `exposure_id`) | Persist SDK task JSON and context/exposure/room handles; see restart contract below. |
| A2A bearer token | New generic `SecretStore` (see Secrets) | Settings keeps only non-secret exposure/server fields; renderer never receives the stored token. |
| Bots, roles, teams, projects, chats | App DB tables + one-time JSON import | Remove whole-file races; each registry keeps its public async API, adapter swaps underneath. |
| Session forks, A2UI feed | App DB tables + one-time JSON import | Small and relational enough; keeps chat/session cleanup consistent. |
| Schedule definitions | Keep `schedules.json` initially | The schedules roadmap explicitly keeps definitions hand-editable; run history is already in `schedules.db`. Revisit only if editing races appear. |
| Settings | Keep `settings.json` | Bootstrap/config, versioned and zod-validated; serialize writes in `SettingsService`; secrets move out. |
| MCP broker refresh tokens / credentials | Keep existing encrypted files for now | Already protected by `SafeStorage`; moving them into SQLite would still require encryption and adds risk without benefit. |
| MCP `environment`/`headers` | Move out of `settings.json` into `SecretStore` references | Same plaintext-secret risk as the A2A token; materialization resolves values from the secret store. Tracked separately in Phase 2b. |
| Tools and schedules tables | Keep `tools.db` and `schedules.db` | Already SQLite; share the migration/open conventions. Consolidation is optional later. |

## Secrets

A generic secret layer is needed; `CredentialStore` is Google-OAuth-shaped
(`provider: 'google'`, client id/secret listing) and cannot represent arbitrary
tokens or MCP env/header maps.

- New `SecretStore` interface: `get(key)`, `set(key, value)`, `delete(key)`,
  `has(key)`, `listKeys()` (names only, never values), all async. Keys are
  namespaced (`a2a.token`, `mcp:<serverId>:env:<name>`,
  `mcp:<serverId>:header:<name>`).
- Local persistence: `SafeStorageCipher` encrypts each value; ciphertext is
  stored in the app DB `secrets(key TEXT PRIMARY KEY, cipher TEXT NOT NULL,
  updated_at INTEGER NOT NULL)` (or a dedicated encrypted file if preferred).
  The key never leaves main. Values are decrypted on demand in main only.
- SafeStorage unavailable: secrets stay in memory for this run only, are never
  written plaintext, and the Settings UI/status says they are not persisted and
  must be re-entered after restart. For the A2A token this means LAN mode works
  for the session but the saved settings record reports `tokenConfigured: false`
  after restart; do not silently fall back to plaintext.
- One-time `settings.json` migration: read the legacy `a2aServer.token`; if
  `SafeStorage` is available, write it to `SecretStore` and rewrite
  `settings.json` without it (marker recorded). If unavailable, keep it in
  memory for the run, strip it from disk and show the re-entry notice. Never
  copy plaintext into SQLite or logs.
- A2A settings schema split: stored settings are token-free and allow
  `mode: 'lan'` without a token (so a migrated LAN `settings.json` reads back as
  LAN-enabled and never silently resets to disabled loopback). The IPC write
  schema accepts `token?: string` and `clearToken?: boolean` separately from the
  stored shape. "LAN requires a token of at least 16 characters" is enforced at
  `A2aServerService.startService` using the token resolved from `SecretStore`
  (already the error site, `service.ts:260-262`), not by the persisted schema;
  a regression test covers LAN settings without a stored token reading as LAN
  enabled and reporting the missing-token start error.
- IPC shape for A2A: stored/server settings no longer carry `token`. The read
  model returns `tokenConfigured: boolean` (never the value). Writes accept an
  optional replacement token plus `clearToken?: boolean`; omitting the token
  preserves the stored one. Clipboard copy of the current token is a main-side
  action (`a2a:copyToken` writes the OS clipboard) rather than sending the token
  to the renderer. Settings UI tests cover masked entry, replace, clear,
  configured-after-restart, and that no error/status/log contains the token.
- Headless server: tokens/secrets come from environment or an external secret
  manager; the generic `SecretStore` port can be backed by env there.

### MCP server secrets detail (Phase 2b)

MCP `environment`/`headers` is not bundled with A2A durability: it touches
`mcpServerConfigSchema` (`shared/mcp-settings.ts:15-20`), MCP presets,
`McpMaterializer` config writing, the MCP settings UI and a migration of
existing `settings.json` values. It gets its own tracked sub-item:

- Settings stores non-secret server structure with secret references/names only;
  values live in `SecretStore` under `mcp:<serverId>:env:<name>` /
  `mcp:<serverId>:header:<name>`; migration reads existing plaintext values once,
  writes them to `SecretStore`, then strips them from `settings.json`.
- Materialization resolves values from `SecretStore`. If a referenced secret is
  absent at startup (for example a no-keychain run after memory-only secrets were
  lost), do **not** write a server config with missing env/headers: skip that
  server, record a visible reason in the MCP status/config UI, and keep the rest
  of the MCP config intact.
- Tests: plaintext absent from `settings.json` and logs; migration idempotent;
  missing secret skips the server visibly; materialized config gets real values
  only in the workspace file (which is already the user's local config).

## A2A task persistence and restart contract

SDK requirements (`TaskStore` in `@a2a-js/sdk`): async `save(task, context)`,
`load(taskId, context)`, and `list(params, context)` supporting filters and
pagination (`pageSize`, page token/cursor) as `ListTasks` uses them today. A
single shared table keyed only by task id would let one exposure read or follow
up another's task, so rows are scoped by exposure and the store instance is
constructed per exposure and bound to that `exposure_id`; `ServerCallContext`
carries no exposure id (`http.ts:179-184`), so scoping happens at construction,
not from the request context.

Schema:

```sql
CREATE TABLE a2a_tasks (
  exposure_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  context_id TEXT NOT NULL,
  state INTEGER NOT NULL,
  task_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (exposure_id, task_id)
);
CREATE INDEX a2a_tasks_by_exposure_context ON a2a_tasks(exposure_id, context_id);
```

The SDK `Task` shape stays authoritative in `task_json`; columns mirror the
fields needed for filtering, pagination and cleanup. `list` applies the request
filters (context, state/status, page size) to those columns, orders stably
(`updated_at DESC, task_id ASC`), and implements cursor/page tokens per the SDK
contract. No cross-exposure `load`/`list`/follow-up.

Restart/stop semantics (changes today's behavior and tests):

- Today `A2aServerService.stop()` -> `executor.abortAll()` cancels every mapped
  room task and publishes `canceled`, including suspended `input-required` tasks
  (`a2a/executor.ts:112-143`, `service.ts:199-238`), asserted by
  `a2a/integration.test.ts:513` and `service.test.ts:609`. That contract makes
  persistence pointless for suspended tasks.
- New contract, applied to both app quit and settings `apply()`:
  - `working` tasks at stop: cancel the mapped room task (best effort) and
    persist the A2A task as `canceled` (current cancel-on-stop behavior for
    active work, now durable).
  - `input-required` tasks at stop: **preserve** them. Stop watchers only; do not
    cancel the room task. Persist the suspended state and pending metadata.
    Tasks whose exposure was removed or whose target fingerprint changed on
    `apply()` are not preserved; they persist as `failed` with a clear reason.
  - On restart/re-apply: terminal tasks load normally for `GetTask`/`ListTasks`.
    Preserved `input-required` tasks are rehydrated with a suspended watcher and
    a `ResultManager`/mirror so out-of-band room answers and completion still
    update the task store. Before a follow-up can answer, the participant
    runtime must be re-opened from its stored session record where the adapter
    supports resume; if resume is impossible, the follow-up persists the task
    as `failed` with a clear "runtime cannot resume" reason instead of hanging
    or returning `No pending approval or question`.
- Tests to update/add: existing stop-cancels-all tests change for suspended
  tasks; working task at stop persists canceled; input-required task survives
  restart (`GetTask` = input-required; follow-up on resumable fake adapter
  completes; non-resumable adapter persists failed); rehydrated watcher mirrors
  out-of-band answer/completion; removed/retargeted exposure fails old tasks.

## Memory layer

Memory is a separate curated store in the app DB, not a copy of transcripts.

Canonical storage is the app SQLite database, not Markdown files. Markdown is
an optional export/import format for inspection, sharing or backup, and
workspace files (`AGENTS.md`, `docs/*`) remain human-editable source documents
that can be cited or ingested later, not the memory store itself. Structured
records need transactions, FTS/vector indexes, provenance, tombstones and
permission checks; Markdown cannot provide those safely.

`MemoryContext` describes the caller for both regular chats and rooms:

```ts
interface MemoryContext {
  principal: { kind: 'user' | 'agent' | 'system'; id: string }
  sessionId?: string // regular OpenCode chat or harness room transcript id
  roomId?: string
  agentId?: string // bot/agent profile id
  projectId?: string
  globalScopeId?: string // app/user namespace for general knowledge
  origin?: 'chat' | 'room' | 'schedule' | 'ui' | 'api'
}
```

Each entry point resolves context in main from the real invocation, never from
model-supplied text: OpenCode chat tool bridge (bot id, chat session id,
project id), harness room host tool (participant/bot, room id, project id),
scheduler run (schedule's agent/project), UI (user plus selected scope). The
same `MemoryService` serves all of them; memory must not be room-only.

Record shape (validated at the port):

```ts
interface MemoryRecord {
  seq: number // integer primary key, stable across VACUUM
  id: string // opaque stable id (UUID), unique
  scope: 'session' | 'room' | 'agent' | 'project' | 'global'
  scopeId: string
  kind:
    | 'fact'
    | 'decision'
    | 'preference'
    | 'summary'
    | 'procedure'
    | 'lesson'
    | 'artifact'
    | 'note'
  text: string
  author: { kind: 'user' | 'agent' | 'system'; id?: string }
  status: 'active' | 'proposed' | 'archived'
  confidence?: number // 0..1, for proposed/derived records
  source?: {
    kind: 'session' | 'room' | 'task' | 'file' | 'web' | 'user'
    id?: string
    path?: string
    url?: string
  }
  contentHash: string
  supersedes?: string // id of an older record this replaces
  createdAt: number
  updatedAt: number
  expiresAt?: number
  metadata?: Record<string, unknown>
}
```

- Tables: `memory_records(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL
  UNIQUE, scope, scope_id, kind, text, author_kind, author_id, status,
  confidence, source_json, content_hash, supersedes, created_at, updated_at,
  expires_at, metadata_json)` with indexes on `(scope, scope_id, status,
  updated_at)`, `(scope, scope_id, content_hash)`, and `supersedes`;
  `memory_fts` is an FTS5 table keyed by `seq` (`seq UNINDEXED, text`), kept in
  sync in the same transaction. The integer `seq` keeps FTS links stable across
  `VACUUM INTO`; text `id` is the stable public identifier. `forget` deletes the
  content row, FTS row and any embeddings and writes a content-free
  `memory_tombstones(id, scope, scope_id, deleted_at)` row so future sync/remote
  deletion can replicate without retaining content. This amends the
  sync/tombstone detail of `docs/PLAN.md` §14: local canonical store now has
  tombstones from day one; remote sync/outbox remains deferred, and
  `MemoryProvider` maps `WorkspaceMemory` to the local SQLite adapter and
  `GatewayMemory` to an external/remote adapter later.
- FTS5 probe: one shared helper runs `CREATE VIRTUAL TABLE temp.probe USING
  fts5(x)` and is exercised in **both** runtimes - Vitest under Node's
  `node:sqlite` and a packaged Electron smoke check in Phase 1 - because the two
  bundled SQLite builds can differ. Surface the chosen backend (`fts5` or `like`)
  in logs; Phase 5 tests assert the detected backend and run the contract against
  the `LIKE` implementation too, so CI and the packaged app cannot silently
  diverge. If FTS5 is missing, the `LIKE` fallback preserves the `recall`
  contract: same record shape and citations, case-insensitive token/substring
  match over `text`, same limit and scope filtering, deterministic ordering. It
  does not need identical ranking.
- Ranking when FTS5 is available: order by `bm25(memory_fts) ASC` (lower is
  better), then `updated_at DESC`, then `seq DESC` as the deterministic
  tie-break; `limit` is clamped (for example 1-50, default 10). `recall` returns
  `{ record, rank }` with the source citation.
- `MemoryService` API: `remember(record)`, `recall({ query, context, scopes?,
  limit, includeProposed? })`, `list(scope, scopeId)`, `promote(id)`,
  `archive(id)`, `forget(id)`, `pruneExpired(now)`. No LLM calls in the store.
- Write path is explicit first: a host tool (or orchestrator hook later) writes
  a record when an agent or user asks to remember something. No automatic
  transcript ingestion or summarization in the first pass. Regular OpenCode
  chats get the same remember/recall tools through the existing tool bridge;
  harness rooms through their host tool registry; schedules and the UI call the
  service directly.
- Scopes and lifecycle:
  - `session` (`scopeId` = regular chat session id): episodic working memory for
    one chat; archived/pruned when the session is deleted.
  - `room` (`scopeId` = room id): shared memory for room participants; persists
    with the room.
  - `agent` (`scopeId` = bot/agent id): per-agent identity knowledge, lessons
    and preferences that follow that agent across sessions and projects.
  - `project` (`scopeId` = project id): durable project facts, decisions,
    conventions and artifact references; shared by sessions, rooms and
    schedules bound to the project.
  - `global` (`scopeId` = user/app namespace): overall general knowledge and
    preferences across projects. Agent writes here require explicit approval
    now and will require agent identity/permission grants later (see Agent
    identity below).
- Default recall searches the allowed scopes for the context (session/room,
  project, agent, global) and returns scope citations; callers can narrow the
  scopes. A more specific scope is not silently overwritten by a broader one;
  conflicts return both records with their scope/source so the agent or user can
  resolve, while `supersedes` handles deliberate replacement within a scope.
- Retention: `expiresAt` for time-limited notes, manual forget, `pruneExpired`
  on startup; no silent summarization or dropping. `pruneExpired` removes the
  content row, FTS row and embeddings and writes the same content-free tombstone
  as `forget`, so expiry and manual deletion have one deletion path.
- Self-learning foundation (schema/port, not autonomous behaviour yet):
  explicit writes default `status: 'active'`; later agents/system summarizers
  write candidates with `status: 'proposed'` and optional `confidence`, and
  recall defaults to active records. Promotion/archival is an explicit step
  (user/UI first, policy later), `supersedes` records correction history, and
  `kind` covers episodic (`summary`, `note`), semantic (`fact`, `decision`,
  `preference`) and procedural (`procedure`, `lesson`) knowledge so project and
  global learning can be layered without a new store. No prompt/instruction
  files are modified by memory writes; self-learning means curated records, not
  self-editing system prompts.
- Vector recall (first-class from the first memory phase): canonical text stays
  in `memory_records`; embeddings are behind an `EmbeddingProvider` port (local
  or remote, model id + dimensions) and stored in the same SQLite file.
  - `memory_embeddings(record_seq INTEGER, model TEXT, dim INTEGER, vector BLOB,
    updated_at, PRIMARY KEY(record_seq, model))` is the durable embedding table
    and cascades on record delete. `memory_vec` is a `sqlite-vec` `vec0` KNN
    index over the active model's vectors keyed by `record_seq`; switching model
    or dimension rebuilds/reindexes it. Scope/status/expiry filters are applied
    by joining back to `memory_records`, so one vector table serves every scope.
  - Writes stay fast: the record + FTS row + an `memory_embedding_jobs` outbox row
    (`record_seq, model, attempts, next_attempt_at, last_error`) are committed in
    one transaction. A single background worker in main calls the provider and
    writes the embedding + `memory_vec` row in a second transaction. Recall uses
    FTS immediately and vector KNN for records whose embedding is ready; a
    missing provider or failed job leaves FTS fully usable and retries later.
  - Local `vec0` search is available through `node:sqlite`'s extension loading
    (`allowExtension`/`loadExtension`; verified exposed in Node 24). The
    extension binary ships per platform/arch and must be unpacked into the
    packaged app (`electron-builder.yml` needs `asarUnpack`/extraResources for
    the `.dll`/`.so`/`.dylib`); a shared probe verifies loading in both Node
    tests and packaged Electron. If extension loading fails on a platform, fall
    back to brute-force cosine over `memory_embeddings` BLOBs in JS/SQL for
    modest local sizes; the `recall` contract and tests stay the same.
  - Hybrid recall runs FTS and vector KNN over the same allowed scopes/status
    filter and fuses them (e.g. reciprocal-rank fusion), then applies the
    recency tie-break and returns citations with each record. Forgetting and
    expiry delete the record, FTS row, embeddings and `memory_vec` rows in one
    transaction and write the content-free tombstone.
  - Postgres uses the same column/query semantics with `vector` +
    `pgvector` (HNSW/IVFFlat) and `tsvector`/GIN; the SQLite→Postgres port is a
    direct mapping of the same relational + vector model. LanceDB would be a
    separate engine (dual-store consistency, separate backup/sync) and is only
    an optional `VectorIndex` adapter later if local scale outgrows sqlite-vec,
    not the default.
- Embedding provider: one `EmbeddingProvider` implementation speaks the
  OpenAI-compatible `POST /embeddings` protocol, with configurable
  `endpoint`, `model`, optional `dimensions`, optional `apiKey` (stored in
  `SecretStore`, never `settings.json`) / env fallback, and batch size (default
  64). Defaults mirror anti-slop (`scripts/anti-slop/embeddings.mjs`,
  `anti-slop.config.json`): model `qwen3-embedding-8b` via
  `https://opencode.ai/inference/go/openai/v1/embeddings`, key resolved from
  app-configured secret, `OPENCODE_API_KEY`, then the existing OpenCode session
  (`opencode auth export` / auth service). Any other OpenAI-compatible provider
  works by changing endpoint/model/key; no provider-specific SDK. The app-side
  TypeScript client mirrors the request/response shape rather than importing
  the script.
  - Dimensions: `dimensions` defaults to **1024** and is sent in the request;
    every returned vector must match it (otherwise the job fails with a clear
    error, FTS stays usable, and Settings points at the provider's fixed size).
    A provider that does not honor `dimensions` therefore needs its native size
    chosen explicitly. Store `model + dim` (and the endpoint/provider
    fingerprint) on every embedding row and in active index metadata.
  - Vector-space identity is an `embeddingFingerprint = hash(endpoint, model,
    dim)`. API key rotation alone does not change it. Changing endpoint, model
    or dimension means query vectors are no longer comparable with stored ones:
    the Settings save must show a **consent modal** before applying - it states
    that semantic recall will be rebuilt from canonical text, how many records
    will be re-embedded, and that FTS continues working meanwhile; Cancel keeps
    the old provider/embeddings unchanged. On confirm, build new-dimension
    embeddings/`vec0` via the outbox while serving FTS only, swap to the new
    index on completion, then remove old-model rows; a failed rebuild keeps the
    old rows/status for retry/rollback. First-time provider setup with no
    existing embeddings needs no modal.
  - Tests use a deterministic fake provider and a local fake OpenAI-compatible
    HTTP server (custom endpoint/model/dimensions) with no network.
  - Missing credential or provider failure never blocks memory writes or FTS
    recall: embedding jobs stay queued with retry/backoff and a visible status
    (degraded semantic recall), and are backfilled when a key/provider returns.
    Token/key handling stays in main and is never logged or returned to the
    renderer.

### Agent identity and global writes

Today `bot.id` is a profile identifier, not an authenticated principal. Session,
room, agent and project writes can be authorized from the resolved context
(bot id, room participant, project binding) plus the single local user. Agent
writes to `global` (and later shared multi-user scopes) need an identity model
before they can be enabled without cross-project pollution: stable principal
ids for user/agent/system, per-principal read/write grants per scope, explicit
user approval for promotion, and an audit trail (`author`, `source`, timestamps
already in the record). Until that exists, `global` is user-only, agent attempts
to write there require approval or are refused, and self-learning writes stay
`proposed` for review. Treat agent identity management as a prerequisite for
the global/self-learning phase, not as part of the storage migration.

## Retention defaults

Phase 4 adds pruning with explicit defaults and guards:

- Room events and harness events: keep at least the last 30 days or last 5,000
  events per room/session (whichever retains more), hard-capped at 20,000
  events per room/session. Never prune events needed to reconstruct pending
  approvals/questions: keep every event at or after the earliest start sequence
  of any non-terminal room task, and keep all events for rooms referenced by a
  non-terminal A2A task. Pending reconstruction reads `taskStartSeq` and event
  history (`a2a/pending.ts:44-85`), so pruning must run only against terminal
  rooms/tasks and preserve that floor.
- `harness_events` for a session whose `harness_sessions.state` is `'active'`
  are protected (never pruned) for the same reason: they are the event source
  the orchestrator replays; only `'closed'` sessions are subject to the age/size
  retention above. Harness events are transcript/event history, not a second
  source of truth for room state, so closed sessions can age out.
- A2A tasks: terminal tasks kept 90 days, at most 10,000 rows per exposure;
  non-terminal tasks are never pruned.
- Memory: expired records pruned on startup; tombstones kept until a future
  sync confirms deletion (or 180 days locally).
- Defaults live in one exported constants module and are covered by pruning
  tests; they are configurable later, not per-call magic numbers.

## Phases

### Phase 0 - Architecture and approval

Deliverable: this document, reviewed for blockers before code. Decide open
questions below.

### Phase 1 - App database and migrations

Outcome: one shared `AppDatabase` over `harness-orchestrator.db`, opened at
startup regardless of the harness flag, with a migration runner, connection
ownership, and central close.

- Add `resolveStorageRoot` + `userData/storage.json` bootstrap + env override;
  route all app-managed paths (core registries, DBs, credentials, tools,
  harness-workspaces, caches/config) through `storageRoot` instead of
  hard-coded `userData`; default resolution must keep existing paths unchanged.
- `AppDatabase` owns the connection; move harness schema into migration 1 with
  fresh-create + existing-DB adoption via `PRAGMA table_info`/`ALTER TABLE`.
  `createHarnessFoundation` accepts the shared `AppDatabase` in composition and
  an owned in-memory one for tests.
- Remove `HarnessStore.close()`; update `index.ts`, `a2a/service.test.ts`,
  `a2a/integration.test.ts`, `harness/store.test.ts`, `room-store.test.ts`.
- Add `schema_migrations`, `legacy_imports`, PRAGMAs, fail-closed startup error
  path, and the packaged Electron FTS5 probe.
- Keep `tools.db` and `schedules.db` unchanged; they may share the migration
  helper later.
- Tests: root resolution precedence (env > bootstrap > channel default), missing
  bootstrap defaults to userData, unwritable/missing configured path fails
  closed, second process/channel blocked by root lock, no remaining hard-coded
  userData paths, and default upgrade creates no new files outside userData.

#### Phase 1 implementation notes (2026-12-31)

- `main/storage/database.ts` opens the shared `AppDatabase`
  (`harness-orchestrator.db`) regardless of the harness flag; migration 1 in
  `main/storage/app-migrations.ts` creates the harness tables and `legacy_imports`
  and adopts older dev harness tables with `PRAGMA table_info` + `ALTER TABLE`.
  `schema_migrations` tracks applied versions; failures roll back and close the
  connection. PRAGMAs: WAL, `foreign_keys=ON`, `busy_timeout=5000`,
  `synchronous=NORMAL`.
- `main/storage/storage-root.ts` resolves `AGENT_STORAGE_ROOT` > channel
  `userData/storage.json` > channel userData default, validates/writes the root
  and fails closed on malformed bootstrap or unusable paths.
  `main/storage/storage-lock.ts` publishes `.agent-storage.lock` in the root
  atomically (temp file + `linkSync`, `wx` fallback), reclaims stale pids and
  blocks a second live owner. Known limitation: stale reclaim checks only PID
  liveness, so a PID recycled by an unrelated live process keeps the lock until
  that process exits (delete the lock file manually to recover). `index.ts` resolves the
  root and lock before `createServices`, shows a startup error and exits on
  failure, and releases the lock after closing the database on quit.
- All app-managed paths in `core.ts`, `composition.ts`, `mcp-wiring.ts`,
  `chat-stack.ts`, `harness/wiring.ts` and `schedules/composition.ts` now derive
  from `storageRoot`; Electron caches stay in userData. `Services.database` is
  closed centrally; `HarnessStore` no longer closes connections and
  `HarnessFoundation` owns a connection only when it opens one itself
  (`foundation.close()`).
- `scripts/checks/check-sqlite-runtime.mjs` (`pnpm run check:sqlite-runtime`)
  probes FTS5/SQLite in both Node and Electron's Node; both report SQLite 3.54.1
  with FTS5. `main/storage/sqlite-features.ts` exposes the in-process probe.
- Tests: `storage/database.test.ts` (fresh, reopen, old-shape adoption, rollback,
  ordering, FTS5), `storage-root.test.ts` (precedence, malformed, invalid paths,
  atomic bootstrap write), `storage-lock.test.ts` (lock/stale/release) and the
  existing harness/A2A suites updated for `foundation.close()`; 766 targeted
  main tests passed.

### Phase 2 - A2A durability, secrets and restart semantics

Outcome: A2A tasks survive restart; active-work cancel and input-required
preservation follow the contract above; the A2A bearer token is no longer
plaintext in `settings.json`.

- Implement the exposure-scoped SQLite `TaskStore` (`a2a_tasks`), list filters
  and pagination; construct it per exposure outside `createExposureRuntime` and
  pass it into the runtime.
- Change stop/apply behavior and rehydration as specified in the A2A restart
  contract; add runtime resume path or explicit persisted failure.
- Add generic `SecretStore`; migrate `a2aServer.token` out of `settings.json`
  with one-time migration; split A2A stored schema (token-free, LAN allowed) vs
  IPC write schema (`token`/`clearToken`), enforce LAN token at service start,
  return `tokenConfigured` read model, main-side copy; handle no-SafeStorage
  fallback.
- Tests: restart follows contract; LAN settings without stored token still read
  as LAN-enabled and report missing-token start error; cross-exposure isolation;
  list/pagination filters; token never returned to renderer/logged; settings
  file/repo has no plaintext; saved token survives restart when SafeStorage is
  available; memory fallback is explicit when not.

#### Phase 2 implementation notes (2026-12-31)

- Migration 2 `a2a-tasks-and-secrets` creates `a2a_tasks` (keyed by
  `(exposure_id, task_id)` plus context index) and `secrets`. `SecretStore`
  (`main/storage/secrets.ts`) encrypts each named value with the OS keychain via
  `SafeStorageCipher` and stores ciphertext in `secrets`; when the cipher is
  unavailable it keeps values in process memory only (`isPersisted` false) and
  deletes any prior row for that key so an old ciphertext cannot reappear later.
  `SecretCipher` moved to `main/storage/secret-cipher.ts` and is shared by the
  existing `CredentialStore`.
- `main/storage/a2a-token-migration.ts` runs once after app ready before IPC/A2A
  start: it reads legacy `a2aServer.token`, stores it through `SecretStore`
  (memory-only when no keychain), strips it from `settings.json`, and records
  `legacy_imports` source `settings:a2aServer.token`.
- Stored A2A settings are token-free and allow LAN without a token; the IPC write
  envelope carries top-level `token` / `clearToken` (`SetA2aServerInput`), and
  `A2aState` reports `tokenConfigured`, `tokenPersisted` and
  `secureStorageAvailable`. `a2a:copyToken` writes the stored token to the OS
  clipboard in main and never returns it. LAN minimum token length is enforced
  at service start from `SecretStore`.
- `A2aTaskStore` (`main/a2a/task-store.ts`) binds one exposure id per instance,
  stores SDK task JSON plus mirrored columns, supports context/status/timestamp
  filters (`statusTimestampAfter` is strict `>` and drops timestamp-less tasks),
  stable `updated_at DESC, task_id ASC` ordering, base64url cursor page tokens,
  `includeArtifacts`, and scoped load/list. The runtime manager builds a store
  per exposure and passes it into `createExposureRuntime`.
- Stop/apply/restart semantics: working tasks cancel their room task and persist
  canceled; input-required tasks are preserved on quit and on same-exposure
  apply (watcher stopped without canceling the room task), failed with a clear
  reason when an exposure is removed, retargeted, unavailable or stopping.
  Startup also fails suspended tasks whose exposure id disappeared while the app
  was closed, and a failed startup shutdown preserves suspended tasks. New
  runtimes rehydrate suspended tasks with a mirror/watcher sharing the request
  handler's event-bus manager so `CancelTask` after restart reaches the executor
  and cancels the room task. Follow-ups reopen a participant runtime from its
  stored session through `RuntimePool.resume` (requires `capabilities.resume`
  and the same native ref), restore the room's active task queue, and persist
  the task failed with `Runtime cannot resume: ...` when resume cannot answer
  the pending request. Out-of-band room answers use the same resume path.
- Tests added/updated: `storage/secrets.test.ts`,
  `storage/a2a-token-migration.test.ts`, `a2a/task-store.test.ts`,
  `shared/a2a-server.test.ts`, `a2a/settings.test.ts`,
  `ipc/handlers/a2a.test.ts`, plus A2A service/integration restart, retarget,
  removal, non-resumable and working-stop cases.

### Phase 2b - MCP server secrets

Outcome: MCP `environment`/`headers` values leave `settings.json` and resolve
from `SecretStore` at materialization, with missing secrets visible and skipped.
Scope, fallback and tests are detailed under Secrets above. It is tracked
separately so A2A durability does not depend on MCP schema/UI changes.

#### Phase 2b implementation notes (2026-12-31)

- Stored `McpServerConfig.environment`/`.headers` are name arrays; plaintext
  maps are rejected by `mcpServerConfigSchema`. Add-server input still accepts
  value maps and `McpRegistry.add` moves them into `SecretStore` under
  `mcp:<server>:env:<name>` / `mcp:<server>:header:<name>`, keeping only names.
- `main/storage/mcp-secrets-migration.ts` runs once at startup after the A2A
  token migration (shared `writeSettingsFile`), stores legacy plaintext maps in
  `SecretStore` (memory when no keychain), replaces them with name arrays, and
  records `legacy_imports` source `settings:mcpServers.secrets`; no values are
  logged. `wireBroker` waits for startup migrations before reconciling configs.
- `McpMaterializer` resolves names through `main/mcp/secrets.ts` before writing
  workspace config. A server with a missing secret is skipped, its stale
  workspace entry is removed, and the reason (`Missing stored secrets: ...`, no
  values) is kept in `McpMaterializer.issues()`; `mcp:list` merges it as a
  failed `McpServerInfo` row and the MCP settings rows display it.
- `settings.read()` now falls back the MCP block alone (alongside A2A) when
  persisted `mcpServers` is invalid, instead of discarding unrelated prefs.
- The add-server dialog notes keychain persistence and shows a session-only
  notice when `mcp:secretStorageAvailable` reports no keychain.
- Tests: `shared/mcp-settings.test.ts`, `mcp/secrets` via
  `materializer.test.ts`, `registry.test.ts`, `status.test.ts`,
  `storage/mcp-secrets-migration.test.ts`, plus settings fallback tests.

### Phase 3 - JSON domain data to repositories

Outcome: bots, roles, teams, projects, chats, session forks and A2UI feed live
in the app DB; existing JSON files import once.

- One repository at a time; keep public async registry APIs stable; per-domain
  repository-or-JSON selection from `legacy_imports`; startup import tests,
  corrupt-file fallback tests, restart idempotency, wrong-path tests.
- Apply the relational-vs-JSON rule per domain: columns for identity, links,
  names/order, timestamps and queried/constrained fields; JSONB document columns
  (SQLite `jsonb()` BLOB / Postgres `jsonb`, one canonical typed shape) only for
  nested or variable payloads read/written whole. Do not mirror column data
  inside the JSON document.
- Serialize `SettingsService` writes; leave `settings.json` as config with
  secrets removed.
- Decide on schedule definitions after edit-race needs are measured; keep run
  log in `schedules.db`.

#### Phase 3 implementation notes (2026-12-31)

- Migration 3 (`domain-repositories`) creates `bots`, `roles`, `teams`,
  `projects`, `chats`, `session_forks`, `a2ui_surfaces` and `a2ui_actions`.
  JSON document columns are `BLOB` written with `jsonb(?)` and read with
  `json(column)`, matching Postgres `jsonb`; adapters own encode/decode.
- Canonical relational-vs-JSON split per domain:
  - Bots: identity/name/color/workspace/created/role/preset/order columns;
    JSONB `model_json`, `profile_json` (profile without `roleID`, never
    mirrored) and `appearance_json` (avatar/background presence preserved).
  - Roles: identity/text/builtin/order columns; JSONB `tool_policy_json`,
    `permission_rules_json`, `skill_ids_json`.
  - Teams: identity/name/brief/preset/timestamps/order; JSONB `members_json`.
  - Projects: identity/name/folder/brief/timestamps/order; JSONB `teams_json`,
    `agents_json`, `participants_json`.
  - Chats: identity/name/workspace plus indexed relational `session_id`,
    `bot_id`, `project_id`, team scope, brief, custom-roster flag, timestamps
    and order; JSONB `teams_json`, `participants_json`.
  - Session forks: fully relational (`seq`, `fork_id`, `source_id`, `mode`
    check, `created_at`) with source/fork indexes; replacement re-appends at
    the end, and duplicate imported rows keep their recorded order.
  - A2UI: surfaces/actions keep session/title/status/error/ids/timestamps/order
    relational; JSONB `messages_json`, `surface_ids_json`, `context_json`.
- Repository ports (`storage/domain-ports.ts`) are async, Electron- and
  `node:sqlite`-free; SQLite adapters live under `storage/sqlite/`, legacy JSON
  adapters under `storage/json-domain-adapters.ts`. Registries/stores accept an
  optional repository and keep their old constructor signatures/JSON behavior
  when none is passed; `ChatStore` exposes `list/save/remove` over either.
- `storage/domain-storage.ts` (`migrateLegacyDomains`) runs each import from
  its documented path and returns the SQLite repository only when the marker
  exists: `json:bots`, `json:roles`, `json:teams`, `json:projects`,
  `json:chats`, `json:session-forks`, `json:a2ui`. Absent/malformed files mark
  imported with zero rows (malformed warns); rows the old readers tolerated get
  the same defaults (bot profile defaults, empty/missing scalar fallbacks),
  while unrepresentable rows (missing id or filesystem path, invalid nested
  member/participant/A2UI row) log a warning and leave no marker. Non-parse I/O or write errors
  likewise leave no marker and keep the legacy JSON store authoritative for
  that domain that run. Import transactions insert rows and the marker
  together, so restart is idempotent and later legacy-file edits are ignored.
- `SettingsService` read-modify-write mutations are queued so concurrent
  preference writes cannot overwrite each other; `settings.json` remains
  versioned config without secrets.
- Tests: `storage/sqlite/domain-repositories.test.ts` (round-trip and JSONB/
  column storage), `storage/sqlite/feed-forks.test.ts`, `storage/sqlite/
  registries.test.ts` (reopen persistence without legacy files), and
  `storage/domain-imports.test.ts` (startup import of every domain, exact paths,
  restart idempotency, absent/malformed/wrong-shape files, I/O retry, write
  error rollback, legacy fallback), plus settings serialization test.

### Phase 4 - Retention, compaction and backup

Outcome: unbounded logs and task rows do not grow forever; storage can be
moved and backed up safely.

- Add pruning with the retention defaults and active-task guard above.
- Local backup/export path (`VACUUM INTO` snapshot or closed-file copy); no
  sync/remote backup yet. Pruning tests cover the pending-reconstruction floor.
- Storage location UI + move/restart orchestrator (copy, verify, atomic
  `storage.json` switch, old copy preserved, existing-folder confirmation) with
  tests for copy failure/rollback; reuse `chooseWorkspaceFolder` for the folder
  picker in the Settings pane.

#### Phase 4a implementation notes (2026-12-31)

- `storage/retention.ts` exports the single `RETENTION_DEFAULTS` /
  `RetentionPolicy` source: 30 days / min 5,000 / max 20,000 events per
  room/session, 90 days / max 10,000 A2A tasks per exposure.
- `storage/retention-prune.ts` (`pruneRetention`) runs in one transaction and:
  - keeps events within the age window union the newest per-owner minimum, then
    hard-caps non-protected events at the maximum;
  - protects active (or unbound) `harness_sessions` entirely; only `closed`
    sessions age out;
  - for rooms with non-terminal `harness_tasks`, keeps every event at or after
    the earliest task `task` event sequence (protects the whole room when that
    start cannot be found); preserves all events for rooms referenced by a
    non-terminal `a2a_tasks` row's `metadata.a2a.roomId`;
  - keeps non-terminal A2A task states (`submitted`, `working`,
    `input-required`, `auth-required`, unspecified) forever; terminal tasks
    (`completed`, `failed`, `canceled`, `rejected`) must be within 90 days and
    within the per-exposure row budget after non-terminal rows.
- `storage/maintenance.ts` runs pruning from `createServices` before services
  open, logs nonzero counts, and keeps startup alive if maintenance fails.
- `storage/backup.ts` creates local database snapshots with `VACUUM INTO`
  (`createDatabaseBackup` refuses an existing target and verifies
  `PRAGMA integrity_check`; `backupAppDatabase` picks a unique timestamped file
  under `<storageRoot>/backups/`). No sync/remote backup.
- `storage/storage-move.ts` + `storage-move-fs.ts` implement the move/restart
  orchestrator without UI:
  - `requestStorageMove` validates the target (absolute, non-overlapping),
    detects existing Agent_ data, requires an explicit `existingChoice`
    (`use`/`start-fresh`/`move`), and records `pendingMove` in `storage.json`
    without touching the current pointer; `cancelPendingStorageMove` clears it.
  - `completePendingStorageMove` runs in `index.ts` before resolving/opening
    services and holds the source storage lock across the apply: `move`
    checkpoints top-level `.db` WALs (failing if a checkpoint is busy), copies
    only app-managed entries (`STORAGE_APP_ENTRIES`; Electron profile files
    like `Cache`/`Local Storage`/`storage.json`, the live lock and SQLite
    WAL/SHM sidecars stay behind) without overwriting unknown target entries,
    verifies file sizes and copied app DB integrity, and atomically writes
    `storageRoot`; a target currently locked by another live process is refused;
    `adopt` probes the
    target writable and verifies its app DB before switching to existing target
    data; `fresh` probes/creates an empty target. Existing target data is
    archived to a sibling `.before-move-<stamp>` directory when overwriting;
    symlink/junction paths normalize through their nearest existing ancestor
    before overlap checks and copying, and a missing source root fails a copy
    move without switching (adopt/fresh do not read the source and still
    complete). Any failure
    cleans partial copies/restores archived target data, leaves the source and
    pointer intact, retains the pending move for retry, and is shown via
    `dialog.showErrorBox`; if resolving the new root, acquiring its lock or
    opening services fails right after a switch, the pointer is restored to the
    previous root. The old storage copy is always kept.
- Tests: `storage/retention-prune.test.ts`, `storage/backup.test.ts`,
  `storage/storage-move.test.ts`.

#### Phase 4b implementation notes (2026-12-31)

- Main: `storage/storage-service.ts` (`StorageService`) backs the Settings
  surface: reports the effective root, default userData root, precedence source
  (`env`/`bootstrap`/`default`) and pending move; inspects candidate folders;
  records and cancels pending moves through the Phase 4a orchestrator. IPC
  channels: `storage:info`, `storage:inspectTarget`, `storage:requestMove`,
  `storage:cancelMove`, `storage:restart` (relaunch then quit). Shared contract
  lives in `shared/storage-settings.ts` and is exposed on `window.api`.
- Renderer: new top-level Settings > Storage tab
  (`renderer/src/components/settings/storage-settings.tsx` plus
  choice/pending/path/flow submodules and `stores/storage-actions.ts`). Shows
  the current folder and source, reuses `chooseWorkspaceFolder` for picking,
  records a direct move for empty/new folders, requires an explicit
  use/start-fresh/move choice for folders that already hold Agent_ data (inline
  radio group, no preselection; whole-folder archival disclosed), shows pending
  move details with Restart now / Cancel move, keeps the restart lock while the
  app shuts down, disables move actions under `AGENT_STORAGE_ROOT`, and
  refreshes authoritative `storageInfo()` after rejected or stale requests.
- Tests: `storage/storage-service.test.ts`,
  `ipc/handlers/storage.test.ts`,
  `components/settings/storage-settings.dom.test.tsx`.

### Phase 5 - Memory store and vector retrieval

Outcome: explicit scoped memory for regular chats, rooms and schedules with
hybrid FTS + sqlite-vec recall from day one and a forget/tombstone path.

- Schema + repository + `MemoryService` + `MemoryContext` resolution at the
  OpenCode chat bridge, room host tools, scheduler and UI; FTS5 with LIKE
  fallback; `memory_embeddings` + `memory_vec` (`sqlite-vec`) + embedding job
  outbox/worker; tests for scopes (session/room/agent/project/global), hybrid
  ranking/tie-break, pending/failed embeddings falling back to FTS, expiry,
  forget/tombstone, cross-scope isolation, VACUUM stability and both
  vector/fallback paths (deterministic fake provider).
- Probe `sqlite-vec` loading in Node tests and packaged Electron; package the
  extension binary via `electron-builder.yml`; brute-force cosine fallback if
  loading fails. Document the LanceDB `VectorIndex` adapter as a later option
  only.
- Host tools `memory_remember` / `memory_recall` (plus `memory_forget` only for
  user/approval paths); citations and UI/list visibility later. Agent `global`
  writes are user-only until agent identity exists.
- Embedding provider config: configurable OpenAI-compatible endpoint/model/key,
  default `qwen3-embedding-8b` through OpenCode Go (mirroring anti-slop), key in
  `SecretStore`/env/OpenCode auth, default `dimensions: 1024` validated and
  recorded, degraded FTS-only status when unavailable; tests use a deterministic
  fake provider and a fake OpenAI-compatible HTTP endpoint. Settings section for
  the provider lives in Settings; changing endpoint/model/dimension with
  existing embeddings opens the consent modal (UI via ui-designer/ui-builder/
  ui-critic) and runs the backfill/rebuild; tests cover confirm, cancel,
  fingerprint unchanged on key rotation, and failed rebuild rollback.

#### Phase 5 implementation notes (2026-12-31)

- **Storage (Slice A):** migration 4 creates `memory_records`, contentful
  `memory_fts` keyed by explicit `rowid = seq` (`seq UNINDEXED, text`),
  content-free `memory_tombstones`, `memory_embeddings` keyed by
  `(record_seq, fingerprint)` (instead of `(record_seq, model)` so old and new
  models can coexist during a rebuild), `memory_embedding_jobs` outbox and
  `memory_embedding_meta(id=1)`. `SqliteMemoryStore` implements scoped lexical
  recall with FTS5/`LIKE` fallback, like/forget/expiry deletion deletes FTS,
  embeddings and vec rows and writes a content-free tombstone (180-day prune);
  `MemoryService` validates scopes, resolves scope ids from context, makes
  global writes user-only, and supports explicit `supersedes` within a scope,
  user-only `promote`/`archive`/`forget` and startup `pruneExpired`.
- **Embeddings and hybrid recall (Slice B):** `sqlite-vec@0.1.9` is unpacked
  from asar (`electron-builder.yml`); `SqliteMemoryVectorIndex` uses `vec0`
  KNN with iterative k-expansion for filtered scopes and falls back to JS cosine
  over stored vectors if the extension cannot load. Embedding identity is
  `hash(endpoint, model, dim)`; keys resolve `SecretStore` `embedding.apiKey`,
  then `OPENCODE_API_KEY`, then `opencode auth export` (cached TTL/negative
  backoff, never logged/returned). `OpenAiEmbeddingProvider` talks the
  OpenAI-compatible `/embeddings` protocol (batch 64 default). Writes queue
  outbox jobs in the record transaction; `MemoryEmbeddingWorker` drains them
  with exponential retry/backoff, leaves jobs untouched while the provider is
  missing or `embeddingsEnabled` is false, discards an in-flight batch if the
  provider fingerprint changes, and awaits in-flight work on `stop()`.
  `fuseRecall` uses reciprocal-rank fusion. Settings > Memory saves provider
  config and a write-only API key; changing endpoint/model/dimensions with
  existing embeddings opens a consent modal and rebuilds in the background while
  the old index keeps serving recall; a failed rebuild keeps the old rows and
  reverting to the active fingerprint clears stale jobs without re-embedding.
  Key rotation never changes the fingerprint. Startup prunes expired memory,
  reconciles `memory_vec` from active embeddings, then starts the worker.
  `pnpm run check:sqlite-runtime` probes FTS5/JSONB strictly and sqlite-vec
  optionally in Node and Electron (`--packaged` after `build:unpack`); it is a
  gate in `anti-slop.config.json`. Cost and off-switch notes live in
  `docs/COST.md`.
- **Host tools, context and forget (Slice C):** `MemoryContextResolver` resolves
  each invoking session in main: live room participant (`PeerRoomOrchestrator.
  participants`, a `RoomParticipantIndex` over the runtime pool and rooms),
  then scheduler session links (bounded `MemorySessionLinks`, set by
  `ScheduleRunner` before `prompt`, deleted on rotation and failure, pruned
  with retired sessions), then durable chat links, then a plain-session agent
  fallback (`SessionAgentResolver`). Room project scope matches the room's
  `projectFolder` to a project id; principals are agents keyed by bot id or
  room participant handle. `memory_remember` and `memory_recall` are exposed
  through the `memory` OpenCode directory bridge and the `HostToolRegistry`
  (Claude/ACP room sessions). Scope ids always come from context; omitted scope
  defaults to room inside a room else session; global writes are refused for
  agents. `memory_forget` is deliberately not an agent tool: the only entry is
  the user-principal IPC channel `memory:forget` (`DesktopApi.memoryForget`).
  Codex room participants do not receive memory tools in Phase 5 (Codex dynamic
  tools are still delegate-only; revisit with Phase 5b/Codex tool parity).
- **Settings UI (Slice D):** Settings now has a **Memory** tab after Updates
  (`memory-settings.tsx` plus model/controller/fields/status helpers). It edits
  endpoint, model, dimensions, batch size and the semantic-recall toggle;
  accepts a write-only API key and can clear/keep a stored key; shows recall
  status (ready/degraded/rebuilding/disabled), degraded reason, credential
  source, sqlite-vec/cosine and FTS5/LIKE backends, active index details,
  counts, job summary and rebuild-pending state. Save sends only dirty parts:
  key-only rotation sends only `apiKey` (or `clearApiKey`), never `settings`,
  so it needs no rebuild; changed settings send the full normalized settings
  object. Changing endpoint/model/dimensions with existing embeddings opens the
  `memory.rebuild-consent` confirmation (shared `ConfirmDialog`, listed in
  `docs/UI.md` and `docs/SURFACES.md`); Cancel keeps the old provider, Confirm
  resends the frozen payload with `confirmRebuild: true`, and errors stay in the
  dialog. The page loads status on mount, discards an unsaved draft on tab
  switch, and keeps persisted status in the app store across switches. IPC
  returns only allowlisted degraded reason codes (`no-credential`,
  `jobs-failing`), never raw provider errors; the page maps them to localized
  reasons. An additive `scrollable` option on `ConfirmDialog` bounds the consent
  dialog to the viewport so long endpoints cannot push actions offscreen.
- **Known follow-ups from review:** records written before Slice B (for example
  from Slice A) with no outbox job or embedding are not automatically backfilled
  at startup until a record is rewritten or provider settings change; a failed
  `enqueueAll` after a settings save can leave a rebuild pending with no jobs
  (saving again recovers); a missing key with a configured OpenCode CLI can
  spawn `opencode auth export` once per negative-cache window (30s) on recall;
  memory/schedule composition still wire two instances of the same
  `SessionAgentResolver` lookup (extract a shared factory if they drift).
  Room participants use `room:<roomId>:<handle>` as their `agent` scope id so
  same-named handles in different rooms do not share agent memory. Recall tool
  payloads cap each record's text at 8,000 characters and the response near
  32,000 characters; the full record remains in the store.

### Phase 5b - Self-learning candidates (after Phase 5)

Outcome: a reviewable self-learning path on top of the same memory store.

- Candidate writes (`status: 'proposed'`, confidence, source) and explicit
  promote/archive; optional feedback/usage signals; no autonomous prompt edits.
- Agent identity/permission grants are required before agents can write
  `global` records.
- Re-embedding/reindexing when the embedding model changes uses the outbox
  worker; no separate vector store.

#### Phase 5b implementation notes (2026-12-31)

- **Candidates and feedback (backend):** `MemoryLearningService`
  (`main/memory/learning.ts`) owns `propose` (forces `status: 'proposed'`,
  default confidence 0.5, reuses `MemoryService.remember` validation and
  source/scope rules), `listCandidates` (user/system only, non-expired
  proposed records across scopes, newest first, default limit 100/max 200) and
  `recordFeedback` (records `metadata.feedback` helpful/unhelpful counters and
  `lastAt` for active, non-expired records visible to the caller, preserving
  other metadata and incrementing atomically in one transaction; no automatic
  promotion; proposed/archived/expired ids are rejected so feedback cannot be
  used to read non-recall content back). Cross-scope status listing and
  metadata updates use the
  separate `MemoryReviewStore` port and `SqliteMemoryReviewStore` adapter so
  the core `MemoryStore` port stays focused; migration 5 adds
  `memory_records_status_updated(status, updated_at DESC, seq DESC)` for the
  cross-scope candidate listing. Host tools now include
  `memory_propose` and `memory_feedback` alongside `memory_remember` /
  `memory_recall` in the OpenCode memory bridge and Claude/ACP host registry
  (Codex room participants remain out of scope). `memory_propose` derives
  source from the room/session context, defaults scope to room-in-room or
  session, refuses `global` for agents, and supports `supersedes`; core storage
  archives a superseded target only when the replacement is active, so a
  proposed candidate does not hide existing memory until promoted. Settings
  candidate review uses `MemoryLearningService.promoteCandidate` /
  `archiveCandidate`, which atomically transition only a non-expired record
  still in `proposed` (applying any `supersedes` archive in the same
  transaction); a stale row whose candidate was already superseded/archived,
  expired or is no longer proposed is rejected instead of reactivating it or
  archiving its supersedes target, and the UI offers Refresh to reconcile. Generic `MemoryService.promote`/`archive` remain user/system-only
  status changes; agent calls are still refused. User-only IPC adds
  `memory:listCandidates`, `memory:promote` and `memory:archive`
  (`window.api.memoryListCandidates` / `memoryPromote` / `memoryArchive`) with
  validated inputs routed through the candidate review methods. Candidate
  writes queue embeddings through the existing
  outbox worker; no separate vector store and no prompt-file edits exist.
  Global memory remains user-only: agent identity/permission grants remain an
  open prerequisite before agents can write `global` records.
- **Review UI:** Settings > Memory adds a **Proposed memories** section
  (`memory-settings-candidates.tsx`, `use-memory-candidates.ts`,
  `memory-candidates-model.ts`) below the settings form/status and mounted
  independently of the settings load. It calls
  `window.api.memoryListCandidates({ limit: 200 })` on mount/Retry/Refresh and
  handles loading (`role=status`), generic localized load error with Retry,
  empty state, list, and a limit notice when 200 records are returned. Each
  divider-separated row shows the complete whitespace-preserving text in a
  focusable bounded scroll region, localized kind/scope+id/author+id/
  confidence/source citation/updated time/helpful+unhelpful counts (absent
  optional values omitted; malformed values shown as `Unavailable`), and
  **Promote to active** / **Archive** actions with contextual accessible names
  and error association. The local hook tracks per-row pending and error state
  with synchronous duplicate guarding; both row buttons lock while that row is
  pending, only the initiating button shows its progress label, other rows stay
  actionable, and concurrent rows are supported. Loads are generation-guarded
  against stale responses; decided IDs are filtered from in-flight loads so a
  racing load cannot reinsert a promoted/archived candidate; unmount guards
  prevent late updates. Success removes only that row, clears and republishes a
  contextual announcement in a candidate-owned polite live region, and moves
  focus to the next/previous row action or the heading only when focus was in
  the removed row. Failures retain the row, show a generic localized error and
  offer Refresh to reconcile; raw backend errors are never rendered. No new
  modal or `@surface` was added (`docs/UI.md` modal inventory and
  `docs/SURFACES.md` unchanged). Tests:
  `memory-candidates-model.test.ts` and `memory-candidates.dom.test.tsx` cover
  formatting, independent loading, states, actions, races, long text,
  accessibility and focus; real-layout screenshot verification was not
  available (structural DOM/class assertions only).

### Phase 6 - Postgres adapter and headless server

Outcome: repository contracts run on Postgres for the headless server.

- Decided (2027-01-01): the first headless Postgres scope covers the
  already-async domains only - registries, A2A tasks and memory. Rooms and the
  harness stores stay desktop SQLite-only until a later slice converts their
  synchronous stores and orchestrator callers (`snapshot`/`listRooms` call
  sites) to async ports; do not add a second parallel repository.
- Keep the first headless server boundary open to later server-sent client
  configs, human multiplayer (the chat layer owner is still to be decided),
  task boards and secure peer-to-peer transport.
- Future transport note: a NetBird layer is a candidate (sidecar or WASM in
  the Agent_ desktop app, with the server acting as controller) to secure
  peer-to-peer communication without building a custom VPN stack.
- Separate `apps/server`/package boundary later; Postgres migrations and pool;
  contract test suite against both adapters in CI.
- Never import Postgres in desktop; desktop remains SQLite-only.
- `pgvector` indexes for memory embeddings behind the same `MemoryStore` port.

#### Phase 6 implementation notes (2027-01-01)

- **Shared async contracts and adapters:** `A2aTaskRepository`
  (`main/storage/a2a-task-repository.ts`) owns the exposure-scoped task port,
  shared list filter/cursor response and `exposureTaskStore`; desktop
  `A2aTaskStore` delegates to `SqliteA2aTaskRepository` (`storage/sqlite/
  a2a-tasks.ts`) and the headless adapter is `PgA2aTaskRepository`. Domain row
  mappers, ordered write values and JSON helpers live in shared
  `storage/domain-rows.ts`, `storage/domain-write-values.ts` and
  `storage/json-value.ts` so SQLite and Postgres adapters do not carry duplicate
  conversion code.
- **Memory ports:** `MemoryVectorIndex` (`storage/memory-vector-port.ts`) is
  now the coordinator/worker/settings dependency; SQLite keeps
  `SqliteMemoryVectorIndex` and the headless server adds
  `PgMemoryVectorIndex` over pgvector `<=>` cosine search. Shared
  `MemoryStoreBase`, `MemoryReviewStoreBase` factory, row mapping and feedback
  helpers keep read/list/status/feedback behavior identical across adapters;
  `MemoryLexicalBackend` includes `tsvector` (desktop settings still reports
  only its own SQLite backends).
- **Postgres layer (`src/server/postgres/`):** `database.ts` owns the `pg`
  pool, transaction wrapper and INT8 number parser; `migrations.ts` runs
  ordered versioned migrations in transactions and records `schema_migrations`.
  Migration 1 creates the `vector` extension in `public`, registry tables,
  `a2a_tasks`, memory tables with a GIN `to_tsvector('simple', text)` index,
  JSONB documents, BIGINT epoch timestamps and BIGSERIAL sequences. Adapters
  cover bots, roles, teams, projects, chats, forks, A2UI, A2A tasks, memory,
  review and embedding outbox; secrets are not persisted in Postgres yet
  (headless uses an env/secret-manager `SecretStore`).
- **Headless boundary:** `src/server/headless/storage.ts` exports
  `createPostgresStorage` and `openHeadlessStorage`, which opens the pool, runs
  migrations fail-closed and returns the repository bundle. It imports no
  Electron and no `node:sqlite`; desktop import-boundary rules forbid
  `src/main`, `src/preload`, `src/renderer` and `src/shared` from importing
  `src/server`, and ESLint forbids `pg` outside `src/server` and `node:sqlite`
  inside it. The separate `apps/server` package and HTTP API remain later work,
  leaving room for server-sent client configs, multiplayer chat ownership, task
  boards and NetBird transport.
- **Contract tests:** `main/storage/contracts/` registers one shared suite for
  registries, A2A tasks, memory core/review/embeddings and vector search.
  `storage/sqlite/storage-contracts.test.ts` runs it on SQLite every run;
  `server/postgres/storage-contracts.test.ts` runs it when
  `AGENT_TEST_DATABASE_URL` points at a Postgres database with `pgvector`
  available (each run uses a temporary schema and `search_path`). CI starts a
  `pgvector/pgvector:pg16` service container and sets that variable. Review
  feedback hardened Postgres concurrency: memory status transitions and
  feedback increments lock their row with `SELECT ... FOR UPDATE` and check the
  conditional update row count, `close()` is idempotent, and outbox enqueue and
  expiry pruning are set-based statements. Vector search on Postgres uses
  brute-force filtered pgvector distance for now; adding a dimension-specific
  HNSW/IVFFlat index is a later tuning step. Desktop retention/legacy imports
  remain SQLite-only. `pg`/`@types/pg` are installed at the root only for the
  server boundary and contract tests.

## Open questions

1. Should the app database keep the `harness-orchestrator.db` filename or be
   renamed once via a migration (e.g. `agent-underscore.db`)? Recommendation:
   keep the path now, revisit at package split.
2. Memory write policy: explicit tool/user writes only, or also automatic
   candidate summaries from sessions/rooms? Recommendation: explicit active
   writes first; later candidate (`proposed`) summaries with review.
3. Schedule definitions: keep JSON hand-editable or move with the other
   registries? Recommendation: keep JSON for now; revisit if concurrent editors
   race.
4. Phase 6 headless scope: **decided** (2027-01-01) - start headless with
   registries/A2A tasks/memory only; convert harness/rooms to async ports in a
   later slice. Keep future server-sent client configs, human multiplayer chat
   layer, task boards and a NetBird sidecar/WASM transport layer in mind.
5. Agent identity: when global agent writes/self-learning are scheduled, what
   is the principal/credential model for agents (local profile id as principal
   vs explicit agent accounts/grants)? Needed before `global` agent writes;
   project/agent/session/room memory can ship without it. Phase 5b keeps global
   agent writes refused until a grant model exists.
6. Embedding provider: **decided** - configurable OpenAI-compatible endpoint
   (default `qwen3-embedding-8b` through OpenCode Go, matching anti-slop),
   default dimension **1024** with optional per-provider override; providers
   with fixed native dimensions validated and require choosing their size.
   Endpoint/model/dimension changes require the consent modal and full rebuild.
