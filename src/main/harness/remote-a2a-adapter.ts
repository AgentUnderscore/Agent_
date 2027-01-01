import { randomUUID } from 'node:crypto'
import type { RemoteProfile } from '../../shared/harness/remote'
import { remoteAdapterId } from '../../shared/harness/remote'
import type {
  OpenSessionRequest,
  RuntimeAdapter,
  RuntimeCapabilities,
  RuntimeProbeResult,
  RuntimeSession
} from '../../shared/harness/runtime'
import { capabilitySnapshot } from './capabilities'
import { nativeRefFrom, probeSafely, sessionIdOf } from './records'
import { createRemoteA2aClient, type RemoteA2aClient } from './remote-a2a-client'
import { RemoteA2aSession } from './remote-a2a-session'
import { withTimeout } from './with-timeout'

/** Options for one remote A2A profile adapter. */
export interface RemoteA2aRuntimeAdapterOptions {
  profile: Extract<RemoteProfile, { kind: 'a2a' }>
  /** Read the bearer token from SecretStore; called per request. */
  readToken: () => Promise<string | null>
  /** Injected client for tests; production builds one from the profile card. */
  client?: RemoteA2aClient
  fetchImpl?: typeof fetch
  now?: () => number
  idFactory?: () => string
  requestTimeoutMs?: number
  pollIntervalMs?: number
  cancelTimeoutMs?: number
}

const CAPABILITY_OVERRIDES: Partial<RuntimeCapabilities> = {
  queue: true,
  approvals: true,
  questions: true,
  resume: true
}

const DEFAULT_REQUEST_TIMEOUT_MS = 20_000

/**
 * When to use: a remote A2A profile should appear as a peer-room participant.
 * Discovers and caches the v1.0 JSON-RPC agent card, probes availability and
 * opens sessions that map contextId/taskId to runtime turns.
 */
export class RemoteA2aRuntimeAdapter implements RuntimeAdapter {
  readonly id: string
  readonly name: string
  private readonly now: () => number
  private readonly idFactory: () => string
  private readonly timeoutMs: number
  private clientPromise: Promise<RemoteA2aClient> | null = null

  constructor(private readonly options: RemoteA2aRuntimeAdapterOptions) {
    this.id = remoteAdapterId(options.profile)
    this.name = options.profile.name
    this.now = options.now ?? Date.now
    this.idFactory = options.idFactory ?? randomUUID
    this.timeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
  }

  private loadClient(): Promise<RemoteA2aClient> {
    if (!this.clientPromise) {
      const pending = this.options.client
        ? Promise.resolve(this.options.client)
        : createRemoteA2aClient({
            baseUrl: this.options.profile.baseUrl,
            cardPath: this.options.profile.cardPath,
            auth: this.options.profile.auth,
            readToken: this.options.readToken,
            ...(this.options.fetchImpl ? { fetchImpl: this.options.fetchImpl } : {})
          })
      this.clientPromise = pending.catch((error: unknown) => {
        this.clientPromise = null
        throw error
      })
    }
    return this.clientPromise
  }

  /** Probe card discovery and v1 JSON-RPC compatibility. */
  probe(): Promise<RuntimeProbeResult> {
    return probeSafely(async () => {
      const client = await withTimeout(
        this.loadClient(),
        this.timeoutMs,
        'Remote A2A card discovery timed out'
      )
      return {
        available: true,
        ...(client.card.version ? { version: client.card.version } : {})
      }
    })
  }

  /** Remote A2A tasks are coarse: status updates and whole final artifacts. */
  async capabilities(): Promise<RuntimeCapabilities> {
    return capabilitySnapshot(CAPABILITY_OVERRIDES)
  }

  /** Open a session bound to a new or stored A2A context id. */
  async openSession(request: OpenSessionRequest = {}): Promise<RuntimeSession> {
    const sessionId = sessionIdOf(request, this.idFactory)
    const contextId = nativeRefFrom(request, ['nativeRef', 'a2aContextId', 'contextId'])
    const client = await withTimeout(
      this.loadClient(),
      this.timeoutMs,
      'Remote A2A card discovery timed out'
    )
    return new RemoteA2aSession({
      id: sessionId,
      ...(contextId ? { contextId } : {}),
      client,
      now: this.now,
      idFactory: this.idFactory,
      ...(this.options.pollIntervalMs !== undefined
        ? { pollIntervalMs: this.options.pollIntervalMs }
        : {}),
      ...(this.options.cancelTimeoutMs !== undefined
        ? { cancelTimeoutMs: this.options.cancelTimeoutMs }
        : {})
    })
  }
}
