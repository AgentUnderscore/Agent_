import { timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import {
  A2A_VERSION_HEADER,
  Extensions,
  HTTP_EXTENSION_HEADER,
  SSE_HEADERS,
  formatSSEErrorEvent,
  formatSSEEvent
} from '@a2a-js/sdk'
import {
  JsonRpcTransportHandler,
  defaultServerCallContextBuilder,
  validateVersion
} from '@a2a-js/sdk/server'
import { A2A_ERROR_CODE, ContentTypeNotSupportedError } from '@a2a-js/sdk/errors'
import type { ExposureRuntime } from './runtime'
import type { RuntimeShutdownOptions } from './runtime-manager'

/** Mutable state the HTTP routes read for the current server run. */
export interface A2aHttpState {
  runtimes: Map<string, ExposureRuntime>
  token?: string
  exposureCount: number
  /** Configured exposure ids in settings order, used for the root card. */
  exposureIds?: string[]
  /** Live runtime resolution/validation; falls back to runtimes map when absent. */
  resolveRuntime?: (id: string) => Promise<ExposureRuntime | null>
  /** Abort all runtimes, watchers and in-flight executes during stop/apply. */
  shutdown?: (options?: RuntimeShutdownOptions) => Promise<void>
  /** Tokenless loopback mode rejects non-loopback Host/Origin headers. */
  loopbackOnly: boolean
  /** Set once stop/apply begins so racing requests are rejected. */
  disposed?: boolean
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function authorized(header: string | undefined, token: string | undefined): boolean {
  if (!token) return true
  if (!header) return false
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  if (!match) return false
  const expected = Buffer.from(token)
  const received = Buffer.from(match[1]!)
  return expected.length === received.length && timingSafeEqual(expected, received)
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (!res.headersSent) {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
  }
  res.end(JSON.stringify(body))
}

function rpcIdOf(body: unknown): string | number | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const id = (body as Record<string, unknown>).id
  if (typeof id === 'string' || typeof id === 'number' || id === null) return id
  return null
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === 'function'
  )
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = ''
    req.setEncoding('utf8')
    req.on('data', (chunk: string) => {
      data += chunk
      if (data.length > 5_000_000) {
        reject(new Error('Request body too large'))
        req.destroy()
      }
    })
    req.on('end', () => resolve(data))
    req.on('error', reject)
  })
}

async function streamRpc(
  res: ServerResponse,
  stream: AsyncIterable<unknown>,
  requestBody: unknown
): Promise<void> {
  const iterator = stream[Symbol.asyncIterator]()
  let closed = false
  const onClose = (): void => {
    closed = true
    void iterator.return?.()
  }
  res.on('close', onClose)
  let first: IteratorResult<unknown>
  try {
    first = await iterator.next()
  } catch (error) {
    res.off('close', onClose)
    if (!closed && !res.destroyed && !res.writableEnded) {
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id: rpcIdOf(requestBody),
        error: JsonRpcTransportHandler.mapToJSONRPCError(error)
      })
    }
    return
  }
  if (closed || res.destroyed || res.writableEnded) {
    res.off('close', onClose)
    void iterator.return?.()
    return
  }
  for (const [key, value] of Object.entries(SSE_HEADERS)) res.setHeader(key, value)
  res.statusCode = 200
  res.flushHeaders()
  try {
    if (!first.done && !closed && !res.destroyed) res.write(formatSSEEvent(first.value))
    while (!closed && !res.destroyed && !res.writableEnded) {
      const next = await iterator.next()
      if (next.done || closed || res.destroyed) break
      res.write(formatSSEEvent(next.value))
    }
  } catch (error) {
    const envelope = {
      jsonrpc: '2.0',
      id: rpcIdOf(requestBody),
      error: JsonRpcTransportHandler.mapToJSONRPCError(error)
    }
    if (!res.writableEnded && !res.destroyed) res.write(formatSSEErrorEvent(envelope))
  } finally {
    res.off('close', onClose)
    if (!res.writableEnded && !res.destroyed) res.end()
  }
}

async function handleRpcRequest(
  runtime: ExposureRuntime,
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const rawContentType = headerValue(req.headers['content-type'])
  if (rawContentType) {
    const mediaType = rawContentType.split(';', 1)[0]?.trim().toLowerCase()
    if (mediaType !== 'application/json') {
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id: null,
        error: JsonRpcTransportHandler.mapToJSONRPCError(
          new ContentTypeNotSupportedError(
            `Unsupported Content-Type "${rawContentType}"; expected application/json.`
          )
        )
      })
      return
    }
  }
  const raw = await readBody(req)
  let body: unknown
  if (raw.trim() !== '' && rawContentType) {
    try {
      body = JSON.parse(raw)
    } catch {
      sendJson(res, 200, {
        jsonrpc: '2.0',
        id: null,
        error: { code: A2A_ERROR_CODE.PARSE_ERROR, message: 'Invalid JSON payload.' }
      })
      return
    }
  }
  try {
    const context = defaultServerCallContextBuilder({
      extensions: Extensions.parseServiceParameter(headerValue(req.headers['a2a-extensions'])),
      user: undefined,
      headers: req.headers,
      requestedVersion: headerValue(req.headers[A2A_VERSION_HEADER.toLowerCase()])
    })
    const card = await runtime.requestHandler.getAgentCard()
    validateVersion(context.requestedVersion, card, 'JSONRPC')
    const result = await runtime.transport.handle(body as string | Record<string, unknown>, context)
    if (context.activatedExtensions) {
      res.setHeader(HTTP_EXTENSION_HEADER, Array.from(context.activatedExtensions))
    }
    if (isAsyncIterable(result)) await streamRpc(res, result, body)
    else sendJson(res, 200, result)
  } catch (error) {
    const mapped = JsonRpcTransportHandler.mapToJSONRPCError(error)
    const envelope = { jsonrpc: '2.0', id: rpcIdOf(body), error: mapped }
    const status = mapped.code === A2A_ERROR_CODE.INTERNAL_ERROR ? 500 : 200
    if (!res.headersSent) sendJson(res, status, envelope)
    else if (!res.writableEnded) res.end()
  }
}

