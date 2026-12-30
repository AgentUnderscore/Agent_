## Before creating anything

State the job in user terms — not the component name — and run:
`node scripts/anti-slop/find-reuse.mjs "<job>"`

- reuse / ambiguous → read the candidate; extend it or say why it is not the same job.
- new → name the capability and why nothing covers it.
- New dialog/view/pane/sheet also needs `@surface <capability> - <summary>`.

After the gates: `node scripts/anti-slop/reuse-scope.mjs --base <base>`, then
`node scripts/anti-slop/review-scope.mjs --base <base>`. When it says
`[review] needed`, launch the `code-reviewer` subagent via `/review <base>` if
`review.autonomy` is `auto`; under the default `ask`, propose `/review <base>`
once and wait. Report the verdict unchanged. Skip when the repo has its own
review protocol (`review.enabled: false`). Review is advisory and never blocks;
the gates are the only failing check.

## Gates

Run `pnpm run gates` **once per change set, immediately before committing** — not
after each edit. It refreshes the component index and runs every blocking gate in
a single shell call, so six checks cost one turn instead of six. A check costs a
full context send; its output being small does not make it cheap. `gates` now
includes the `test-discipline` and `tests` repo gates, so the full Vitest suite
runs in the same pass; `pnpm run verify` adds `typecheck` and `lint`.

Do not re-run a gate when nothing has changed since the last run. The result is
identical and the conversation is sent again for it. The pre-commit hook already
runs modularity, docs, surfaces, imports, reuse-scope and duplicates on staged
files, so a manual run exists only to catch problems before you write the commit.

## Releases

Never push a release tag while a code review is pending or has unresolved
must-fix findings. The kit's `release-review` gate is enabled in
`anti-slop.config.json`: the pre-push hook blocks a `v*` tag unless a matching
review record exists for the release base and the exact tagged tree.

1. Run `pnpm run verify` on a settled tree.
2. Run `node scripts/anti-slop/review-scope.mjs --base <base>` over the release
   change set; when it says `[review] needed`, launch `code-reviewer` and wait
   for its verdict.
3. Apply every MUST FIX finding (and resolve or explicitly report CONSIDER
   findings), commit, and re-run `pnpm run verify`.
4. Push `master` first, then record the accepted verdict for the reviewed tree:
   `node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0 --unresolved 0`.
   Any change after review invalidates the record. `release.baseRef` names the
   previous release tag; move it forward after each release.
5. Only then create and push the release tag. Never tag first and review the
   release afterwards; a published tag triggers the release workflow
   immediately.

## Tests

Read `docs/TESTING.md` before changing behaviour. The short version:

- **Bug fix -> regression test first.** Write a test that fails against the
  current code, watch it fail for the reported reason, then fix it. If a test
  at the unit/DOM/fake seam is impossible, say why in the commit or report and
  test the closest seam.
- **Feature or behaviour change -> tests.** Cover the new behaviour, state
  transitions, error/timeout paths and security/refusal boundaries. Reuse
  existing test factories and `setup()` helpers instead of copying them.
- **Run targeted tests while developing** (`pnpm exec vitest run <paths>`), then
  let `pnpm run gates` run the full suite before the commit. Use
  `pnpm run test:coverage` when touching tested logic; thresholds are a ratchet
  in `vitest.config.mts` — never lower them without an explicit owner decision.
- **Never weaken an assertion** or leave `.only`. A skipped test needs
  `// allow-skip: <reason>` on its line. The `test-discipline` gate checks both
  and fails on test files vitest would not run.
- Hand mechanical test-writing to the `tester` subagent when delegating fits;
  UI `.tsx`/`.css` edits still go through `ui-builder`.

## UI work

