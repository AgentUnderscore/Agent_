import { app } from 'electron'
import { join } from 'node:path'
import type { OpenCodePort } from '../opencode/port'
import type { OpenCodeSupervisor } from '../opencode/supervisor'
import {
  fetchLatestCodexVersion,
  probeCodexVersion,
  upgradeCodex
} from './codex-probe'
import type { DelegateSessionPort } from './delegate-tools'
import { harnessOrchestratorEnabled } from './feature'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'
import {
  fetchLatestOpenCodeVersion,
  probeOpenCodeVersion,
  upgradeOpenCode
} from './opencode-probe'
import type { PeerRoomOrchestrator } from './room-orchestrator'
import { HarnessService } from './service'

/** Create the harness status/updater service backed by the OpenCode and Codex CLI probes. */
export function createHarnesses(
  supervisor: OpenCodeSupervisor,
  port: OpenCodePort
): HarnessService {
  return new HarnessService({
    probeVersion: probeOpenCodeVersion,
    serverVersion: () => supervisor.status().version,
    fetchLatest: fetchLatestOpenCodeVersion,
    upgrade: upgradeOpenCode,
    restartService: () => port.restartService(),
    codex: {
      probeVersion: () => probeCodexVersion(),
      fetchLatest: fetchLatestCodexVersion,
      upgrade: () => upgradeCodex()
    }
  })
}

/** Late-bind Codex dynamic-tool delegates to the orchestrator built after chat wiring. */
export function createDelegatePort(
  getOrchestrator: () => PeerRoomOrchestrator | null
): DelegateSessionPort {
  return {
    delegateFromSession: (sessionId, input) => {
      const orchestrator = getOrchestrator()
      if (!orchestrator) {
        return Promise.reject(new Error('Harness orchestrator is not ready'))
      }
      return orchestrator.delegateFromSession(sessionId, input)
    }
  }
}

/** Build the experimental harness foundation only when the opt-in flag is set. */
export function createHarnessOrchestrator(
  port: OpenCodePort,
  delegate: DelegateSessionPort
): HarnessFoundation | null {
  if (!harnessOrchestratorEnabled()) return null
  return createHarnessFoundation(join(app.getPath('userData'), 'harness-orchestrator.db'), {
    port,
    delegate,
    workspaceRoot: join(app.getPath('userData'), 'harness-workspaces')
  })
}
