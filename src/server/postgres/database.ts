import { Pool, types, type PoolConfig, type QueryResult, type QueryResultRow } from 'pg'

/** One queryable Postgres connection or transaction handle. */
export interface PgQueryable {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>
}

/** A queryable handle that can run one callback in a transaction. */
export interface PostgresTransactor extends PgQueryable {
  transaction<T>(run: (tx: PgQueryable) => Promise<T>): Promise<T>
}

/** Options accepted when opening the headless server Postgres pool. */
export interface PostgresDatabaseOptions {
  connectionString: string
  max?: number
  ssl?: boolean
  options?: string
  connectionTimeoutMillis?: number
}

// Epoch milliseconds and BIGSERIAL ids fit safely in JS numbers.
types.setTypeParser(20, (value) => Number(value))

function queryableFor(client: {
  query: (sql: string, params?: unknown[]) => Promise<QueryResult<QueryResultRow>>
}): PgQueryable {
  return {
    query: <T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) =>
      client.query(sql, params) as Promise<QueryResult<T>>
  }
}

/**
 * When to use: the headless server needs one migrated Postgres connection pool
 * behind the shared async repository ports; desktop code must never import it.
 */
export class PostgresDatabase implements PostgresTransactor {
  private closing: Promise<void> | null = null

  constructor(private readonly pool: Pool) {}

  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = []
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(sql, params)
  }

  async transaction<T>(run: (tx: PgQueryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect()
    const tx = queryableFor(client as never)
    try {
      await client.query('BEGIN')
      const result = await run(tx)
      await client.query('COMMIT')
      return result
    } catch (error) {
      try {
        await client.query('ROLLBACK')
      } catch {
        // The original failure is the useful one; rollback is best-effort.
      }
      throw error
    } finally {
      client.release()
    }
  }

  /** Idempotently close the pool after the server stops using the database. */
  close(): Promise<void> {
    if (!this.closing) this.closing = this.pool.end()
    return this.closing
  }
}

/**
 * When to use: headless startup has a Postgres connection string and needs the
 * pool wrapper; tests may pass `options` for a temporary `search_path`.
 */
export function createPostgresDatabase(options: PostgresDatabaseOptions): PostgresDatabase {
  const config: PoolConfig = {
    connectionString: options.connectionString,
    ...(options.max !== undefined ? { max: options.max } : {}),
    ...(options.ssl !== undefined ? { ssl: options.ssl } : {}),
    ...(options.options !== undefined ? { options: options.options } : {}),
    ...(options.connectionTimeoutMillis !== undefined
      ? { connectionTimeoutMillis: options.connectionTimeoutMillis }
      : {})
  }
  return new PostgresDatabase(new Pool(config))
}
