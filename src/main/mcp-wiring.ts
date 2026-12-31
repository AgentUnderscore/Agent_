import { shell } from 'electron'
import { join } from 'node:path'
import type { AppChannel } from '../shared/channel'
import { channelBrokerPort } from '../shared/channel'
import { CredentialStore } from './credentials/store'
import { SafeStorageCipher } from './credentials/safe-storage'
import { DecisionService } from './decisions/service'
import { McpBrokerService } from './mcp/broker/service'
import { McpMaterializer } from './mcp/materializer'
import { oauthServiceEnv } from './mcp/oauth'
import { createOpenCodeAdapters } from './opencode/adapter'
import type { OpenCodePort } from './opencode/port'
import type { SettingsService } from './settings'

/**
 * The services that face MCP: the credential store, the adapter port that reads
 * it, and the broker. They are built together because each later one needs the
 * secret path the first provides.
 */
export function createMcpWiring(
  settings: SettingsService,
  channel: AppChannel,
  storageRoot: string
): {
  credentials: CredentialStore
  adapterPort: OpenCodePort
  broker: McpBrokerService
  decisions: DecisionService
} {
  const credentials = new CredentialStore(
    join(storageRoot, 'credentials.json'),
    new SafeStorageCipher()
  )
  const adapters = createOpenCodeAdapters(async () => {
    const { mcpServers } = await settings.read()
    return oauthServiceEnv(mcpServers, credentials)
  })
  const adapterPort = adapters.port
  const decisions = new DecisionService({ transport: adapters.decisions })
  const broker = new McpBrokerService({
    settings,
    credentials,
    cipher: new SafeStorageCipher(),
    refreshFile: join(storageRoot, 'mcp-refresh.json'),
    keyFile: join(storageRoot, 'mcp-proxy-key'),
    open: async (url) => shell.openExternal(url),
    port: channelBrokerPort(channel)
  })
  return { credentials, adapterPort, broker, decisions }
}

function startBroker(broker: McpBrokerService, config: McpMaterializer): void {
  void broker
    .start()
    .then(() => config.reconcile())
    .catch((error) => console.error('[mcp] broker failed to start', error))
}

/**
 * When to use: main composition starting the MCP broker; route proxy names and
 * reconcile configs once startup secret migrations have settled and the broker
 * is listening.
 */
export function wireBroker(
  broker: McpBrokerService,
  config: McpMaterializer,
  ready?: Promise<void>
): void {
  // Configs must point at the port the broker actually bound, so reconcile runs
  // once it is listening; before that, `urlFor` answers null and a server would
  // be written with its upstream instead of the proxy.
  config.useBroker((name) => broker.routeFor(name))
  // Legacy plaintext MCP secrets must move into SecretStore before reconcile
  // resolves names; a failed migration must not stop the broker starting.
  const settled = ready ? ready.catch(() => undefined) : Promise.resolve()
  void settled.then(() => startBroker(broker, config))
}
