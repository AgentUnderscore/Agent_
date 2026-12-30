import { DirectoryBridge } from '../opencode/adapter/directory-bridge'
import type { OpenCodePort } from '../opencode/port'
import { buildBrowserTools, type BrowserToolkitResolver } from './bridge-tools'
import { BROWSER_TOOLSET } from './tool-names'

/**
 * Exposes the embedded browser to OpenCode as `app_browser.*` tools, driving the
 * live view owned by the calling session. The server name must not be `browser`:
 * OpenCode's native browser namespace already owns that name and drops colliding
 * tools such as navigate and snapshot.
 */
export class BrowserBridge extends DirectoryBridge {
  constructor(
    browser: BrowserToolkitResolver,
    port: OpenCodePort,
    now: () => number = () => Date.now()
  ) {
    super(BROWSER_TOOLSET, port, () => buildBrowserTools(browser), now)
  }
}
