# Browser

Status: tiered tool surface landed. The Browser tool panel and the `browser_*`
agent tools drive one embedded Chromium view inside Agent_'s main window,
backed by the Hypagon SDK packages (`@hyperbolictonic/hypagon-browser`,
`-electron`, `-stealth`, `-agent` at **0.2.0**).

## What it does

- **One native page view.** `BrowserService` (`src/main/browser/service.ts`)
  owns a single `WebContentsView`, created lazily on first navigation or agent
  tool call, attached to the main window's content area and placed over the
  viewport `<div>` the Browser panel measures. The panel reports its bounds over
  `browser:setBounds`; `null` hides the view while another panel tab is active.
  Because a native view paints above renderer DOM, the panel also reports `null`
  while a dialog, sheet or menu overlay is open so those stay visible.
- **Browser panel.** `src/renderer/src/components/tools/browser-pane.tsx` is an
  address bar (`http(s)` URLs, bare hosts and web searches) with back, forward,
  reload/stop, an empty state and an error bar. Navigation state arrives on the
  `browser:stateChanged` push channel.
- **Persistence and isolation.** Pages load in the dedicated
  `persist:agent-browser` session (separate cookies and logins), with a sandboxed
  renderer, no Node integration, popups folded into the same view, and permission
  requests denied by default.
- **Agent tools.** `BrowserBridge` registers a client-MCP server named `browser`
  for every session directory. Every tool description carries its Hypagon tier
  prefix (`[TIER 1 · prefer]`, `[TIER 2 · fallback]`,
  `[TIER 3 · use deliberately]`), so the guidance travels with `tools/list`:

  | Tier | Tools (OpenCode name) | Job |
  | --- | --- | --- |
  | 1 · prefer | `browser_navigate`, `browser_observe`, `browser_act`, `browser_find` | The normal path: open, read, locate controls and interact (click, type, hover, press, focus, native-select choose, scroll). |
  | 2 · fallback | `browser_screenshot`, `browser_snapshot`, `browser_press_key` | Visual layout/CAPTCHA checks (`marks=true` badges controls; detail `full`/`economy`/`markdown`), a rendered point-in-time page snapshot (`ax_tree`/`markdown`/`html`), or a standalone key press. |
  | 3 · use deliberately | `browser_evaluate_javascript` | Page JS when the primitives cannot express it; it can read and mutate the page and is a bot-detection signal. |
  | untiered | `browser_history` | Back, forward, reload or stop; no preferred alternative exists. |
  | untiered | `browser_request_human` | Ask the person to step in for a CAPTCHA, 2FA/OTP, payment or other blocker; blocks until Done, Cancel or timeout. |

  They run on Hypagon's humanised input driver and primitives over the same view
  the panel shows. `browser_act` accepts `select` (markId + option `value`),
  targetless `scroll` (`deltaY`, default 560), `sealedToken` from
  `find(sealed:true)`, `targetExact` and `includeOffscreen`; `observe(as:"components")`
  and the Set-of-Marks table report native `<select>` options. When the native
  page view is hidden (another panel tab, or the window is hidden/minimised),
  scroll falls back to `window.scrollBy` in the page because a hidden Electron
  view never acknowledges a compositor mouse wheel. Page text is labelled
  untrusted data; primitive failures keep their SDK codes (`STALE_REF`,
  `NO_TARGET`, ...).
- **Guidance and precedence.** Generated bot, chat and project `AGENTS.md` files
  include a `## Browser` block (`src/main/browser/guidance.ts`) and existing bot
  workspaces get it upserted on startup. It tells agents to use OpenCode's
  `webfetch`/`websearch` for quick static public reads and finding URLs, and
  `browser_*` for interactive, JavaScript-rendered/SPA, signed-in, multi-step,
  visual-layout or user-visible pages (or when `webfetch` returns a blocked or
  empty shell). It also spells out the tier order and the untrusted-data rule.
- **Sensitive gates.** The host is wired to Hypagon's `detectSensitiveGate`, so a
  CAPTCHA or age gate can be reported instead of clicked through.
- **Human-in-the-loop.** `browser_request_human` is untiered (it is not part of
  Tier 2 or 3). `BrowserHumanDesk` (`src/main/browser/human.ts`) owns one pending
  request at a time: `reason`, current URL, request/expiry timestamps and timeout
  (default 180s, clamped 5–1800s). Calling it opens the Browser panel, brings the
  app window forward/flashes the taskbar (unless `bringToFront` is false) and
  raises a desktop notification; the
  Browser pane shows a warning banner with a live countdown and Done/Cancel
  actions. The tool call blocks until the person replies, the timeout fires, a
  newer request supersedes it, or the browser closes. The result is
  `{ status: 'resolved'|'cancelled'|'timeout', elapsedSeconds, notes? }`; after
  `resolved` the agent re-observes before continuing. The pending request is part
  of `BrowserState.human`, so the panel and IPC stay in sync.

