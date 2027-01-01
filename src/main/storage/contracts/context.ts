import type { A2aTaskRepository } from '../a2a-task-repository'
import type {
  A2uiFeedRepository,
  BotRepository,
  ChatRepository,
  ProjectRepository,
  RoleRepository,
  SessionForkRepository,
  TeamRepository
} from '../domain-ports'
import type { MemoryEmbeddingStore } from '../memory-embedding-store'
import type { MemoryReviewStore, MemoryStore } from '../memory-store'
import type { MemoryVectorIndex } from '../memory-vector-port'

/** Async repository bundle one storage adapter must provide to the contract suite. */
export interface StorageContractContext {
  bots: BotRepository
  roles: RoleRepository
  teams: TeamRepository
  projects: ProjectRepository
  chats: ChatRepository
  forks: SessionForkRepository
  a2ui: A2uiFeedRepository
  a2aTasks: A2aTaskRepository
  memory: MemoryStore
  memoryReview: MemoryReviewStore
  memoryEmbeddings: MemoryEmbeddingStore
  memoryVector: MemoryVectorIndex
  /** Clear every domain table so the next contract test starts empty. */
  reset(): Promise<void>
  /** Release the adapter connection or pool after the suite finishes. */
  close(): Promise<void>
}

/** One named behavior that every storage adapter must satisfy. */
export interface StorageContractCase {
  name: string
  run(ctx: StorageContractContext): Promise<void>
}
