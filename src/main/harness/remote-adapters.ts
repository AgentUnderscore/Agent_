import type { RemoteProfile } from '../../shared/harness/remote'
import { remoteAdapterId } from '../../shared/harness/remote'
import type { RuntimeAdapter } from '../../shared/harness/runtime'
import { createRemoteOpenCodePort } from '../opencode/adapter'
import { OpenCodeRuntimeAdapter } from './opencode-adapter'
import { RemoteA2aRuntimeAdapter } from './remote-a2a-adapter'

/** Shared construction options for remote OpenCode and A2A profile adapters. */
export interface RemoteAdapterOptions {
  /** Read the profile credential from SecretStore at use time; never settings. */
  readSecret: () => Promise<string | null>
  fetchImpl?: typeof fetch
  now?: () => number
  idFactory?: () => string
  requestTimeoutMs?: number
  pollIntervalMs?: number
  cancelTimeoutMs?: number
}

function openCodeAdapter(
  profile: Extract<RemoteProfile, { kind: 'opencode' }>,
  options: RemoteAdapterOptions
): RuntimeAdapter {
  const port = createRemoteOpenCodePort({
    baseUrl: profile.baseUrl,
    ...(profile.auth === 'basic'
      ? {
          password: async (): Promise<string> => {
            const password = await options.readSecret()
            if (!password) {
              throw new Error(
                `Remote OpenCode password is not configured for profile "${profile.name}"`
              )
            }
            return password
          }
        }
      : {})
  })
  return new OpenCodeRuntimeAdapter({
    id: remoteAdapterId(profile),
    name: profile.name,
    port,
    ...(options.now ? { now: options.now } : {}),
    ...(options.idFactory ? { idFactory: options.idFactory } : {})
  })
}

/**
 * When to use: composition or tests register a saved remote profile as a
 * runtime adapter; OpenCode reuses the local port over HTTP and A2A uses the
 * SDK JSON-RPC v1 client, with both reading credentials from SecretStore.
 */
export function createRemoteRuntimeAdapter(
  profile: RemoteProfile,
  options: RemoteAdapterOptions
): RuntimeAdapter {
  if (profile.kind === 'opencode') return openCodeAdapter(profile, options)
  return new RemoteA2aRuntimeAdapter({
    profile,
    readToken: options.readSecret,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.idFactory ? { idFactory: options.idFactory } : {}),
    ...(options.requestTimeoutMs !== undefined
      ? { requestTimeoutMs: options.requestTimeoutMs }
      : {}),
    ...(options.pollIntervalMs !== undefined ? { pollIntervalMs: options.pollIntervalMs } : {}),
    ...(options.cancelTimeoutMs !== undefined ? { cancelTimeoutMs: options.cancelTimeoutMs } : {})
  })
}