## Chrome presentation

The embedded browser presents itself as the host's own Chrome, carried over from
Hypagon's `src/main/browser/stealth.ts`:

- `src/main/browser/host-profile.ts` imports `detectHostBrowserProfile` from
  `@hyperbolictonic/hypagon-stealth` and provides the projection Hypagon used in
  the app: `stealthHeaders` (`User-Agent`, `sec-ch-ua`, `sec-ch-ua-platform`,
  `sec-ch-ua-mobile`), `applyStealthHeaders` (session `onBeforeSendHeaders`) and
  `applyHostProfile` (`webContents.setUserAgent` plus the session headers).
- Detection is zero-subprocess: it prefers an installed Google Chrome, else Edge
  or Brave (or Chromium/Chrome fallback), and builds the UA and client hints from
  the runtime's own `process.versions.chrome`. The claimed Chromium version is
  therefore the one Electron's TLS and HTTP/2 stack actually presents.
- `src/main/browser/electron-browser.ts` applies the profile to the new
  `WebContentsView` before its first request and sets the same UA on the
  `persist:agent-browser` session.

## Files

| File | Job |
| --- | --- |
| `src/shared/browser.ts` | State, bounds and command contracts; URL normalisation |
| `src/main/browser/host-profile.ts` | Host Chrome detection, client hints and WebContents application |
| `src/main/browser/electron-browser.ts` | Electron view factory and `BrowserService` construction |
| `src/main/browser/service.ts` | View lifecycle, bounds, navigation state and state pushes |
| `src/main/browser/human.ts` | Pending human request lifecycle, timeout, alert hooks and result |
| `src/main/browser/kit.ts` | Hypagon host, primitives, target and input bound to the view |
| `src/main/browser/bridge-tools.ts` | The ten `browser_*` tool handlers and tiered descriptions |
| `src/main/browser/tool-inputs.ts` | Tool JSON schemas and argument readers |
| `src/main/browser/tool-results.ts` | Bounded result payloads, mark tables and eval serialization |
| `src/main/browser/tiers.ts` | Hypagon tier prefixes for tool descriptions |
| `src/main/browser/rendered-html.ts` | Rendered HTML snapshot page script |
| `src/main/browser/screenshot-format.ts` | Economy JPEG encoding for Set-of-Marks screenshots |
| `src/main/browser/guidance.ts` | `## Browser` guidance block and upsert for workspace docs |
| `src/main/browser/bridge.ts` | Client-MCP directory bridge named `browser` |
| `src/main/ipc/handlers/browser.ts` | `browser:*` IPC handlers |
| `src/renderer/src/components/tools/browser-pane.tsx` | Address bar, HIL banner, viewport and states |

## Layout direction (for the record)

- **Wider third column for the browser.** The tools column is useful for pages
  and should be able to open much wider than it is tuned for file viewers today
  (`TOOL_WIDTH_MAX = 820` in `src/renderer/src/lib/tool-width.ts`, clamped by
  the window width). The eventual policy should let the browser panel take a
  much larger share of the window (or make the cap depend on the active tool).
- **Browser full-screen mode.** Later, add a mode where the browser fills the
  workspace and the chat column becomes an overlay on top of the browser page
  instead of competing with it for horizontal space. This is the intended
  end state for reading/driving the web with the agent; it is not built yet.

## Follow-ups

- `browser_drive`: `driveTask` is available in `hypagon-agent` 0.2.0 (select,
  scroll, stale retries, `generateText` and indexed `elements`), but it still
  requires a host-supplied guarded decision port (`DriveDecide`) and text helper.
  Agent_ has no decision-model client yet; when one is added, wire it as Tier 1
  `browser_drive` and pass the decision call through the guard. Do not expose a
  stub without a real port.
- Optional multi-tab support, a visible takeover state (agent vs human driving),
  and downloads.
- HIL history and `resolve`/`status` agent tools were not added; the panel reply
  and single pending request cover the current flow.
- Open or focus the Browser panel when the agent navigates while the panel is
  closed (the view still drives headlessly with default layout bounds today).
- Optionally mirror the host brand list in JavaScript's `navigator.userAgentData`
  through CDP `Emulation.setUserAgentOverride`; today the UA string and client-hint
  headers follow the host profile, matching Hypagon's own wiring.
