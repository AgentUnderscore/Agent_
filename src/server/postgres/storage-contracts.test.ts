import { randomUUID } from 'node:crypto'
import { describe } from 'vitest'
import { registerStorageContractTests } from '../../main/storage/contracts'
import type { StorageContractContext } from '../../main/storage/contracts/context'
import { createPostgresDatabase } from './database'
import { runPostgresMigrations } from './migrations'
import { createPostgresStorage } from '../headless/storage'

const CLEAR_TABLES = `
TRUNCATE TABLE
  bots, roles, teams, projects, chats, session_forks, a2ui_surfaces, a2ui_actions,
  a2a_tasks, memory_records, memory_tombstones, memory_embeddings,
  memory_embedding_jobs, memory_embedding_meta
RESTART IDENTITY CASCADE
`

async function createPostgresContractContext(databaseUrl: string): Promise<StorageContractContext> {
  const admin = createPostgresDatabase({ connectionString: databaseUrl })
  const schema = `storage_contract_${randomUUID().replace(/-/g, '').slice(0, 12)}`
  await admin.query(`CREATE SCHEMA ${schema}`)
  const db = createPostgresDatabase({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`
  })
  try {
    await runPostgresMigrations(db)
  } catch (error) {
    await db.close()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.close()
    throw error
  }
  const repositories = createPostgresStorage(db, () => 1000)
  return {
    ...repositories,
    reset: async () => {
      await db.query(CLEAR_TABLES)
    },
    close: async () => {
      await db.close()
      await admin.query(`DROP SCHEMA ${schema} CASCADE`)
      await admin.close()
    }
  }
}

const databaseUrl = process.env.AGENT_TEST_DATABASE_URL

describe.runIf(Boolean(databaseUrl))('Postgres storage contract setup', () => {
  registerStorageContractTests('Postgres storage contracts', () =>
    createPostgresContractContext(databaseUrl!)
  )
})
