import { describe } from 'vitest'
import { registerStorageContractTests } from '../contracts'
import { openAppDatabase } from '../database'
import { SqliteA2aTaskRepository } from './a2a-tasks'
import { SqliteA2uiFeedRepository } from './a2ui'
import { SqliteBotRepository } from './bots'
import { SqliteChatRepository } from './chats'
import { SqliteForkRepository } from './forks'
import { SqliteMemoryEmbeddingStore } from './memory-embeddings'
import { createSqliteMemoryReviewStore } from './memory-review'
import { SqliteMemoryStore } from './memory'
import { SqliteMemoryVectorIndex } from './memory-vector'
import { SqliteProjectRepository } from './projects'
import { SqliteRoleRepository } from './roles'
import { SqliteTeamRepository } from './teams'

const CLEAR_TABLES = `
DELETE FROM memory_embedding_jobs;
DELETE FROM memory_embeddings;
DELETE FROM memory_records;
DELETE FROM memory_tombstones;
DELETE FROM memory_embedding_meta;
DELETE FROM bots;
DELETE FROM roles;
DELETE FROM teams;
DELETE FROM projects;
DELETE FROM chats;
DELETE FROM session_forks;
DELETE FROM a2ui_surfaces;
DELETE FROM a2ui_actions;
DELETE FROM a2a_tasks;
`

describe('SQLite storage contract setup', () => {
  registerStorageContractTests('SQLite storage contracts', async () => {
    const database = openAppDatabase(':memory:')
    const now = (): number => 1000
    const memoryVector = new SqliteMemoryVectorIndex(database.db, { loadVec: () => false })
    return {
      bots: new SqliteBotRepository(database.db),
      roles: new SqliteRoleRepository(database.db),
      teams: new SqliteTeamRepository(database.db),
      projects: new SqliteProjectRepository(database.db),
      chats: new SqliteChatRepository(database.db),
      forks: new SqliteForkRepository(database.db),
      a2ui: new SqliteA2uiFeedRepository(database.db),
      a2aTasks: new SqliteA2aTaskRepository(database.db, now),
      memory: new SqliteMemoryStore(database.db, memoryVector),
      memoryReview: createSqliteMemoryReviewStore(database.db),
      memoryEmbeddings: new SqliteMemoryEmbeddingStore(database.db),
      memoryVector,
      reset: async () => {
        database.db.exec(CLEAR_TABLES)
      },
      close: async () => {
        database.close()
      }
    }
  })
})
