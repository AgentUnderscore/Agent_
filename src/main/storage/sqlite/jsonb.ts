/**
 * When to use: binding a JS value as a JSON document parameter to SQLite
 * `jsonb(?)`, so JSON columns store JSONB BLOBs like Postgres `jsonb`.
 */
export function jsonbText(value: unknown): string {
  return JSON.stringify(value)
}

/**
 * When to use: reading one SQLite JSON document selected with `json(column)`;
 * returns undefined for SQL NULL and parses JSON text otherwise.
 */
export function parseJsonText<T>(value: unknown): T | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'string') {
    throw new Error(`Expected JSON text from SQLite json(), got ${typeof value}`)
  }
  return JSON.parse(value) as T
}
