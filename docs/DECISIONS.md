# Decision models

Status: core API landed; `app_browser.drive` is the first consumer. A settings picker
and more feature consumers can follow without changing the contract.

Decision models (Jev / System One and other typed heads) answer **constrained
questions over a fixed option set**: they return a choice, a predicate
probability or a score, not prose. They are the right tool when a feature already
knows the options and only needs the answer (which next action, which candidate,
whether a goal is met). Open-ended reasoning and text generation stay with the
chat model.

## One entry point

`DecisionService` (`src/main/decisions/service.ts`) is the one main-process way to
call a decision model. Features never talk to OpenCode's decision endpoint, a
provider URL or an API key directly. Any service receives `services.decisions`
from composition and calls:

```ts
const result = await decisions.decide({
  state: { job: 'Export the report', candidates: ['export_csv', 'export_pdf'] },
  instructions: 'Pick which existing action already does this job.',
  questions: {
    match: {
      type: 'choice',
      instructions: 'Which existing action already does this job?',
      criteria: {
        export_csv: 'Export table rows as a CSV file',
        export_pdf: 'Export the report as a PDF',
        none_of_these: 'None of these does the job'
      }
    }
  }
})

if (result.ok) result.answers?.match // { type: 'choice', choice: 'export_csv', confidence: 0.66, ... }
```

`decide(request)` **never throws** for model or request problems: inspect `ok`
and `error?.code`. That keeps UI and agent actions deterministic even when the
model or local OpenCode service is unavailable.

### Request

| Field | Meaning |
| --- | --- |
| `state` | Program state the questions are about. A string is sent as text; anything else as JSON. |
| `input` | Extra input blocks (`text`, `json`, `file`), appended after state. |
| `instructions` | Extra model-facing instruction text, appended last. |
| `questions` | Typed questions keyed by the answer id the caller reads. Required, at least one. |
| `model` | Preferred `{ providerID, id, variant? }`. Omit to use the free-first cascade. |
| `timeoutMs` | Per-call deadline (default 30000, clamped 100..120000). |
| `purpose` | Caller label for diagnostics, e.g. `"browser.drive"`. |

Questions are canonical and provider-neutral (the record shape Hypagon and
TypeSafe use):

- `{ type: 'choice', instructions, criteria: { value: description } }`
- `{ type: 'predicate', instructions, criteria? }` (`noul` is accepted as an alias)
- `{ type: 'score', instructions, levels: [{ label, description? }] }`

`toWireQuestions` converts them to OpenCode's wire array and rejects malformed
requests with `BAD_REQUEST` before any model is called.

### Result

```ts
interface DecisionResult {
  ok: boolean
  protocol: 'opencode'
  model?: ModelRef
  answers?: Record<string, DecisionAnswer>
  usage?: { input?: number; output?: number; cost?: number }
  latencyMs: number
  error?: { code: DecisionFailureCode; message: string; hint?: string }
}
```

Answers are keyed by question name and normalized:

- **choice**: `{ type: 'choice', name, choice, probabilities, confidence }`
- **predicate**: `{ type: 'predicate', name, probability, answer }` where
  `answer` is `probability >= 0.5`
- **score**: `{ type: 'score', name, score, probabilities, confidence }`

The answers are passed through; the service never invents or rewrites a value.
An error answer or malformed provider response becomes `UPSTREAM_ERROR`.

### Failure codes

| Code | Meaning |
| --- | --- |
| `NOT_CONFIGURED` | No decision model configured or the OpenCode service cannot be reached. |
| `BAD_REQUEST` | Empty/malformed questions or input, rejected before calling a model. |
| `UPSTREAM_ERROR` | The provider failed, returned no answers or an error answer. |
| `TIMEOUT` | The call hit its deadline; the next model is not tried on a timeout. |
| `NO_DECISION` | Reserved for guarded flows with no acceptable candidate. |
| `HUMAN_REQUIRED` | A precheck boundary stopped the call before any model was asked. |

## Models and transport

The default cascade is free-first:
`opencode/jev-1.13-free`, then `opencode/jev-1.16`. A request can name one model
to bypass the cascade. Each model failure is collected; the next model is tried
unless the failure was `TIMEOUT` or `BAD_REQUEST`.

`DecisionTransport` (`src/main/decisions/port.ts`) is the provider seam.
`OpenCodeDecisionTransport` (`src/main/opencode/adapter/decisions.ts`) implements
it over the local OpenCode service and `client.experimental.generate.decisions`:

- The local OpenCode service carries the login, so decision models need **no
  separate API key** in Agent_.
- `listModels()` returns enabled models of type `decision` from
  `client.model.list({ types: ['decision'] })` as regular `ModelOption`s.
