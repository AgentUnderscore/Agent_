import type {
  AgentCard,
  CancelTaskRequest,
  GetTaskRequest,
  SendMessageResult,
  StreamResponse,
  SubscribeToTaskRequest,
  Task as SdkTask
} from '@a2a-js/sdk'
import {
  ClientFactory,
  ClientFactoryOptions,
  DefaultAgentCardResolver,
  JsonRpcTransportFactory,
  type RequestOptions
} from '@a2a-js/sdk/client'
import type { SendMessageRequest } from '@a2a-js/sdk'

/** The subset of the SDK client the remote A2A adapter depends on. */
export interface RemoteA2aClient {
  readonly card: AgentCard
  sendMessage(request: SendMessageRequest, options?: RequestOptions): Promise<SendMessageResult>
  sendMessageStream(
    request: SendMessageRequest,
    options?: RequestOptions
  ): AsyncGenerator<StreamResponse, void, undefined>
  resubscribeTask(
    request: SubscribeToTaskRequest,
    options?: RequestOptions
  ): AsyncGenerator<StreamResponse, void, undefined>
  getTask(request: GetTaskRequest, options?: RequestOptions): Promise<SdkTask>
  cancelTask(request: CancelTaskRequest, options?: RequestOptions): Promise<SdkTask>
}

/** Inputs for building one authenticated JSON-RPC A2A client. */
export interface RemoteA2aClientOptions {
  baseUrl: string
  cardPath: string
  auth: 'none' | 'bearer'
  /** Read the bearer token from SecretStore on every request. */
  readToken: () => Promise<string | null>
  fetchImpl?: typeof fetch
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function baseFetch(fetchImpl?: typeof fetch): typeof fetch {
  if (fetchImpl) return fetchImpl
  return (input, init) => fetch(input, init)
}

/**
 * When to use: one remote A2A profile is configured with bearer auth. Reads the
 * token from SecretStore before each request and never stores it in settings,
 * room metadata or card state; a missing token fails clearly.
 */
export function createRemoteA2aFetch(options: {
  auth: 'none' | 'bearer'
  readToken: () => Promise<string | null>
  fetchImpl?: typeof fetch
}): typeof fetch {
  const base = baseFetch(options.fetchImpl)
  if (options.auth === 'none') return base
  return async (input, init) => {
    const token = await options.readToken()
    if (!token) throw new Error('Remote A2A bearer token is not configured')
    const headers = new Headers(init?.headers)
    headers.set('Authorization', `Bearer ${token}`)
    return base(input, { ...init, headers })
  }
}

function majorVersion(version: string | undefined): number | null {
  if (!version) return null
  const match = /^(\d+)(?:\.|$)/.exec(version.trim())
  return match ? Number(match[1]) : null
}

/**
 * When to use: card discovery for a remote A2A participant must reject agents
 * without a v1 JSON-RPC interface instead of silently falling back or using
 * legacy v0.3 compatibility.
 */
export function assertV1JsonRpcCard(card: AgentCard): void {
  const interfaces = Array.isArray(card.supportedInterfaces) ? card.supportedInterfaces : []
  const jsonRpc = interfaces.filter(
    (item) => item.protocolBinding.trim().toUpperCase() === 'JSONRPC'
  )
  if (jsonRpc.length === 0) {
    throw new Error('Remote A2A agent does not advertise a JSON-RPC interface')
  }
  const v1 = jsonRpc.find((item) => majorVersion(item.protocolVersion) === 1)
  if (!v1) {
    const version = jsonRpc[0]?.protocolVersion || '0.3'
    throw new Error(`Unsupported A2A protocol version "${version}" (v1.0 required)`)
  }
}

/** Fetch and validate the agent card, then build a JSON-RPC-only v1 client. */
export async function createRemoteA2aClient(
  options: RemoteA2aClientOptions
): Promise<RemoteA2aClient> {
  const authFetch = createRemoteA2aFetch({
    auth: options.auth,
    readToken: options.readToken,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {})
  })
  const resolver = new DefaultAgentCardResolver({ fetchImpl: authFetch })
  const card = await resolver.resolve(options.baseUrl, options.cardPath)
  assertV1JsonRpcCard(card)
  const factory = new ClientFactory(
    ClientFactoryOptions.createFrom(ClientFactoryOptions.default, {
      transports: [new JsonRpcTransportFactory({ fetchImpl: authFetch })],
      cardResolver: resolver
    })
  )
  let client
  try {
    client = await factory.createFromAgentCard(card)
  } catch (error) {
    throw new Error(`Remote A2A client setup failed: ${messageOf(error)}`, { cause: error })
  }
  return {
    card,
    sendMessage: (request, requestOptions) => client.sendMessage(request, requestOptions),
    sendMessageStream: (request, requestOptions) =>
      client.sendMessageStream(request, requestOptions),
    resubscribeTask: (request, requestOptions) => client.resubscribeTask(request, requestOptions),
    getTask: (request, requestOptions) => client.getTask(request, requestOptions),
    cancelTask: (request, requestOptions) => client.cancelTask(request, requestOptions)
  }
}
