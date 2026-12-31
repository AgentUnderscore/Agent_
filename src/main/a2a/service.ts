import type { Server } from 'node:http'
import { networkInterfaces } from 'node:os'
import { InMemoryTaskStore, type TaskStore } from '@a2a-js/sdk/server'
import {
  a2aExposureSchema,
  a2aServerSettingsSchema,
  defaultA2aServerSettings,
  type A2aExposure,
  type A2aExposureStatus,
  type A2aServerSettings,
  type A2aServerStatus,
  type A2aState
} from '../../shared/a2a-server'
import { createA2aHttpServer, type A2aHttpState } from './http'
import { resolveExposure, type ExposureDirectories, type ResolvedExposure } from './exposures'
import type { ExposureRuntime } from './runtime'
import {
  createExposureRuntimeManager,
  type ExposureRuntimeManager,
  type RuntimeShutdownOptions
} from './runtime-manager'
import { failRemovedExposures, failUnavailableExposures } from './task-recovery'
import type { A2aOrchestrator } from './types'

/** Dependencies for the A2A v1.0 server service. */
export interface A2aServerDeps {
  orchestrator: A2aOrchestrator
  directories: ExposureDirectories
  readSettings: () => Promise<A2aServerSettings>
  /** Resolve the current bearer token from SecretStore; null when unset. */
  readToken?: () => Promise<string | null>
  /** Whether the currently configured token has a durable encrypted row. */
  tokenPersisted?: () => Promise<boolean>
  /** Whether the OS keychain can persist secrets in this run. */
  secureStorageAvailable?: () => Promise<boolean>
  /** Build the per-exposure task store; defaults to memory for focused tests. */
  taskStoreFor?: (exposureId: string) => TaskStore
  /** Exposure ids that still have persisted tasks, used to fail removed exposures. */
  listStoredExposureIds?: () => Promise<string[]>
  now?: () => number
}

interface ServiceState {
  deps: A2aServerDeps
  now: () => number
  settings: A2aServerSettings
  loaded: boolean
  http: A2aHttpState | null
  server: Server | null
  manager: ExposureRuntimeManager | null
  baseUrl?: string
  port?: number
  running: boolean
  startedAt?: number
  error?: string
  queue: Promise<void>
}

function coerceSettings(input: unknown): A2aServerSettings {
  const parsed = a2aServerSettingsSchema.safeParse(input)
  if (parsed.success) return parsed.data
  const raw =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const exposures: A2aExposure[] = []
  const seen = new Set<string>()
  if (Array.isArray(raw.exposures)) {
    for (const item of raw.exposures) {
      const exposure = a2aExposureSchema.safeParse(item)
      if (!exposure.success || seen.has(exposure.data.id) || exposures.length >= 20) continue
      seen.add(exposure.data.id)
      exposures.push(exposure.data)
    }
  }
  return {
    enabled: raw.enabled === true,
    mode: raw.mode === 'lan' ? 'lan' : 'loopback',
    exposures
  }
}

async function ensureLoaded(state: ServiceState): Promise<void> {
  if (state.loaded) return
  state.loaded = true
  try {
    state.settings = coerceSettings(await state.deps.readSettings())
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error)
  }
}

function isPrivateIpv4(address: string): boolean {
  const octets = address.split('.').map(Number)
  if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet))) return false
  const [first, second] = octets
  if (first === 10) return true
  if (first === 172 && second !== undefined && second >= 16 && second <= 31) return true
  return first === 192 && second === 168
}

/**
 * When to use: LAN mode needs a reachable non-internal IPv4 for card URLs;
 * prefer RFC1918 addresses over public ones and avoid APIPA/link-local.
 */
export function pickLanIpv4(
  interfaces: ReturnType<typeof networkInterfaces> = networkInterfaces()
): string {
  const candidates: string[] = []
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' && (entry.family as unknown) !== 4) continue
      if (entry.internal) continue
      candidates.push(entry.address)
    }
  }
  const privateAddress = candidates.find(isPrivateIpv4)
  if (privateAddress) return privateAddress
  const routable = candidates.find((address) => !address.startsWith('169.254.'))
  return routable ?? '127.0.0.1'
}

function listen(server: Server, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = (): void => {
      server.off('error', onError)
      const address = server.address()
      if (address && typeof address === 'object') resolve(address.port)
      else reject(new Error('Server did not report a listening port'))
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(0, host)
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      resolve()
    }
    try {
      server.close(() => done())
      server.closeAllConnections?.()
    } catch {
      done()
    }
  })
}