- One shared `OpenCodeConnection` in composition backs both the session port and
  the decision transport.
- Per-call `AbortSignal` enforces the deadline.

The adapter is the only file that knows OpenCode's wire shape. If the
experimental endpoint changes, or a direct System One transport or local model is
added later, only the transport changes; callers keep the same API.

## Guarded decisions

`decideGuarded(request)` adds deterministic checks around the model call and is
the shape Hypagon's `driveTask` consumes:

```ts
interface GuardedDecision {
  ok: boolean
  accepted: boolean
  model?: ModelRef
  answers?: Record<string, DecisionAnswer>
  attempts: number
  removed: Record<string, string[]>
  rejections: GuardRejection[]
  reasons: string[]
  exhausted?: boolean
  fallback?: 'agent' | 'human'
  gate?: 'age_verification' | 'captcha'
  latencyMs: number
  error?: DecisionError
}
```

- **`precheck(request)`** runs before any model call. Returning a `DecisionGate`
  stops with `ok: false, accepted: false, fallback: 'human', gate, error.code:
  'HUMAN_REQUIRED'`; no attempt is spent and no option is eliminated. A sensitive
  wall must not be out-voted by a confident model.
- **`validate(answers, guard, questions)`** returns `GuardRejection[]`. Each
  rejection names a choice question and option; the guard removes that option
  from a copy of the questions, records it in `removed`, and retries up to
  `maxAttempts` (default 1, clamped 1..5). This is mechanical elimination, not
  another judge: it only checks facts the caller offered.
- **Accepted**: `ok: true, accepted: true` with the answers and reasons.
- **Exhausted**: every option eliminated or attempts spent gives
  `ok: true, accepted: false, exhausted: true, fallback: 'agent'` with the last
  answers; the caller (usually the agent) decides next.
- **Terminal failure**: no model answered gives `ok: false, accepted: false` with
  the typed error.

The generic loop lives in `src/main/decisions/guard.ts`; validators are supplied
by the feature because only it knows what its options mean.

## Browser drive

`app_browser.drive` (Tier 1) wires `hypagon-agent`'s `driveTask` to this service:

- `createDriveDecider` (`src/main/browser/drive.ts`) builds the `DriveDecide`
  port. It runs `detectSensitiveGate` as the precheck, passes drive's questions
  and guard through, and uses `validateDriveAnswers` as the validator.
- `validateDriveAnswers` (`src/main/browser/drive-guard.ts`) checks the chosen
  operation against what was offered, applies the confidence threshold to the
  operation and only the target head the operation needs, verifies component
  action affinity (`click` / `type` / `select`), validates `select` targets as
  `id:optionIndex` against enabled options, and rejects a non-`done` operation
  when the `done` predicate is true. Speculative answers on unrelated target
  heads are ignored.
- Typed text is never generated by the decision model: the agent supplies
  `values` in `app_browser.drive`; a step with no supplied value stops with
  `needs_input` and the field to fill. A sensitive gate stops with
  `human_required`; the agent then calls `app_browser.request_human`.
- The tool lives in `bridge-tools.ts` (`drive`) with schema/reader in
  `drive-input.ts`; composition adapts `BrowserService` through
  `createBrowserToolkit` so the `BrowserService` class does not grow.

## Files

| File | Job |
| --- | --- |
| `src/main/decisions/types.ts` | Canonical requests, questions, results and guarded result |
| `src/main/decisions/answers.ts` | Normalized choice, predicate and score answers plus usage |
| `src/main/decisions/errors.ts` | `DecisionCallError` with a typed failure code |
| `src/main/decisions/questions.ts` | Input blocks, wire-question conversion, answer normalization |
| `src/main/decisions/port.ts` | `DecisionTransport` provider seam |
| `src/main/decisions/service.ts` | `DecisionService`: cascade, deadline, typed results, guarded entry |
| `src/main/decisions/guard.ts` | Deterministic elimination/retry loop and precheck gate stop |
| `src/main/opencode/adapter/decisions.ts` | OpenCode-backed `DecisionTransport` |
| `src/main/browser/drive.ts` | `DriveDecide` port, `runDriveTask`, browser toolkit adapter |
| `src/main/browser/drive-guard.ts` | Drive-specific answer validator |
| `src/main/browser/drive-input.ts` | `app_browser.drive` schema and argument reader |

## Not in scope yet

- A settings UI or stored default decision model (the cascade constant and
  per-call `model` override cover the current flow).
- Automatic text generation (`DriveOptions.generateText`): drive asks the agent
  for field values instead, keeping prose generation with the chat model.
- Decision events/telemetry UI; `purpose` labels calls for when that is added.
- Direct System One HTTP or local ONNX transports; OpenCode's local service is
  the single transport for now.
