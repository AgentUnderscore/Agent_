import { describe, expect, it } from 'vitest'
import { probeSqliteRuntime } from './sqlite-runtime-probe.mjs'

const VEC_SUPPORTED = [
  'win32-x64',
  'linux-x64',
  'linux-arm64',
  'darwin-x64',
  'darwin-arm64'
].includes(`${process.platform}-${process.arch}`)

describe('probeSqliteRuntime', () => {
  it('reports SQLite, FTS5, JSONB and whether sqlite-vec loads', () => {
    const result = probeSqliteRuntime()
    expect(result.sqlite).not.toBe('unknown')
    expect(result.fts5).toBe(true)
    expect(result.jsonb).toBe(true)
    expect(typeof result.sqliteVec).toBe('boolean')
    if (VEC_SUPPORTED) expect(result.sqliteVec).toBe(true)
  })

  it('reports sqliteVec false when the extension cannot be loaded', () => {
    const result = probeSqliteRuntime({
      getVecLoadablePath: () => {
        throw new Error('missing platform package')
      }
    })
    expect(result.sqliteVec).toBe(false)
    expect(result.fts5).toBe(true)
    expect(result.jsonb).toBe(true)
  })

  it('reports sqliteVec false for an unloadable path', () => {
    const result = probeSqliteRuntime({
      getVecLoadablePath: () => 'C:\\definitely-missing\\vec0.dll'
    })
    expect(result.sqliteVec).toBe(false)
  })
})
