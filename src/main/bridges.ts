/**
 * Client-MCP bridge wiring for the main process.
 *
 * Constructs the toolbox, schedule, MCP lookup, A2UI and browser bridges plus
 * the A2UI service, then wraps them onto one OpenCode port.
 */

import { A2uiBridge } from './a2ui/bridge'
import { buildA2uiTools, type A2uiSurfaceSink } from './a2ui/bridge-tools'
import { createA2uiChooser } from './a2ui/choose'
import { A2uiService } from './a2ui/service'
import type { BrowserBridge } from './browser/bridge'
import type { BrowserService } from './browser/service'
import { createBrowserWiring, withBrowserSessionTeardown } from './browser/wiring'
import type { DecisionService } from './decisions/service'
import { DelegateBridge } from './harness/delegate-bridge'
import { buildDelegateTools, type DelegateSessionPort } from './harness/delegate-tools'
import { HostToolRegistry } from './harness/host-tools'
import { buildMcpTools, McpBridge } from './mcp/bridge'
import { MemoryBridge, registerMemoryHostTools } from './memory/bridge'
import type { MemoryToolDeps } from './memory/bridge-tools'
import { withMcpBridges } from './opencode/adapter/directory-bridge'
import type { OpenCodePort } from './opencode/port'
import type { ScreenService } from './screen/service'
import { ScheduleBridge } from './schedules/bridge'
import { buildScheduleTools } from './schedules/bridge-tools'
import type { ScheduleProposalService } from './schedules/proposals'
import type { SettingsService } from './settings'
import type { A2uiFeedRepository } from './storage/domain-ports'
import { ToolboxBridge } from './tools/bridge'
import { buildBridgeTools } from './tools/bridge-tools'
import type { ToolboxService } from './tools/service'

/** Optional experimental bridges and repository overrides wired by composition. */
export interface McpBridgeOptions {
  delegate?: DelegateSessionPort
  /** Curated memory service and main-resolved session context resolver. */
  memory?: MemoryToolDeps
  /** SQLite A2UI feed repository when the domain marker exists; JSON otherwise. */
  a2uiRepository?: A2uiFeedRepository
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
  /** Registers memory_remember and memory_recall with OpenCode when wired. */
  memoryBridge?: MemoryBridge
  /** Bridge tool handlers shared with non-OpenCode harness transports. */
  hostTools: HostToolRegistry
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
  const a2uiChooser = createA2uiChooser(decisions, settings)
  const a2uiBridge = new A2uiBridge(adapterPort, sink, a2uiChooser)
  const { browser, browserBridge, screen, browserTools } = createBrowserWiring(
    adapterPort,
    decisions,
    settings
  )
  const delegateBridge = options.delegate
    ? new DelegateBridge(adapterPort, options.delegate)
    : undefined
  const memoryBridge = options.memory ? new MemoryBridge(adapterPort, options.memory) : undefined
  const hostTools = new HostToolRegistry()
  if (options.delegate) hostTools.register('room', () => buildDelegateTools(options.delegate!))
  if (options.memory) registerMemoryHostTools(hostTools, options.memory)
  hostTools.register('toolbox', () => buildBridgeTools(toolbox))
  hostTools.register('schedules', () => buildScheduleTools(scheduleProposals))
  hostTools.register('mcp', () => buildMcpTools(settings))
  hostTools.register('a2ui', () => buildA2uiTools(sink, a2uiChooser))
  hostTools.register('app_browser', browserTools)
  const bridges = [
    toolboxBridge,
    scheduleBridge,
    mcpBridge,
    a2uiBridge,
    browserBridge,
    ...(memoryBridge ? [memoryBridge] : []),
    ...(delegateBridge ? [delegateBridge] : [])
  ]
  // The action sender talks through the wrapped port so the a2ui bridge is
  // registered for the directory before an action prompt reaches OpenCode.
  const bridgedPort = withMcpBridges(adapterPort, bridges)
  const port = withBrowserSessionTeardown(bridgedPort, browser)
  const a2ui = new A2uiService(
    a2uiFile,
    (sessionID, text, options) => port.prompt(sessionID, text, options),
    undefined,
    undefined,
    options.a2uiRepository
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
    hostTools,
    ...(memoryBridge ? { memoryBridge } : {}),
    ...(delegateBridge ? { delegateBridge } : {})
  }
}
