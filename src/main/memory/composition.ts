import type { BotRegistry } from '../bots/registry'
import type { ChatRegistry } from '../chats/registry'
import type { PeerRoomOrchestrator } from '../harness/room-orchestrator'
import type { OpenCodePort } from '../opencode/port'
import type { ProjectRegistry } from '../projects/registry'
import { SessionAgentResolver } from '../schedules/session-agent'
import { listSessions, sessionDirectories } from '../sessions/owned'
import type { SettingsService } from '../settings'
import type { AppDatabase } from '../storage/database'
import type { SecretStore } from '../storage/secrets'
import {
  deleteEmbeddingJobsExcept,
  SqliteMemoryEmbeddingStore
} from '../storage/sqlite/memory-embeddings'
import { createSqliteMemoryReviewStore } from '../storage/sqlite/memory-review'
import { SqliteMemoryStore } from '../storage/sqlite/memory'
import { SqliteMemoryVectorIndex } from '../storage/sqlite/memory-vector'
import type { MemoryToolDeps } from './bridge-tools'
import { folderProjectMatcher, MemoryContextResolver } from './context'
import { EmbeddingKeyResolver } from './embedding-key'
import { MemoryEmbeddingCoordinator } from './embedding-runtime'
import { MemoryLearningService } from './learning'
import { MemoryService } from './service'
import { MemorySessionLinks } from './session-links'
import { MemorySettingsService } from './settings-service'
import { MemoryEmbeddingWorker } from './worker'

/** Memory services assembled once per app composition. */
export interface MemoryStack {
  memory: MemoryService
  learning: MemoryLearningService
  memorySettings: MemorySettingsService
  memoryWorker: MemoryEmbeddingWorker
  links: MemorySessionLinks
  context: MemoryContextResolver
  tools: MemoryToolDeps
}

/** Inputs for assembling the memory stack, embeddings and host-tool deps. */
export interface MemoryStackInput {
  settings: SettingsService
  secrets: SecretStore
  database: AppDatabase
  fetchImpl?: typeof fetch
  chats?: ChatRegistry
  projects?: ProjectRegistry
  registry?: BotRegistry
  port?: Pick<OpenCodePort, 'sessions'>
  getOrchestrator?: () => PeerRoomOrchestrator | null
}

/** Build the session -> context resolver from the app registries and scheduler links. */
function buildContext(input: MemoryStackInput, links: MemorySessionLinks): MemoryContextResolver {
  const agentResolver =
    input.registry && input.chats && input.port
      ? new SessionAgentResolver({
          chatBot: async (sessionID) =>
            (await input.chats!.list()).find((chat) => chat.sessionID === sessionID)?.botID ?? null,
          sessions: async () => {
            const [bots, chats] = await Promise.all([input.registry!.list(), input.chats!.list()])
            return listSessions(input.port!, sessionDirectories(bots, chats))
          }
        })
      : null
  const chats = input.chats
  const projects = input.projects
  return new MemoryContextResolver({
    links,
    ...(input.getOrchestrator
      ? {
          resolveParticipant: (sessionID) =>
            input.getOrchestrator?.()?.participants.resolve(sessionID) ?? null
        }
      : {}),
    ...(chats
      ? {
          chatForSession: async (sessionID) => {
            const chat = (await chats.list()).find((item) => item.sessionID === sessionID)
            return chat
              ? { botID: chat.botID, ...(chat.projectID ? { projectID: chat.projectID } : {}) }
              : null
          }
        }
      : {}),
    ...(projects ? { projectForFolder: folderProjectMatcher(projects) } : {}),
    ...(agentResolver ? { agentForSession: (sessionID) => agentResolver.resolve(sessionID) } : {})
  })
}

/**
 * When to use: `createServices` needs the shared memory store, hybrid recall
 * coordinator, settings/consent service, background embedding worker and host
 * tool deps wired to the app database, settings, registries and SecretStore.
 */
export function createMemoryStack(input: MemoryStackInput): MemoryStack {
  const db = input.database.db
  const vector = new SqliteMemoryVectorIndex(db)
  const embeddings = new SqliteMemoryEmbeddingStore(db)
  const store = new SqliteMemoryStore(db, vector)
  const review = createSqliteMemoryReviewStore(db)
  const keyResolver = new EmbeddingKeyResolver({ secrets: input.secrets })
  const runtime = new MemoryEmbeddingCoordinator({
    settings: input.settings,
    embeddings,
    vector,
    keyResolver,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {})
  })
  const memory = new MemoryService({ store, embeddings: runtime })
  const learning = new MemoryLearningService({ store, review, memory })
  const memoryWorker = new MemoryEmbeddingWorker({ store: embeddings, vector, runtime })
  const memorySettings = new MemorySettingsService({
    settings: input.settings,
    secrets: input.secrets,
    embeddings,
    vector,
    store,
    runtime,
    keyResolver,
    clearJobsExcept: async (fingerprint) => {
      deleteEmbeddingJobsExcept(db, fingerprint)
    }
  })
  const links = new MemorySessionLinks()
  const context = buildContext(input, links)
  const tools: MemoryToolDeps = { memory, learning, context }
  return { memory, learning, memorySettings, memoryWorker, links, context, tools }
}
