import type { AgentCard } from '@a2a-js/sdk'
import {
  DefaultExecutionEventBusManager,
  DefaultRequestHandler,
  InMemoryTaskStore,
  JsonRpcTransportHandler,
  type TaskStore
} from '@a2a-js/sdk/server'
import { buildAgentCard } from './card'
import { ExposureExecutor } from './executor'
import { exposureFingerprint, type ResolvedExposure } from './exposures'
import type { A2aOrchestrator } from './types'

/** Everything served for one available exposure: card, handler and executor. */
export interface ExposureRuntime {
  exposure: ResolvedExposure
  fingerprint: string
  card: AgentCard
  requestHandler: DefaultRequestHandler
  transport: JsonRpcTransportHandler
  executor: ExposureExecutor
  cardUrl: string
  jsonRpcUrl: string
}

/** Options for building one exposure's A2A handler chain. */
export interface ExposureRuntimeOptions {
  exposure: ResolvedExposure
  baseUrl: string
  orchestrator: A2aOrchestrator
  /** Exposure-scoped persistent task store built by the runtime manager. */
  taskStore?: TaskStore
}

/**
 * When to use: the A2A HTTP server starts or restarts and needs a fresh
 * JSON-RPC transport handler and room-backed executor per exposure, sharing the
 * exposure-scoped task store passed in by the runtime manager.
 */
export function createExposureRuntime(options: ExposureRuntimeOptions): ExposureRuntime {
  const { exposure, baseUrl } = options
  const jsonRpcUrl = `${baseUrl}/a2a/${exposure.id}`
  const card = buildAgentCard(exposure, baseUrl)
  const taskStore = options.taskStore ?? new InMemoryTaskStore()
  const eventBusManager = new DefaultExecutionEventBusManager()
  const executor = new ExposureExecutor({
    exposure,
    orchestrator: options.orchestrator,
    taskStore,
    eventBusManager
  })
  const requestHandler = new DefaultRequestHandler(card, taskStore, executor, eventBusManager)
  const transport = new JsonRpcTransportHandler(requestHandler)
  return {
    exposure,
    fingerprint: exposureFingerprint(exposure),
    card,
    requestHandler,
    transport,
    executor,
    cardUrl: `${baseUrl}/a2a/${exposure.id}/.well-known/agent-card.json`,
    jsonRpcUrl
  }
}
