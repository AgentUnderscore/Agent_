import type { WebContents } from 'electron'
import type { Primitives, PrimitivesHost } from '@hyperbolictonic/hypagon-browser'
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
  return { target, host, primitives, input }
}
