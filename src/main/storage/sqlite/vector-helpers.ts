import { existsSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { getLoadablePath } from 'sqlite-vec'

/** Injectable hooks for resolving the bundled sqlite-vec extension path. */
export interface SqliteVecPathOptions {
  getLoadablePath?: () => string
  exists?: (candidate: string) => boolean
}

/**
 * When to use: resolving the sqlite-vec extension in a packaged Electron app
 * where the native binary lives under `app.asar.unpacked`; rewrites the asar
 * path when the unpacked copy exists.
 */
export function unpackedExtensionPath(
  path: string,
  exists: (candidate: string) => boolean = existsSync
): string {
  if (!path.includes('app.asar')) return path
  const candidate = path.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2')
  return candidate !== path && exists(candidate) ? candidate : path
}

/** Resolve the platform sqlite-vec binary path, or null when unavailable. */
export function sqliteVecExtensionPath(options: SqliteVecPathOptions = {}): string | null {
  try {
    const loadable = (options.getLoadablePath ?? getLoadablePath)()
    return unpackedExtensionPath(loadable, options.exists ?? existsSync)
  } catch {
    return null
  }
}

/**
 * When to use: memory vector search wants a real `vec0` index on this
 * connection; returns false when the extension cannot load so recall falls
 * back to JS cosine over `memory_embeddings`.
 */
export function loadSqliteVec(db: DatabaseSync, options: SqliteVecPathOptions = {}): boolean {
  const path = sqliteVecExtensionPath(options)
  if (!path) return false
  try {
    db.loadExtension(path)
    db.exec('CREATE VIRTUAL TABLE temp.vec0_probe USING vec0(embedding float[2])')
    db.exec('DROP TABLE temp.vec0_probe')
    return true
  } catch {
    return false
  }
}
