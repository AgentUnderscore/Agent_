/**
 * When to use: binding a JSON document parameter to a JSON column (`jsonb(?)`
 * on SQLite or `$n::jsonb` on Postgres), so both adapters share one encoding.
 */
export function jsonbText(value: unknown): string {
  return JSON.stringify(value)
}

/**
 * When to use: reading one JSON document selected with `json(column)` on
 * SQLite or `column::text` on Postgres; returns undefined for SQL NULL.
 */
export function parseJsonText<T>(value: unknown): T | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'string') {
    throw new Error(`Expected JSON text from SQL, got ${typeof value}`)
  }
  return JSON.parse(value) as T
}
