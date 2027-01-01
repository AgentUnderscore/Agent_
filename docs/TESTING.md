# Testing

Status: test discipline, coverage ratchet and the regression map are in place.
The suite runs under Vitest with jsdom DOM tests and static contract gates; a
real Electron smoke/E2E layer is planned but not built yet.

## Quick commands

| Command                        | What it runs                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `pnpm exec vitest run <paths>` | Targeted tests while developing                                                     |
| `pnpm test`                    | `check:ipc` + `check:surfaces` + the full Vitest suite                              |
| `pnpm run test:coverage`       | Full suite with v8 coverage and the threshold ratchet                               |
| `pnpm run test:watch`          | Vitest watch mode                                                                   |
| `pnpm run gates`               | Every blocking anti-slop gate **plus** the `test-discipline` and `tests` repo gates |
| `pnpm run verify`              | `typecheck` + `lint` + `gates` (which includes the full suite)                      |
| `pnpm run build`               | Typecheck and production build                                                      |

Git hooks:

- **pre-commit** runs the fast staged-file anti-slop checks. It does not run
  tests; run targeted tests yourself as you develop.
- **pre-push** runs the hookable gates, then `lint`, `typecheck` and `test`
  through `scripts/anti-slop/run-project-checks.mjs`.

CI (`.github/workflows/anti-slop.yml`) installs the lockfile, then runs
`gates` (with tests), `lint`, `typecheck`, `test:coverage` and the
component-index check.

Storage contract tests (`src/main/storage/contracts/`) run against SQLite on
every test run. The same suite runs against Postgres when
`AGENT_TEST_DATABASE_URL` points at a database with `pgvector` available, for
example `postgres://postgres:postgres@localhost:5432/postgres` after starting a
`pgvector/pgvector` container; without the variable that file is skipped.

## Test layers

1. **Pure unit tests** (`*.test.ts`, Node environment). Logic, parsers,
   stores, state machines, validators, policy objects.
2. **DOM tests** (`*.dom.test.tsx`, `// @vitest-environment jsdom`). React
   components through `@testing-library/react` and `@testing-library/user-event`;
   shared polyfills live in `src/renderer/src/test/setup-dom.ts`.
3. **Main-process service/wiring tests** (`src/main/**/*.test.ts`). Services,
   bridges, adapters and wiring tested through their public surface with
   explicit fakes (`BrowserService`, browser tool bridge, settings, MCP broker,
   OpenCode adapter, schedules, tools, etc.). The static `check:ipc` gate and
   its tests pin the IPC/preload channel contract.
4. **Gate tests** (`scripts/checks/*.test.mjs`). Repo-owned checks are tested
   like production code.
5. **Electron smoke/E2E** (not built yet). Real launch, preload bridge and
   native browser view flows remain a gap until the planned isolated smoke
   suite lands.

Tests are colocated with the code they cover: `foo.ts` -> `foo.test.ts`,
`Component.tsx` -> `Component.dom.test.tsx`. A test file must match the
`include` globs in `vitest.config.mts`; the `test-discipline` gate fails on
orphans so a suite can never sit on disk without running.

## Rules

### Bug fixes: regression test first

1. Reproduce the bug in a test that fails against the current code.
2. Watch it fail for the reported reason, then fix the code.
3. Name the test for the broken behaviour, not the internal method.
4. Mention the regression in the commit body and run the targeted file, then
   the full `pnpm run gates`.

If the bug cannot be reproduced at the unit/DOM/fake seam (for example it needs
real Electron window or OS behaviour), add the nearest failing test at the
closest seam you can reach and say in the commit or task report why an E2E test
was not possible. Never land a bug fix with no test and no stated reason.

### Features and behaviour changes

Cover:

- the new public behaviour and its happy path;
- state transitions and lifecycle cleanup (create, switch, dispose, reconnect);
- error, timeout, abort and boundary-validation paths;
- refusal/security paths when the change touches a `review.riskPaths` area
  (browser, IPC/preload, credentials, MCP, terminal, computer, tools, OpenCode,
  screening, shared API);
- defaults and persistence for settings;
- refusal and fallback ordering where two rules could both apply.

When a change alters existing behaviour, cite or add the characterisation test
that pins the old contract in the review prompt.

### Refactors

Before moving behaviour, add or identify characterisation tests that pin the
current public contract. Tests should stay green across a behaviour-preserving
refactor; if one must change, the refactor changed behaviour and needs a
separate justification.

### Writing good tests

- **Assert behaviour, not internals.** Break the test mentally by refactoring
  without changing behaviour: if it fails, rewrite it against the public
  surface. Calls at an external boundary (Electron `webContents`, IPC payloads,
  timers) are contract and fair to assert.
- **Watch a new test fail once.** For a regression test, run it against the
  unfixed code. For a new feature assertion, briefly break the expectation or
  verify the negative case; a test that has never failed may verify nothing.
- **Never weaken an existing assertion to make a test pass.** Fix the code, or
  if the assertion is genuinely wrong, replace the test and say which and why.
- **One behaviour per test; table-driven cases over near-identical copies.**
- **Reuse fixtures and factories.** Tests follow the same reuse-before-create
  rules as production code: a second hand-copied setup is extraction time, not
  a third copy. Shared renderer helpers live under `src/renderer/src/test/`;
  main-process tests keep a local `setup()`/fake helper unless a real second
  consumer appears.
- **Fake timers for time.** Use `vi.useFakeTimers()` and restore with
  `afterEach(() => vi.useRealTimers())`; never sleep or depend on real elapsed
  time.
