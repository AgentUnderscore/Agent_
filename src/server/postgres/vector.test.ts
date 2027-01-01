import { describe, expect, it } from 'vitest'
import { pgVectorFromBytes, pgVectorFromFloat32, pgVectorToBytes } from './vector'

function float32Bytes(values: number[]): Uint8Array {
  const floats = new Float32Array(values)
  return new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength)
}

function bytesToFloat32(bytes: Uint8Array): Float32Array {
  const copy = new Uint8Array(bytes)
  return new Float32Array(copy.buffer, copy.byteOffset, copy.byteLength / 4)
}

describe('Postgres pgvector conversions', () => {
  it('round-trips Float32 embedding bytes through pgvector text', () => {
    const original = [0.5, -0.25, 0, 1]
    const text = pgVectorFromBytes(float32Bytes(original))
    expect(text).toBe('[0.5,-0.25,0,1]')
    expect(Array.from(bytesToFloat32(pgVectorToBytes(text)))).toEqual(original)
    expect(pgVectorToBytes(' [0.5, -0.25] ')).toEqual(float32Bytes([0.5, -0.25]))
    expect(pgVectorFromFloat32(new Float32Array(original))).toBe(text)
    expect(pgVectorToBytes('[]')).toEqual(new Uint8Array())
  })
})