Design, build and review UI through one pipeline: `ui-designer` writes the spec,
`ui-builder` implements it, `ui-critic` reviews it against the spec. Run
`/design-ui <scope>` or follow those steps manually. The full pipeline is for a
new surface or layout; copy, spacing and single-component tweaks take the light
path — straight to `ui-builder`, no spec, no critic pass. When the work uses Codex
models, report the remaining windows with `node scripts/codex-usage.mjs`.

`ui-builder` owns the `.tsx`/`.css` edits. This session hands it the spec and the
file list and reviews the diff; it does not edit UI files itself (see _Where work
runs_). The stages, the tiering and the review limit live in
`.opencode/commands/design-ui.md` — it is ours, not the kit's, so that file is the
source of truth for the pipeline.

Wizard-shaped dialogs follow **docs/UI.md → Progressive disclosure**: one step
unless the next genuinely depends on the previous one, and the simple path always
completes. Add the dialog to that file's _Applied_ table when you build one, and to
_Candidates_ when you find one that might deserve a step. The pattern exists
because a dialog once refused to move a session until the project had an agent the
session already had.

Screenshots are reviewed by subagents, not by `build`. Do not `read` a `.png`,
`.jpg` or `.pdf` in the main session: hand the path to `ui-critic` (or `explore`)
and ask for findings as text. A screenshot re-read from a fixed path in
`%LOCALAPPDATA%\Temp\opencode` is the same bytes paid for again — name captures by
iteration instead of overwriting one file.

## Where work runs

The rule is in the global `AGENTS.md`; the numbers behind it are here, measured on
the week of 2026-11-30:

- 1,294 of 1,460 UI file edits ran in this session rather than a subagent — about
  3x the per-turn cost for the same edit at equal context.
- 1,084 gate runs were manual turns, 58% of them on a tree unchanged since the
  previous check.

So: hand mechanical work to `ui-builder`, `general`, `tester` or `explore`, and
review the diff here.

### Cost order

First order: the model's cached-read price, then the context per request. Those
two decide the bill; everything else is small beside them. Third order: gate runs,
output flags and delegation tweaks — single-digit dollars a month at the measured
rate (~$0.0025 per turn).

Concurrency is a burst effect, not a monthly one. Three long chats in one
afternoon cost the same as three chats on three days; they just land at once.
Plan cash flow around it, not savings.

### Scheduled sessions

They run unattended, so they spend without anyone watching. Keep them bounded:
the default `sessionRotationDays: 0` starts fresh every run (flat cost); `null`
keeps one session and grows across runs. Retention keeps the recent transcripts,
and the schedule estimates per-run/per-month cost before it is saved. Use a cheap
model unless the job needs better.

Numbers, the delegation threshold and the scheduler cost policy are in
`docs/COST.md`.

## Agent roles

A reviewer returns a verdict, not a change: `plan-reviewer`, `code-reviewer`,
`secure-triage`, `reuse-guru` and `ui-critic` deny edits and shell. This session
keeps edit rights — forcing every edit through a subagent costs more than it
saves on one-file changes, and one-file changes are most changes.

## Concurrent sessions

More than one session can share this folder, so the tree moves under you.

- **A gate run needs a settled tree.** Run `pnpm run gates` only on a clean tree,
  as the last action before committing. While another session is editing, the
  staged-file hook is the check — it sees only what you are committing.
- **A kit upgrade is its own commit, immediately.** Upgrade, run the gates, commit
  the kit files and nothing else. An upgraded kit left uncommitted looks like
  adopter edits to the next upgrade's manifest.
- **One writer per area.** Say which paths your session owns before editing. If
  two sessions must edit the same area, use a worktree rather than the folder.

## What's next

When asked "what's next", or when choosing the next piece of work, check
`docs/ideas/harness-orchestrator-roadmap.md` — the planned multi-harness
orchestrator experiment (hand-rolled runtime contract, peer chats, Codex, Claude
native, ACP, A2A, sandboxes). It is planned, not started: its slices 0–7 are the
intended order once the `experimental/harness-orchestrator` branch is cut; slice
8 is later harness breadth.
