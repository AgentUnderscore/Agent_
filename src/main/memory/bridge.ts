import type { HostToolRegistry } from '../harness/host-tools'
import { DirectoryBridge } from '../opencode/adapter/directory-bridge'
import type { OpenCodePort } from '../opencode/port'
import { buildMemoryTools, type MemoryToolDeps } from './bridge-tools'

/**
 * When to use: app composition exposes the memory host tools (remember,
 * propose, recall, feedback) to OpenCode sessions through the shared
 * client-MCP directory bridge.
 */
export class MemoryBridge extends DirectoryBridge {
  constructor(port: OpenCodePort, deps: MemoryToolDeps, now: () => number = () => Date.now()) {
    super('memory', port, () => buildMemoryTools(deps), now)
  }
}

/**
 * When to use: Claude and ACP room sessions need the same memory host tools
 * through the host tool registry; Codex room participants are out of scope in
 * Phase 5.
 */
export function registerMemoryHostTools(registry: HostToolRegistry, deps: MemoryToolDeps): void {
  registry.register('memory', () => buildMemoryTools(deps))
}
