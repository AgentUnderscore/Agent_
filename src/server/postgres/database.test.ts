import type { Pool } from 'pg'
import { describe, expect, it } from 'vitest'
import { PostgresDatabase } from './database'

describe('PostgresDatabase', () => {
  it('closes the pool once when close is called concurrently or twice', async () => {
    let ended = 0
    const pool = {
      end: async () => {
        ended += 1
      }
    } as unknown as Pool
    const database = new PostgresDatabase(pool)
    await Promise.all([database.close(), database.close()])
    await database.close()
    expect(ended).toBe(1)
  })
})
