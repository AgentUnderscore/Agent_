/**
 * Main-composition wiring for the embedded browser, the prompt-injection screen
 * and the client-MCP browser bridge that attaches screen reports to content tools.
 */

import type { ClientMcpTool } from '@opencode/client/mcp'
import type { DecisionService } from '../decisions/service'
import type { OpenCodePort } from '../opencode/port'
import { ScreenService } from '../screen/service'
import type { SettingsService } from '../settings'
import { BrowserBridge } from './bridge'
import { buildBrowserTools, type BrowserToolkit } from './bridge-tools'
import { createBrowserToolkit } from './drive'
import { createBrowserService } from './electron-browser'
import type { BrowserService } from './service'

/** When to use: the browser service, screen service and browser bridge wired together for main composition. */
export interface BrowserWiring {
  browser: BrowserService
  browserBridge: BrowserBridge
  screen: ScreenService
  /** The same browser tool definitions, reusable by non-OpenCode host tool transports. */
  browserTools: () => ClientMcpTool[]
}

/**
 * When to use: constructing the embedded browser, the screen service and the
 * browser bridge in one dependency-ordered step.
 */
export function createBrowserWiring(
  adapterPort: OpenCodePort,
  decisions: DecisionService,
  settings: Pick<SettingsService, 'read'>
): BrowserWiring {
  const browser = createBrowserService()
  const screen = new ScreenService(decisions, { settings })
  const resolveToolkit = (sessionID?: string): BrowserToolkit =>
    createBrowserToolkit(browser, sessionID, decisions, (request) => screen.screen(request))
  const browserBridge = new BrowserBridge(resolveToolkit, adapterPort)
  return {
    browser,
    browserBridge,
    screen,
    browserTools: () => buildBrowserTools(resolveToolkit)
  }
}

/**
 * When to use: wrapping the OpenCode port so every session-removal path
 * (session delete, project delete, schedule prune, chat cleanup) also tears
 * down that session's browser view and human desk.
 */
export function withBrowserSessionTeardown(
  port: OpenCodePort,
  browser: Pick<BrowserService, 'destroy'>
): OpenCodePort {
  return {
    ...port,
    removeSession: async (sessionID) => {
      await port.removeSession(sessionID)
      browser.destroy(sessionID)
    }
  }
}