- **No focused tests and no silent skips.** The `test-discipline` gate fails on
  `it.only`, `test.only`, `describe.only`, `fit`, `fdescribe` and on `.skip` /
  `xit` / `xdescribe` unless the line carries `// allow-skip: <reason>`.
  Conditional `skipIf(...)` is allowed. To run one test locally, pass the file
  and `-t` to Vitest instead of committing `.only`.
- **Do not write tests to hit a coverage number.** A hollow test that executes
  code without checking a behaviour is worse than the gap it hides.

## Coverage ratchet

`vitest.config.mts` configures `@vitest/coverage-v8` over `src/**/*.{ts,tsx}`.
Excluded: test files, declarations, renderer test helpers, vendored shadcn UI
(`src/renderer/src/components/ui/**`), and the vendored highlighter/mobile hook
files listed in `anti-slop.config.json`.

Thresholds live in `vitest.config.mts` and are a **ratchet**: they sit at the
measured floor, so an untested new module or a deleted test lowers the score
and fails `pnpm run test:coverage` (run in CI). Raise them when an area gains
real tests; never lower them without an explicit owner decision recorded in the
commit that does it. The numbers are a regression alarm, not a target; quality
is judged by the review rules above.

## Flaky tests

A flaky test is a bug. Fix the cause (fake timers, explicit await, isolated
temp dirs, stable ordering) or delete a test that cannot be made reliable; do
not park it behind `.skip` without an `allow-skip` reason and a follow-up
owner. A CI failure that cannot be reproduced locally is `suspected` until the
exact failing command/output is captured.

## Regression map

Critical user and safety journeys and the suites that pin them:

| Area                                        | Primary suites                                                                                                                                                                                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser per-session lifecycle and takeover  | `src/main/browser/service.test.ts`, `bridge-tools.test.ts`, `bridge.test.ts`, `drive.test.ts`, `drive-guard.test.ts`, `wiring.test.ts`, `human.test.ts`, `src/renderer/src/components/tools/browser-pane.dom.test.tsx`, `src/shared/browser.test.ts`                          |
| Browser idle memory policy                  | `src/main/browser/memory.test.ts`, `src/main/browser/service.test.ts` (throttle, discard, restore, LRU, in-flight protection, 30s timeout, tombstone regression)                                                                                                              |
| Prompt-injection screening                  | `src/main/screen/screen.test.ts`, `src/main/screen/deterministic/library.test.ts`, `src/main/screen/chunk.test.ts`, `src/main/browser/bridge-tools.test.ts`, `src/main/settings.test.ts`, `src/renderer/src/components/settings/screen-settings.dom.test.tsx`                 |
| IPC/preload contract                        | `scripts/checks/check-ipc.mjs` gate, `scripts/checks/check-ipc.test.mjs`, `src/shared/contracts.test.ts`                                                                                                                                                                      |
| Settings defaults and persistence           | `src/main/settings.test.ts`, `src/shared/*.test.ts`, `src/renderer/src/components/settings/*.dom.test.tsx`                                                                                                                                                                    |
| Chat transcript, turn grouping and composer | `src/renderer/src/components/chat/turn-groups.test.ts`, `transcript.dom.test.tsx`, `composer-input.dom.test.tsx`, `send-queue.test.ts`, `tool-run.test.ts`, `src/renderer/src/stores/event-reducer.test.ts`                                                                   |
| A2UI feed, catalog and actions              | `src/shared/a2ui*.test.ts`, `src/main/a2ui/*.test.ts`, `src/renderer/src/stores/a2ui-feed.test.ts`, `src/renderer/src/components/chat/a2ui/*.test.ts*` (full list in `docs/A2UI.md`)                                                                                          |
| OpenCode connection and normalisation       | `src/main/opencode/adapter/*.test.ts`, `src/main/opencode/normalize/*.test.ts`                                                                                                                                                                                                |
| MCP registry, broker and OAuth              | `src/main/mcp/*.test.ts`, `src/main/mcp/broker/*.test.ts`                                                                                                                                                                                                                     |
| Credentials and secrets                     | `src/main/credentials/store.test.ts`                                                                                                                                                                                                                                          |
| Schedules                                   | `src/main/schedules/*.test.ts`                                                                                                                                                                                                                                                |
| Tools and bridge formatting                 | `src/main/tools/*.test.ts`, `src/main/tools/bridge-format.test.ts`                                                                                                                                                                                                            |
| Workspaces, projects, teams, sessions       | `src/main/workspaces/*.test.ts`, `src/main/projects/*.test.ts`, `src/main/teams/*.test.ts`, `src/main/chats/*.test.ts`, `src/main/sessions/*.test.ts`                                                                                                                         |
| Automatic updates and releases              | `src/shared/update.test.ts`, `src/main/updates/*.test.ts`, `src/main/settings.test.ts`, `scripts/checks/release-meta.test.mjs`, `src/renderer/src/stores/update-store.test.ts`, `src/renderer/src/stores/settings-actions.test.ts`, update toast + Updates settings DOM tests |
| Dev/beta/stable channel separation          | `src/shared/channel.test.ts`, `src/main/channel-data.test.ts`, `src/main/background.test.ts`, `src/main/workspaces/locations.test.ts`, `src/main/settings.test.ts`, `src/main/updates/service.test.ts`, sidebar + General settings DOM tests                                  |
| OpenCode harness detection and updates      | `src/shared/harness.test.ts`, `src/main/harness/*.test.ts`, `src/renderer/src/stores/harness-store.test.ts`, harness settings + OpenCode notice DOM tests                                                                                                                     |
| Test/verification tooling itself            | `scripts/checks/*.test.mjs`, `vitest.config.mts`                                                                                                                                                                                                                              |

Add a new row here when a new high-risk capability or cross-cutting journey
lands; keep the suites named at the level a future maintainer can run directly.
