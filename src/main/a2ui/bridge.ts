import { DirectoryBridge } from '../opencode/adapter/directory-bridge'
import type { OpenCodePort } from '../opencode/port'
import { buildA2uiTools, type A2uiSurfaceSink } from './bridge-tools'

/**
 * Exposes the A2UI render tool to OpenCode so an agent can answer with a
 * declarative surface the app draws with its own catalog. Every validated call
 * is handed to the surface sink with the session that issued it.
 */
export class A2uiBridge extends DirectoryBridge {
  constructor(port: OpenCodePort, sink?: A2uiSurfaceSink, now: () => number = () => Date.now()) {
    super('a2ui', port, () => buildA2uiTools(sink), now)
  }
}
