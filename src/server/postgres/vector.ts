function float32Values(vector: Uint8Array): Float32Array {
  const copy = new Uint8Array(vector)
  return new Float32Array(copy.buffer, copy.byteOffset, copy.byteLength / 4)
}

/**
 * When to use: a headless memory adapter writes a Float32 embedding BLOB to a
 * pgvector column as its text literal.
 */
export function pgVectorFromBytes(vector: Uint8Array): string {
  const values = float32Values(vector)
  return `[${Array.from(values, (value) => String(value)).join(',')}]`
}

/**
 * When to use: a headless memory adapter reads a pgvector value and needs the
 * same Float32 little-endian bytes the shared embedding port uses.
 */
export function pgVectorFromFloat32(vector: Float32Array): string {
  return `[${Array.from(vector, (value) => String(value)).join(',')}]`
}

/**
 * When to use: a headless memory adapter reads `vector::text` from Postgres
 * and converts it back to the canonical Float32 bytes stored by SQLite.
 */
export function pgVectorToBytes(text: string): Uint8Array {
  const trimmed = text.trim()
  const body = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed
  const values = body.length === 0 ? [] : body.split(',').map((value) => Number(value))
  const floats = new Float32Array(values)
  return new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength)
}
