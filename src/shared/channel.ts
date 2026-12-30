import type { UpdateChannel } from './update'

/** Which build channel this process is running as. */
export type AppChannel = 'stable' | 'beta' | 'dev'

/** Label keys for the visible channel badge, or null for stable builds. */
export type ChannelLabelKey = 'app.channel.dev' | 'app.channel.beta'

/** Classify a build from its packaging state and version. */
export function resolveAppChannel(input: { packaged: boolean; version: string }): AppChannel {
  if (!input.packaged) return 'dev'
  return /-beta\.\d+$/.test(input.version) ? 'beta' : 'stable'
}

/** Label key for the channel badge, or null on the stable channel. */
export function channelLabelKey(channel: AppChannel): ChannelLabelKey | null {
  if (channel === 'dev') return 'app.channel.dev'
  if (channel === 'beta') return 'app.channel.beta'
  return null
}

/** Per-channel data folder under appData. */
export function channelDataFolder(channel: AppChannel): string {
  if (channel === 'dev') return 'agent-underscore-dev'
  if (channel === 'beta') return 'agent-underscore-beta'
  return 'agent-underscore'
}

/** AppUserModelId and installer appId, distinct per channel for side-by-side installs. */
export function channelAppId(channel: AppChannel): string {
  if (channel === 'dev') return 'com.agentunderscore.app.dev'
  if (channel === 'beta') return 'com.agentunderscore.app.beta'
  return 'com.agentunderscore.app'
}

/** Default automatic-update channel for a build. */
export function defaultUpdateChannel(channel: AppChannel): UpdateChannel {
  return channel === 'beta' ? 'prerelease' : 'stable'
}

/** Stable MCP broker proxy port; dev and beta use neighboring ports to coexist. */
export const BROKER_PROXY_PORT = 19879

/** MCP broker proxy port for one channel; stable keeps the documented port. */
export function channelBrokerPort(channel: AppChannel): number {
  if (channel === 'dev') return BROKER_PROXY_PORT + 1
  if (channel === 'beta') return BROKER_PROXY_PORT + 2
  return BROKER_PROXY_PORT
}
