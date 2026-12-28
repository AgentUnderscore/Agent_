import type { WebContents } from 'electron'
import { PrimitiveError, type Primitives, type PrimitivesHost } from '@hyperbolictonic/hypagon-browser'
import { ElectronTarget } from '@hyperbolictonic/hypagon-electron'
import {
  createHumanizedBrowserTools,
  type HumanizedInput
} from '@hyperbolictonic/hypagon-stealth'
import { detectSensitiveGate } from '@hyperbolictonic/hypagon-agent'
import type { BrowserViewHandle } from './contracts'

/** The Hypagon automation stack bound to one browser view. */
export interface BrowserKit {
  target: ElectronTarget
  host: PrimitivesHost
  primitives: Primitives
  input: HumanizedInput
}

/** What the host needs from the running app when it builds a kit. */
export interface BrowserKitDeps {
  windowFocused: () => boolean
  appVersion: string
  /** False while the native page view is hidden (another panel tab or overlay). */
  pageVisible?: () => boolean
}

function scrollScript(deltaY: number): string {
  return `window.scrollBy({ top: ${deltaY}, left: 0, behavior: 'instant' })`
}

/**
 * When to use: a created browser view — build the humanised pointer/keyboard,
 * marks, frames, harvesting and network capture over its WebContents once.
 */
export function createBrowserKit(handle: BrowserViewHandle, deps: BrowserKitDeps): BrowserKit {
  const target = new ElectronTarget(handle.webContents as unknown as WebContents, {
    id: 'agent-browser'
  })
  const { host, primitives, input } = createHumanizedBrowserTools({
    target,
    windowFocused: deps.windowFocused,
    appIdentity: { name: 'Agent_', version: deps.appVersion },
    detectSensitiveGate: (text, opts) => detectSensitiveGate(text, opts)
  })
  const wheelScroll = host.scrollBy?.bind(host)
  if (wheelScroll) {
    host.scrollBy = async (deltaY: number) => {
      const delta = Number(deltaY)
      if (!Number.isFinite(delta) || delta === 0) {
        throw new PrimitiveError('BAD_REQUEST', 'scrollBy needs a non-zero numeric deltaY.')
      }
      if (deps.pageVisible?.() === false) {
        // A hidden Electron view never acknowledges a compositor mouse wheel; scroll via JS.
        await host.evaluate(scrollScript(delta))
        return `Scrolled ${delta > 0 ? 'down' : 'up'} ${Math.abs(delta)}px`
      }
      return wheelScroll(delta)
    }
  }
  return { target, host, primitives, input }
}
