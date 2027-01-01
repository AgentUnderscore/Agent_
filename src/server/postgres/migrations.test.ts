import type { QueryResult, QueryResultRow } from 'pg'
import { describe, expect, it } from 'vitest'
import type { PgQueryable, PostgresTransactor } from './database'
import {
  POSTGRES_MIGRATIONS,
  PostgresMigrationError,
  runPostgresMigrations,
  type PostgresMigration
} from './migrations'

class FakePostgres implements PostgresTransactor {
  readonly statements: Array<{ sql: string; params: unknown[] }> = []
  private versions: number[] = []

  async query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params: unknown[] = []
  ): Promise<QueryResult<T>> {
    this.statements.push({ sql, params })
    let rows: unknown[] = []
    if (sql.startsWith('SELECT version FROM schema_migrations')) {
      rows = this.versions.map((version) => ({ version }))
    }
    if (sql.startsWith('INSERT INTO schema_migrations')) {
      const version = params[0] as number
      if (!this.versions.includes(version))
        this.versions = [...this.versions, version].sort((a, b) => a - b)
    }
    return { rows: rows as T[], rowCount: rows.length, command: '', oid: 0, fields: [] }
  }

  async transaction<T>(run: (tx: PgQueryable) => Promise<T>): Promise<T> {
    const snapshot = [...this.versions]
    try {
      return await run(this)
    } catch (error) {
      this.versions = snapshot
      throw error
    }
  }
}

function migration(version: number, name: string, run: () => void = () => {}): PostgresMigration {
  return {
    version,
    name,
    async up(tx) {
      await tx.query(`MIGRATION ${name}`)
      run()
    }
  }
}

describe('Postgres migration runner', () => {
  it('applies pending migrations once in version order and records each', async () => {
    const db = new FakePostgres()
    const applied = await runPostgresMigrations(
      db,
      [migration(2, 'second'), migration(1, 'first')],
      () => 500
    )
    expect(applied).toEqual([1, 2])
    expect(
      db.statements.filter((item) => item.sql.startsWith('MIGRATION')).map((item) => item.sql)
    ).toEqual(['MIGRATION first', 'MIGRATION second'])
    expect(
      db.statements
        .filter((item) => item.sql.startsWith('INSERT INTO schema_migrations'))
        .map((item) => item.params)
    ).toEqual([
      [1, 'first', 500],
      [2, 'second', 500]
    ])
    const again = await runPostgresMigrations(db, [migration(2, 'second'), migration(1, 'first')])
    expect(again).toEqual([1, 2])
    expect(db.statements.filter((item) => item.sql.startsWith('MIGRATION'))).toHaveLength(2)
  })

  it('wraps a failing migration and does not record it', async () => {
    const db = new FakePostgres()
    const broken = migration(1, 'broken', () => {
      throw new Error('boom')
    })
    await expect(runPostgresMigrations(db, [broken])).rejects.toThrow(PostgresMigrationError)
    await expect(runPostgresMigrations(db, [broken])).rejects.toThrow(
      'Postgres migration 1 (broken) failed: boom'
    )
    const after = await runPostgresMigrations(db, [migration(1, 'healthy')])
    expect(after).toEqual([1])
  })

  it('keeps ordered unique baseline migrations', () => {
    const versions = POSTGRES_MIGRATIONS.map((item) => item.version)
    expect(versions).toEqual([...new Set(versions)].sort((a, b) => a - b))
  })
})
