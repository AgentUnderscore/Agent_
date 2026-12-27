import { DirectoryBridge } from '../opencode/adapter/directory-bridge'
import type { OpenCodePort } from '../opencode/port'
import { buildBrowserTools, type BrowserToolkit } from './bridge-tools'

/**
 * Exposes the embedded browser to OpenCode as `browser_*` tools, driving the
 * same live view the Browser panel shows.
 */
export class BrowserBridge extends DirectoryBridge {
  constructor(browser: BrowserToolkit, port: OpenCodePort, now: () => number = () => Date.now()) {
    super('browser', port, () => buildBrowserTools(browser), now)
  }
}
