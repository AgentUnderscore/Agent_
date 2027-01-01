import type { MemoryRecord } from '../../../shared/memory'

/**
 * When to use: storage contract tests need one deterministic memory record
 * fixture with optional fields overridden per case.
 */
export function memoryRecord(id: string, patch: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    seq: 0,
    id,
    scope: 'session',
    scopeId: 'session-one',
    kind: 'fact',
    text: `contract memory ${id}`,
    author: { kind: 'user', id: 'user-one' },
    status: 'active',
    contentHash: `hash-${id}`,
    createdAt: 100,
    updatedAt: 100,
    ...patch
  }
}

/**
 * When to use: memory embedding contract tests need Float32 little-endian bytes
 * in the same shape the embedding worker stores.
 */
export function float32Bytes(values: number[]): Uint8Array {
  const floats = new Float32Array(values)
  return new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength)
}

/**
 * When to use: memory embedding contract tests compare stored vector bytes
 * through Float32 values so SQLite and pgvector round-trips use one assertion.
 */
export function bytesToFloat32(bytes: Uint8Array): Float32Array {
  const copy = new Uint8Array(bytes)
  return new Float32Array(copy.buffer, copy.byteOffset, copy.byteLength / 4)
}