async function runtimeById(
  state: A2aHttpState,
  rawId: string
): Promise<ExposureRuntime | undefined> {
  let id: string
  try {
    id = decodeURIComponent(rawId)
  } catch {
    return undefined
  }
  if (state.resolveRuntime) return (await state.resolveRuntime(id)) ?? undefined
  return state.runtimes.get(id)
}

function sendExposureNotFound(res: ServerResponse): void {
  sendJson(res, 404, { error: 'Exposure not found' })
}

function requireMethod(req: IncomingMessage, res: ServerResponse, method: string): boolean {
  if (req.method === method) return true
  sendJson(res, 405, { error: 'Method not allowed' })
  return false
}

function sendCard(res: ServerResponse, runtime: ExposureRuntime | undefined): void {
  if (!runtime) {
    sendExposureNotFound(res)
    return
  }
  sendJson(res, 200, runtime.card)
}

function isLoopbackHostname(hostname: string): boolean {
  const value = hostname.toLowerCase()
  return value === 'localhost' || value === '127.0.0.1' || value === '::1' || value === '[::1]'
}

function isLoopbackHostHeader(header: string | undefined): boolean {
  if (!header) return false
  const value = header.trim().toLowerCase()
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end === -1) return false
    const address = value.slice(1, end)
    const rest = value.slice(end + 1)
    return address === '::1' && (rest === '' || /^:\d+$/.test(rest))
  }
  const colon = value.indexOf(':')
  const name = colon === -1 ? value : value.slice(0, colon)
  const port = colon === -1 ? '' : value.slice(colon)
  return isLoopbackHostname(name) && (port === '' || /^:\d+$/.test(port))
}

function isLoopbackOrigin(header: string): boolean {
  try {
    const url = new URL(header)
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLoopbackHostname(url.hostname)
  } catch {
    return false
  }
}

function loopbackRequestAllowed(req: IncomingMessage): boolean {
  if (!isLoopbackHostHeader(headerValue(req.headers.host))) return false
  const origin = headerValue(req.headers.origin)
  return !origin || isLoopbackOrigin(origin)
}

async function routeRequest(
  state: A2aHttpState,
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (state.disposed) {
    sendJson(res, 503, { error: 'Server stopping' })
    return
  }
  if (!authorized(req.headers.authorization, state.token)) {
    res.setHeader('WWW-Authenticate', 'Bearer')
    sendJson(res, 401, { error: 'Unauthorized' })
    return
  }
  if (state.loopbackOnly && !loopbackRequestAllowed(req)) {
    sendJson(res, 403, { error: 'Forbidden host or origin' })
    return
  }
  const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
  if (pathname === '/.well-known/agent-card.json') {
    const rootId =
      state.exposureIds?.length === 1 && state.resolveRuntime ? state.exposureIds[0] : null
    const root = rootId
      ? ((await state.resolveRuntime?.(rootId)) ?? undefined)
      : state.exposureCount === 1
        ? state.runtimes.values().next().value
        : undefined
    if (state.disposed) {
      sendJson(res, 503, { error: 'Server stopping' })
      return
    }
    if (requireMethod(req, res, 'GET')) sendCard(res, root)
    return
  }
  const cardMatch = /^\/a2a\/([^/]+)\/\.well-known\/agent-card\.json$/.exec(pathname)
  if (cardMatch) {
    const runtime = await runtimeById(state, cardMatch[1]!)
    if (state.disposed) {
      sendJson(res, 503, { error: 'Server stopping' })
      return
    }
    if (!runtime) {
      sendExposureNotFound(res)
      return
    }
    if (requireMethod(req, res, 'GET')) sendJson(res, 200, runtime.card)
    return
  }
  const rpcMatch = /^\/a2a\/([^/]+)\/?$/.exec(pathname)
  if (rpcMatch) {
    const runtime = await runtimeById(state, rpcMatch[1]!)
    if (state.disposed) {
      sendJson(res, 503, { error: 'Server stopping' })
      return
    }
    if (!runtime) {
      sendExposureNotFound(res)
      return
    }
    if (!requireMethod(req, res, 'POST')) return
    await handleRpcRequest(runtime, req, res)
    return
  }
  sendJson(res, 404, { error: 'Not found' })
}

/**
 * When to use: the A2A server service needs a raw node:http server that serves
 * exposure cards and the SDK JSON-RPC handler with bearer auth and SSE.
 */
export function createA2aHttpServer(state: A2aHttpState): Server {
  return createServer((req, res) => {
    void routeRequest(state, req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Internal server error'
      if (!res.headersSent) sendJson(res, 500, { error: message })
      else if (!res.writableEnded) res.end()
    })
  })
}
