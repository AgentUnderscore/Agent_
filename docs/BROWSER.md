# Browser

Status: first integration slice landed. The Browser tool panel and the
`browser_*` agent tools drive one embedded Chromium view inside Agent_'s main
window, backed by the Hypagon SDK packages (`@hyperbolictonic/hypagon-browser`,
`-electron`, `-stealth`, `-agent`).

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
  for every session directory, so OpenCode sees `browser_navigate`,
  `browser_observe`, `browser_act`, `browser_find`, `browser_history` and
  `browser_screenshot`. They run on Hypagon's humanised input driver and
  primitives over the same view the panel shows. Page text is labelled untrusted
  data; primitive failures keep their SDK codes (`STALE_REF`, `NO_TARGET`, ...).
- **Sensitive gates.** The host is wired to Hypagon's `detectSensitiveGate`, so a
  CAPTCHA or age gate can be reported instead of clicked through.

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
| `src/main/browser/kit.ts` | Hypagon host, primitives, target and input bound to the view |
| `src/main/browser/bridge-tools.ts` | The six `browser_*` tools and argument mapping |
| `src/main/browser/bridge.ts` | Client-MCP directory bridge named `browser` |
| `src/main/ipc/handlers/browser.ts` | `browser:*` IPC handlers |
| `src/renderer/src/components/tools/browser-pane.tsx` | Address bar, viewport placeholder and states |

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

- Bump the Hypagon packages when the next release includes the drive-loop
  improvements (select/scroll actions, `generateText` and stale retries), then
  expose those actions in `browser_act` and wire `driveTask` with a guarded
  decision port.
- Optional multi-tab support, a visible takeover state, and downloads.
- Open or focus the Browser panel when the agent navigates while the panel is
  closed (the view still drives headlessly with default layout bounds today).
- Optionally mirror the host brand list in JavaScript's `navigator.userAgentData`
  through CDP `Emulation.setUserAgentOverride`; today the UA string and client-hint
  headers follow the host profile, matching Hypagon's own wiring.
