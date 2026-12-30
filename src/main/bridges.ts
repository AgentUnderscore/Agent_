/**
 * Client-MCP bridge wiring for the main process.
 *
 * Constructs the toolbox, schedule, MCP lookup, A2UI and browser bridges plus
 * the A2UI service, then wraps them onto one OpenCode port.
 */

import { A2uiBridge } from './a2ui/bridge'
import type { A2uiSurfaceSink } from './a2ui/bridge-tools'
import { createA2uiChooser } from './a2ui/choose'
import { A2uiService } from './a2ui/service'
import type { BrowserBridge } from './browser/bridge'
import type { BrowserService } from './browser/service'
import { createBrowserWiring, withBrowserSessionTeardown } from './browser/wiring'
import type { DecisionService } from './decisions/service'
import { DelegateBridge } from './harness/delegate-bridge'
import type { DelegateSessionPort } from './harness/delegate-tools'
import { McpBridge } from './mcp/bridge'
import { withMcpBridges } from './opencode/adapter/directory-bridge'
import type { OpenCodePort } from './opencode/port'
import type { ScreenService } from './screen/service'
import { ScheduleBridge } from './schedules/bridge'
import type { ScheduleProposalService } from './schedules/proposals'
import type { SettingsService } from './settings'
import { ToolboxBridge } from './tools/bridge'
import type { ToolboxService } from './tools/service'

/** Optional experimental bridges wired only when the harness orchestrator is enabled. */
export interface McpBridgeOptions {
  delegate?: DelegateSessionPort
}

/** When to use: the client-MCP bridges and port produced by main composition. */
export interface McpBridgeSet {
  toolboxBridge: ToolboxBridge
  scheduleBridge: ScheduleBridge
  mcpBridge: McpBridge
  a2uiBridge: A2uiBridge
  a2ui: A2uiService
  browser: BrowserService
  browserBridge: BrowserBridge
  screen: ScreenService
  port: OpenCodePort
  /** Present only when the experimental peer-room delegate tool is opted in. */
  delegateBridge?: DelegateBridge
}

/**
 * When to use: constructing the client-MCP bridges and the port that routes
 * them to OpenCode during main-process composition.
 */
export function createMcpBridges(
  adapterPort: OpenCodePort,
  toolbox: ToolboxService,
  scheduleProposals: ScheduleProposalService,
  settings: SettingsService,
  decisions: DecisionService,
  a2uiFile: string,
  options: McpBridgeOptions = {}
): McpBridgeSet {
  const toolboxBridge = new ToolboxBridge(toolbox, adapterPort)
  const scheduleBridge = new ScheduleBridge(scheduleProposals, adapterPort)
  const mcpBridge = new McpBridge(settings, adapterPort)
  const sink: A2uiSurfaceSink = async (sessionID, input) => {
    await a2ui.recordSurface(sessionID, input)
  }
  const a2uiBridge = new A2uiBridge(adapterPort, sink, createA2uiChooser(decisions, settings))
  const { browser, browserBridge, screen } = createBrowserWiring(adapterPort, decisions, settings)
  const delegateBridge = options.delegate
    ? new DelegateBridge(adapterPort, options.delegate)
    : undefined
  const bridges = [
    toolboxBridge,
    scheduleBridge,
    mcpBridge,
    a2uiBridge,
    browserBridge,
    ...(delegateBridge ? [delegateBridge] : [])
  ]
  // The action sender talks through the wrapped port so the a2ui bridge is
  // registered for the directory before an action prompt reaches OpenCode.
  const bridgedPort = withMcpBridges(adapterPort, bridges)
  const port = withBrowserSessionTeardown(bridgedPort, browser)
  const a2ui = new A2uiService(a2uiFile, (sessionID, text, options) =>
    port.prompt(sessionID, text, options)
  )
  return {
    toolboxBridge,
    scheduleBridge,
    mcpBridge,
    a2uiBridge,
    a2ui,
    browser,
    browserBridge,
    screen,
    port,
    ...(delegateBridge ? { delegateBridge } : {})
  }
}
