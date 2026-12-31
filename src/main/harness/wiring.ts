import { join } from 'node:path'
import type { OpenCodePort } from '../opencode/port'
import type { OpenCodeSupervisor } from '../opencode/supervisor'
import type { SettingsService } from '../settings'
import type { AppDatabase } from '../storage/database'
import { resolveClaudeLaunch } from './claude-locate'
import {
  fetchLatestClaudeVersion,
  probeClaude,
  upgradeClaude
} from './claude-probe'
import {
  fetchLatestCodexVersion,
  probeCodexVersion,
  upgradeCodex
} from './codex-probe'
import type { DelegateSessionPort } from './delegate-tools'
import { harnessOrchestratorEnabled } from './feature'
import { createHarnessFoundation, type HarnessFoundation } from './foundation'
import type { HostToolRegistry } from './host-tools'
import {
  fetchLatestOpenCodeVersion,
  probeOpenCodeVersion,
  upgradeOpenCode
} from './opencode-probe'
import type { PeerRoomOrchestrator } from './room-orchestrator'
import { HarnessService } from './service'

/** Settings reads needed to resolve a manual Claude executable path. */
type ClaudePathSettings = Pick<SettingsService, 'read'>

/** Create the harness status/updater service backed by the OpenCode, Codex and Claude probes. */
export function createHarnesses(
  supervisor: OpenCodeSupervisor,
  port: OpenCodePort,
  settings: ClaudePathSettings
): HarnessService {
  const claudePath = async (): Promise<string | undefined> => (await settings.read()).claudePath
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
    },
    claude: {
      probeVersion: async () => probeClaude({ manualPath: await claudePath() }),
      fetchLatest: fetchLatestClaudeVersion,
      upgrade: async () => upgradeClaude({ manualPath: await claudePath() })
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
  delegate: DelegateSessionPort,
  hostTools: HostToolRegistry,
  settings: ClaudePathSettings,
  storageRoot: string,
  database: AppDatabase
): HarnessFoundation | null {
  if (!harnessOrchestratorEnabled()) return null
  return createHarnessFoundation(join(storageRoot, 'harness-orchestrator.db'), {
    port,
    delegate,
    hostTools,
    database,
    workspaceRoot: join(storageRoot, 'harness-workspaces'),
    claude: {
      hostTools,
      locate: async () =>
        resolveClaudeLaunch({ manualPath: (await settings.read()).claudePath })
    }
  })
}
