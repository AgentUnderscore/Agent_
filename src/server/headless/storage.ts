import type { A2aTaskRepository } from '../../main/storage/a2a-task-repository'
import type {
  A2uiFeedRepository,
  BotRepository,
  ChatRepository,
  ProjectRepository,
  RoleRepository,
  SessionForkRepository,
  TeamRepository
} from '../../main/storage/domain-ports'
import type { MemoryEmbeddingStore } from '../../main/storage/memory-embedding-store'
import type { MemoryReviewStore, MemoryStore } from '../../main/storage/memory-store'
import type { MemoryVectorIndex } from '../../main/storage/memory-vector-port'
import { PgA2aTaskRepository } from '../postgres/a2a-tasks'
import { PgA2uiFeedRepository } from '../postgres/a2ui'
import { PgBotRepository } from '../postgres/bots'
import { PgChatRepository } from '../postgres/chats'
import {
  createPostgresDatabase,
  type PostgresDatabase,
  type PostgresDatabaseOptions
} from '../postgres/database'
import { PgForkRepository } from '../postgres/forks'
import { PgMemoryEmbeddingStore } from '../postgres/memory-embeddings'
import { createPgMemoryReviewStore } from '../postgres/memory-review'
import { PgMemoryStore } from '../postgres/memory'
import { PgMemoryVectorIndex } from '../postgres/memory-vector'
import {
  POSTGRES_MIGRATIONS,
  runPostgresMigrations,
  type PostgresMigration
} from '../postgres/migrations'
import { PgProjectRepository } from '../postgres/projects'
import { PgRoleRepository } from '../postgres/roles'
import { PgTeamRepository } from '../postgres/teams'

/** Repository bundle for the first headless Postgres scope. */
export interface PostgresStorageRepositories {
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
}

/** Open headless storage bundle with its owned Postgres pool. */
export interface HeadlessStorage extends PostgresStorageRepositories {
  readonly db: PostgresDatabase
  close(): Promise<void>
}

/** Options for opening headless Postgres storage in server startup or tests. */
export interface OpenHeadlessStorageOptions extends Omit<
  PostgresDatabaseOptions,
  'connectionString'
> {
  migrations?: PostgresMigration[]
  now?: () => number
}

/**
 * When to use: headless composition or contract tests already hold a migrated
 * Postgres database and need the async repositories wired over it.
 */
export function createPostgresStorage(
  db: PostgresDatabase,
  now: () => number = Date.now
): PostgresStorageRepositories {
  const memoryVector = new PgMemoryVectorIndex(db)
  return {
    bots: new PgBotRepository(db),
    roles: new PgRoleRepository(db),
    teams: new PgTeamRepository(db),
    projects: new PgProjectRepository(db),
    chats: new PgChatRepository(db),
    forks: new PgForkRepository(db),
    a2ui: new PgA2uiFeedRepository(db),
    a2aTasks: new PgA2aTaskRepository(db, now),
    memory: new PgMemoryStore(db),
    memoryReview: createPgMemoryReviewStore(db),
    memoryEmbeddings: new PgMemoryEmbeddingStore(db),
    memoryVector
  }
}

/**
 * When to use: the headless server boundary needs one migrated Postgres pool
 * and the async domain repositories, failing closed if migrations fail.
 */
export async function openHeadlessStorage(
  databaseUrl: string,
  options: OpenHeadlessStorageOptions = {}
): Promise<HeadlessStorage> {
  const { migrations, now, ...databaseOptions } = options
  const db = createPostgresDatabase({ ...databaseOptions, connectionString: databaseUrl })
  try {
    await runPostgresMigrations(db, migrations ?? POSTGRES_MIGRATIONS, now)
  } catch (error) {
    await db.close()
    throw error
  }
  return { db, ...createPostgresStorage(db, now), close: () => db.close() }
}
