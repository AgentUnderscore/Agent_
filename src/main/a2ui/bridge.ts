import { DirectoryBridge } from '../opencode/adapter/directory-bridge'
import type { OpenCodePort } from '../opencode/port'
import { buildA2uiTools, type A2uiSurfaceSink } from './bridge-tools'
import type { A2uiChooser } from './choose'

/**
 * Exposes the A2UI tools to OpenCode so an agent can ask which widget fits,
 * look up exact props and render a declarative surface the app draws with its
 * own catalog. Every validated render call is handed to the surface sink with
 * the session that issued it.
 */
export class A2uiBridge extends DirectoryBridge {
  constructor(
    port: OpenCodePort,
    sink?: A2uiSurfaceSink,
    chooser?: A2uiChooser,
    now: () => number = () => Date.now()
  ) {
    super('a2ui', port, () => buildA2uiTools(sink, chooser), now)
  }
}
