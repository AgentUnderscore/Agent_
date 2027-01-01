import type { PgQueryable } from './database'

/**
 * When to use: a Postgres repository appends a new ordered row and needs the
 * next position under a transaction-scoped advisory lock per table.
 */
export async function nextPosition(tx: PgQueryable, table: string): Promise<number> {
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`position:${table}`])
  const { rows } = await tx.query<{ next: number }>(
    `SELECT COALESCE(MAX(position), -1) + 1 AS next FROM ${table}`
  )
  return rows[0]?.next ?? 0
}