async function exposureStatus(
  state: ServiceState,
  exposure: A2aExposure
): Promise<A2aExposureStatus> {
  try {
    const resolved = await resolveExposure(state.deps.directories, exposure)
    let runtime: ExposureRuntime | undefined
    const manager = state.manager
    if (state.running && manager) {
      runtime = (await manager.sync(exposure.id, resolved)) ?? undefined
      if (!state.running) runtime = undefined
    }
    return {
      id: exposure.id,
      kind: exposure.kind,
      targetId: exposure.targetId,
      name: resolved.name,
      description: resolved.description,
      available: true,
      ...(runtime ? { cardUrl: runtime.cardUrl, jsonRpcUrl: runtime.jsonRpcUrl } : {})
    }
  } catch (error) {
    if (state.running && state.manager) {
      await state.manager.invalidate(exposure.id).catch(() => undefined)
    }
    return {
      id: exposure.id,
      kind: exposure.kind,
      targetId: exposure.targetId,
      name: exposure.targetId,
      available: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

async function buildStatus(state: ServiceState): Promise<A2aServerStatus> {
  const exposures = await Promise.all(
    state.settings.exposures.map((exposure) => exposureStatus(state, exposure))
  )
  return {
    available: true,
    running: state.running,
    mode: state.settings.mode,
    ...(state.running && state.baseUrl ? { baseUrl: state.baseUrl } : {}),
    ...(state.running && state.port !== undefined ? { port: state.port } : {}),
    ...(state.error ? { error: state.error } : {}),
    ...(state.running && state.startedAt !== undefined ? { startedAt: state.startedAt } : {}),
    exposures
  }
}

async function stopService(
  state: ServiceState,
  nextExposureIds?: ReadonlySet<string>
): Promise<void> {
  const http = state.http
  const server = state.server
  state.http = null
  state.server = null
  state.manager = null
  state.running = false
  state.baseUrl = undefined
  state.port = undefined
  state.startedAt = undefined
  state.error = undefined
  if (http) http.disposed = true
  let serverClosed: Promise<void> | null = null
  if (server) {
    // Stop accepting requests before waiting on slow room-task cancellations.
    serverClosed = new Promise<void>((resolve) => {
      try {
        server.close(() => resolve())
      } catch {
        resolve()
      }
    })
  }
  const shutdownOptions: RuntimeShutdownOptions = nextExposureIds
    ? {
        preserveInputRequired: false,
        failInputRequired: (runtime) =>
          nextExposureIds.has(runtime.exposure.id)
            ? null
            : `Exposure "${runtime.exposure.id}" was removed`
      }
    : { preserveInputRequired: true }
  if (http) {
    if (http.shutdown) {
      await http.shutdown(shutdownOptions).catch(() => undefined)
    } else {
      await Promise.allSettled(
        [...http.runtimes.values()].map((runtime) =>
          runtime.executor.abortAll(
            nextExposureIds && !nextExposureIds.has(runtime.exposure.id)
              ? {
                  preserveInputRequired: false,
                  failReason: `Exposure "${runtime.exposure.id}" was removed`
                }
              : { preserveInputRequired: !nextExposureIds }
          )
        )
      )
    }
    http.runtimes.clear()
    // Let abortAll's canceled events flush through any open SSE handlers.
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  if (server && serverClosed) {
    server.closeAllConnections?.()
    await serverClosed
  }
}

function defaultTaskStore(): TaskStore {
  return new InMemoryTaskStore()
}

async function readSecretState(state: ServiceState): Promise<{
  tokenConfigured: boolean
  tokenPersisted: boolean
  secureStorageAvailable: boolean
}> {
  try {
    const [token, persisted, secure] = await Promise.all([
      state.deps.readToken ? state.deps.readToken() : Promise.resolve(null),
      state.deps.tokenPersisted ? state.deps.tokenPersisted() : Promise.resolve(false),
      state.deps.secureStorageAvailable
        ? state.deps.secureStorageAvailable()
        : Promise.resolve(true)
    ])
    const configured = typeof token === 'string' && token.trim().length > 0
    return {
      tokenConfigured: configured,
      tokenPersisted: configured && persisted,
      secureStorageAvailable: secure
    }
  } catch {
    return { tokenConfigured: false, tokenPersisted: false, secureStorageAvailable: false }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function loadNextSettings(
  state: ServiceState,
  explicit?: A2aServerSettings
): Promise<A2aServerSettings | null> {
  if (explicit) return coerceSettings(explicit)
  try {
    return coerceSettings(await state.deps.readSettings())
  } catch (error) {
    await stopService(state)
    state.loaded = true
    state.error = errorMessage(error)
    return null
  }
}

async function resolveExposures(
  directories: ExposureDirectories,
  exposures: A2aExposure[]
): Promise<Array<ResolvedExposure | null>> {
  return Promise.all(
    exposures.map(async (exposure) => {
      try {
        return await resolveExposure(directories, exposure)
      } catch {
        return null
      }
    })
  )
}

function buildHttpState(next: A2aServerSettings, token: string): A2aHttpState {
  return {
    runtimes: new Map(),
    ...(token ? { token } : {}),
    exposureCount: next.exposures.length,
    exposureIds: next.exposures.map((exposure) => exposure.id),
    loopbackOnly: next.mode === 'loopback' && !token,
    disposed: false
  }
}

async function startService(
  state: ServiceState,
  explicit?: A2aServerSettings
): Promise<void> {
  const next = await loadNextSettings(state, explicit)
  if (!next) return
  await stopService(state, new Set(next.exposures.map((exposure) => exposure.id)))
  state.settings = next
  state.loaded = true
  const taskStoreFor = state.deps.taskStoreFor ?? defaultTaskStore
  const storedIds = (await state.deps.listStoredExposureIds?.().catch(() => [])) ?? []
  await failRemovedExposures(next.exposures, storedIds, taskStoreFor)
  if (!next.enabled) return
  let token: string
  try {
    token = (await state.deps.readToken?.())?.trim() ?? ''
  } catch (error) {
    state.error = errorMessage(error)
    return
  }
  if (next.mode === 'lan' && token.length < 16) {
    state.error = 'LAN mode requires a bearer token of at least 16 characters'
    return
  }
  const resolvedList = await resolveExposures(state.deps.directories, next.exposures)
  await failUnavailableExposures(next.exposures, resolvedList, taskStoreFor)
  const httpState = buildHttpState(next, token)
  const server = createA2aHttpServer(httpState)
  const host = next.mode === 'lan' ? '0.0.0.0' : '127.0.0.1'
  const publicHost = next.mode === 'lan' ? pickLanIpv4() : '127.0.0.1'
  let active = true
  let manager: ExposureRuntimeManager | null = null
  try {
    const port = await listen(server, host)
    const baseUrl = `http://${publicHost}:${port}`
    manager = createExposureRuntimeManager({
      exposures: next.exposures,
      baseUrl,
      directories: state.deps.directories,
      orchestrator: state.deps.orchestrator,
      taskStoreFor,
      isActive: () => active && !httpState.disposed
    })
    httpState.resolveRuntime = (id) => manager!.resolve(id)
    httpState.shutdown = (options) => manager!.shutdown(options)
    for (const resolved of resolvedList) {
      if (resolved) await manager.sync(resolved.id, resolved)
    }
    state.http = httpState
    state.server = server
    state.manager = manager
    state.baseUrl = baseUrl
    state.port = port
    state.running = true
    state.startedAt = state.now()
    state.error = undefined
  } catch (error) {
    active = false
    state.error = errorMessage(error)
    httpState.disposed = true
    if (manager) await manager.shutdown().catch(() => undefined)
    httpState.runtimes.clear()
    await closeServer(server)
  }
}

function enqueue(state: ServiceState, operation: () => Promise<void>): Promise<void> {
  const run = state.queue.then(operation, operation)
  state.queue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

async function readServiceState(state: ServiceState): Promise<A2aState> {
  await state.queue
  await ensureLoaded(state)
  return {
    settings: state.settings,
    status: await buildStatus(state),
    ...(await readSecretState(state))
  }
}

async function readServiceStatus(state: ServiceState): Promise<A2aServerStatus> {
  await state.queue
  await ensureLoaded(state)
  return buildStatus(state)
}

/**
 * When to use: app composition needs the A2A v1.0 JSON-RPC server that exposes
 * selected agents/teams over loopback or token-protected LAN routes.
 */
export class A2aServerService {
  private readonly state: ServiceState

  constructor(deps: A2aServerDeps) {
    this.state = {
      deps,
      now: deps.now ?? Date.now,
      settings: defaultA2aServerSettings(),
      loaded: false,
      http: null,
      server: null,
      manager: null,
      running: false,
      queue: Promise.resolve()
    }
  }

  /** Read saved settings and start the server when enabled. */
  start(): Promise<void> {
    return enqueue(this.state, () => startService(this.state))
  }

  /** Stop the HTTP server and abort every active polling loop. */
  stop(): Promise<void> {
    return enqueue(this.state, () => stopService(this.state))
  }

  /** Apply fresh settings live: stop the old server and start the new one if enabled. */
  apply(settings: A2aServerSettings): Promise<void> {
    const next = coerceSettings(settings)
    return enqueue(this.state, () => startService(this.state, next))
  }

  /** Read effective settings plus live status and resolved exposure URLs. */
  getState(): Promise<A2aState> {
    return readServiceState(this.state)
  }

  /** Read live server status and resolved exposure URLs. */
  getStatus(): Promise<A2aServerStatus> {
    return readServiceStatus(this.state)
  }
}
