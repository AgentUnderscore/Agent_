import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { loadSqliteVec, sqliteVecExtensionPath, unpackedExtensionPath } from './vector-helpers'

describe('sqlite-vec path resolution', () => {
  it('rewrites an app.asar path to app.asar.unpacked when that copy exists', () => {
    const packed =
      'C:\\Program Files\\Agent_\\resources\\app.asar\\node_modules\\sqlite-vec-windows-x64\\vec0.dll'
    const unpacked = unpackedExtensionPath(packed, (candidate) =>
      candidate.includes('app.asar.unpacked')
    )
    expect(unpacked).toBe(
      'C:\\Program Files\\Agent_\\resources\\app.asar.unpacked\\node_modules\\sqlite-vec-windows-x64\\vec0.dll'
    )
    expect(unpackedExtensionPath(packed, () => false)).toBe(packed)
    expect(unpackedExtensionPath('/repo/node_modules/sqlite-vec/vec0.so')).toBe(
      '/repo/node_modules/sqlite-vec/vec0.so'
    )
  })

  it('returns null when the platform binary cannot be resolved', () => {
    expect(
      sqliteVecExtensionPath({
        getLoadablePath: () => {
          throw new Error('unsupported platform')
        }
      })
    ).toBeNull()
    expect(
      sqliteVecExtensionPath({ getLoadablePath: () => '/plugins/vec0.so', exists: () => true })
    ).toBe('/plugins/vec0.so')
  })

  it('loads the bundled extension when available and returns false on a bad path', () => {
    const good = new DatabaseSync(':memory:', { allowExtension: true })
    try {
      expect(loadSqliteVec(good)).toBe(true)
    } finally {
      good.close()
    }
    const bad = new DatabaseSync(':memory:', { allowExtension: true })
    try {
      expect(loadSqliteVec(bad, { getLoadablePath: () => '/missing/vec0.dll', exists: () => true })).toBe(false)
    } finally {
      bad.close()
    }
    const throwing = new DatabaseSync(':memory:', { allowExtension: true })
    try {
      expect(
        loadSqliteVec(throwing, {
          getLoadablePath: () => {
            throw new Error('no package')
          }
        })
      ).toBe(false)
    } finally {
      throwing.close()
    }
  })
})
