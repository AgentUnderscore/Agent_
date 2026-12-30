import { DirectoryBridge } from '../opencode/adapter/directory-bridge'
import type { OpenCodePort } from '../opencode/port'
import { buildDelegateTools, type DelegateSessionPort } from './delegate-tools'

/**
 * When to use: app composition when the experimental harness orchestrator is
 * enabled. Exposes the `delegate` host tool to OpenCode sessions over the
 * shared client-MCP directory bridge, resolving callers to room participants.
 */
export class DelegateBridge extends DirectoryBridge {
  constructor(
    port: OpenCodePort,
    delegate: DelegateSessionPort,
    now: () => number = () => Date.now()
  ) {
    super('room', port, () => buildDelegateTools(delegate), now)
  }
}
